import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, wsLiveUrl } from '../lib/apiBase';
import {
  clearNativeMediaState,
  createNativeMediaBridgeInstanceId,
  reportNativeMediaState,
} from '../lib/nativeMediaBridge';

export type VideoOrientation = 'portrait' | 'landscape';

export interface WaitingMusicPreset {
  id: 'warm_lofi' | 'studio_lounge' | 'acoustic_keys';
  title: string;
  subtitle: string;
}

export const WAITING_MUSIC_PRESETS: WaitingMusicPreset[] = [
  { id: 'warm_lofi', title: 'Warm Lo-Fi Waiting', subtitle: 'Soft Rhodes chords · 75 BPM' },
  { id: 'studio_lounge', title: 'Studio Chill Lounge', subtitle: 'Ambient warm pad · Calm' },
  { id: 'acoustic_keys', title: 'Peaceful Acoustic Keys', subtitle: 'Gentle melody loop' },
];

export interface RemoteMediaPeer {
  peerId: string;
  userId: string;
  displayName: string;
  role: string;
  camOn: boolean;
  micOn: boolean;
  isScreenSharing?: boolean;
  playingMusicTitle?: string | null;
  connectionState?: RTCPeerConnectionState;
  stream: MediaStream | null;
}

export interface LiveReactionBurst {
  id: string;
  emoji: string;
  senderName: string;
  leftPct: number;
}

export interface WsRoomChatMessageItem {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole?: 'host' | 'participant' | 'spectator';
  text: string;
  createdAtMs: number;
}

export interface WsStageRequestItem {
  userId: string;
  peerId: string;
  displayName: string;
  requestedAtMs: number;
}

interface UseLiveMediaRoomOptions {
  roomKey: string | null;
  userId: string;
  displayName: string;
  role: string;
  canPublishMedia: boolean;
  lowDataMode?: boolean;
  ultraLowDataMode?: boolean;
  videoOrientation?: VideoOrientation;
  getAuthToken?: () => Promise<string | null>;
  onAuthRequired?: () => void;
  onGuestPassExpired?: (message: string) => void;
  onCallInvite?: (payload: {
    roomId: string;
    callerId: string;
    callerName: string;
  }) => void;
  onRoomDeleted?: (roomId: string) => void;
}

const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceCandidatePoolSize: 4,
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

async function applySenderBandwidthCap(
  pc: RTCPeerConnection,
  lowData: boolean,
  peerCount = 1,
  ultraLowData = false
): Promise<void> {
  const maxVideoBitrate = ultraLowData
    ? 96_000
    : peerCount >= 10
      ? 160_000
      : peerCount >= 5
        ? 220_000
        : lowData
          ? 260_000
          : 1_100_000;
  const maxAudioBitrate = ultraLowData
    ? 20_000
    : lowData || peerCount >= 10
      ? 32_000
      : 64_000;

  for (const sender of pc.getSenders()) {
    if (!sender.track) continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      const targetBitrate =
        sender.track.kind === 'video' ? maxVideoBitrate : maxAudioBitrate;
      params.encodings = params.encodings.map((enc) => ({
        ...enc,
        maxBitrate: targetBitrate,
      }));
      await sender.setParameters(params);
    } catch {
      // Some browsers restrict setParameters before negotiation settles
    }
  }
}

export function useLiveMediaRoom({
  roomKey,
  userId,
  displayName,
  role,
  canPublishMedia,
  lowDataMode = false,
  ultraLowDataMode = false,
  videoOrientation = 'portrait',
  getAuthToken,
  onAuthRequired,
  onGuestPassExpired,
  onCallInvite,
  onRoomDeleted,
}: UseLiveMediaRoomOptions) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isPlayingMusic, setIsPlayingMusic] = useState(false);
  const [musicTrackTitle, setMusicTrackTitle] = useState<string | null>(null);
  const [musicPresetId, setMusicPresetId] = useState<WaitingMusicPreset['id']>('warm_lofi');
  const [musicVolume, setMusicVolumeState] = useState(0.3);
  const [autoPauseMusicOnJoin, setAutoPauseMusicOnJoin] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [guestPassExpiresAtMs, setGuestPassExpiresAtMs] = useState<number | null>(null);
  const [guestPassExpired, setGuestPassExpired] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsReconnecting, setWsReconnecting] = useState(false);
  const [wsConnectionFailed, setWsConnectionFailed] = useState(false);
  const [hasTurnServer, setHasTurnServer] = useState(false);
  const [remotePeers, setRemotePeers] = useState<RemoteMediaPeer[]>([]);
  const [reactionBursts, setReactionBursts] = useState<LiveReactionBurst[]>([]);
  const [wsRoomMessages, setWsRoomMessages] = useState<WsRoomChatMessageItem[]>([]);
  const [wsStageRequests, setWsStageRequests] = useState<WsStageRequestItem[]>([]);
  const [wsMyStageStatus, setWsMyStageStatus] = useState<'none' | 'requested' | 'approved'>('none');
  const [latestGiftBanner, setLatestGiftBanner] = useState<{
    id: string;
    senderName: string;
    hostName: string;
    giftEmoji: string;
    giftName: string;
    paymentMode: string;
  } | null>(null);
  const [hostModerationNotice, setHostModerationNotice] = useState<string | null>(null);
  const giftBannerTimerRef = useRef<number | null>(null);
  const reactionTimersRef = useRef<Set<number>>(new Set());
  const screenEndedHandlerRef = useRef<(() => void) | null>(null);
  const camEndedHandlerRef = useRef<(() => void) | null>(null);
  const micEndedHandlerRef = useRef<(() => void) | null>(null);
  const screenAudioEndedHandlerRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(true);
  const mediaSessionGenRef = useRef(0);
  const userMediaReqIdRef = useRef(0);
  const screenShareReqIdRef = useRef(0);
  const rebuildReqIdRef = useRef(0);
  const bridgeInstanceIdRef = useRef<string>('');
  if (!bridgeInstanceIdRef.current) {
    bridgeInstanceIdRef.current = createNativeMediaBridgeInstanceId('live_room');
  }

  const rtcConfigRef = useRef<RTCConfiguration>(DEFAULT_RTC_CONFIG);
  const wsRef = useRef<WebSocket | null>(null);
  const selfPeerIdRef = useRef<string>(
    `peer_${Math.random().toString(36).slice(2, 10)}`
  );
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const peersMetaRef = useRef<Map<string, RemoteMediaPeer>>(new Map());
  const remoteMediaTracksRef = useRef<
    Map<string, { audio?: MediaStreamTrack; video?: MediaStreamTrack }>
  >(new Map());
  const pendingIceMapRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const makingOfferMapRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferMapRef = useRef<Map<string, boolean>>(new Map());
  const pendingRenegotiationRef = useRef<Set<string>>(new Set());

  const localStreamRef = useRef<MediaStream | null>(null);
  const rawCamTrackRef = useRef<MediaStreamTrack | null>(null);
  const rawMicTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenAudioTrackRef = useRef<MediaStreamTrack | null>(null);

  // Audio mixer & Waiting-Room Music engine refs
  const audioMixerCtxRef = useRef<AudioContext | null>(null);
  const audioMixerDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const screenAudioSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const musicBusGainRef = useRef<GainNode | null>(null);
  const musicLocalGainRef = useRef<GainNode | null>(null);
  const musicLowPassRef = useRef<BiquadFilterNode | null>(null);
  const musicSynthTimerRef = useRef<number | null>(null);
  const musicAudioElRef = useRef<HTMLAudioElement | null>(null);
  const musicObjectUrlRef = useRef<string | null>(null);
  const musicMediaSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const isPlayingMusicRef = useRef(false);
  const musicTrackTitleRef = useRef<string | null>(null);
  const musicVolumeRef = useRef(0.3);

  const userIdRef = useRef(userId);
  const displayNameRef = useRef(displayName);
  const roleRef = useRef(role);
  const canPublishMediaRef = useRef(canPublishMedia);
  const camOnRef = useRef(camOn);
  const micOnRef = useRef(micOn);
  const screenShareRef = useRef(isScreenSharing);
  const lowDataRef = useRef(lowDataMode);
  const ultraLowDataRef = useRef(ultraLowDataMode);
  const videoOrientationRef = useRef<VideoOrientation>(videoOrientation);
  const getAuthTokenRef = useRef(getAuthToken);
  const onAuthRequiredRef = useRef(onAuthRequired);
  const onGuestPassExpiredRef = useRef(onGuestPassExpired);
  const onCallInviteRef = useRef(onCallInvite);
  const onRoomDeletedRef = useRef(onRoomDeleted);

  userIdRef.current = userId;
  displayNameRef.current = displayName;
  roleRef.current = role;
  canPublishMediaRef.current = canPublishMedia;
  camOnRef.current = camOn;
  micOnRef.current = micOn;
  screenShareRef.current = isScreenSharing;
  lowDataRef.current = lowDataMode;
  ultraLowDataRef.current = ultraLowDataMode;
  videoOrientationRef.current = videoOrientation;
  isPlayingMusicRef.current = isPlayingMusic;
  musicTrackTitleRef.current = musicTrackTitle;
  musicVolumeRef.current = musicVolume;
  getAuthTokenRef.current = getAuthToken;
  onAuthRequiredRef.current = onAuthRequired;
  onGuestPassExpiredRef.current = onGuestPassExpired;
  onCallInviteRef.current = onCallInvite;
  onRoomDeletedRef.current = onRoomDeleted;

  // Fetch STUN/TURN ICE server configuration for cross-network cellular traversal
  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/rtc-config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.iceServers)) return;
        rtcConfigRef.current = {
          iceCandidatePoolSize: 4,
          iceServers: data.iceServers,
        };
        setHasTurnServer(Boolean(data.hasTurn));
      })
      .catch(() => {
        // Fallback to default Google STUN servers
      });
    return () => {
      active = false;
    };
  }, []);

  // Dynamically update WebRTC bitrate limits when Cellular Data Saver or conference size changes
  useEffect(() => {
    const peerCount = remotePeers.length;
    for (const pc of pcsRef.current.values()) {
      void applySenderBandwidthCap(pc, lowDataMode, peerCount, ultraLowDataMode);
    }
  }, [lowDataMode, ultraLowDataMode, remotePeers.length]);

  const syncRemotePeersState = useCallback(() => {
    setRemotePeers(Array.from(peersMetaRef.current.values()));
  }, []);

  const pushBurst = useCallback((emoji: string, senderName: string) => {
    const id = `burst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const leftPct = 12 + Math.round(Math.random() * 76);
    setReactionBursts((prev) => [...prev.slice(-14), { id, emoji, senderName, leftPct }]);
    const timerId = window.setTimeout(() => {
      reactionTimersRef.current.delete(timerId);
      setReactionBursts((prev) => prev.filter((b) => b.id !== id));
    }, 2400);
    reactionTimersRef.current.add(timerId);
  }, []);

  const pushGiftCelebration = useCallback(
    (gift: {
      id?: string;
      senderName?: string;
      hostName?: string;
      giftEmoji?: string;
      giftName?: string;
      paymentMode?: string;
    }) => {
      const emoji = String(gift.giftEmoji || '🎁');
      const sender = String(gift.senderName || 'Supporter');
      const host = String(gift.hostName || 'Host');
      const name = String(gift.giftName || 'Live Gift');
      pushBurst(emoji, `${sender} · ${name}`);
      setLatestGiftBanner({
        id: String(gift.id || `gift_${Date.now()}`),
        senderName: sender,
        hostName: host,
        giftEmoji: emoji,
        giftName: name,
        paymentMode: String(gift.paymentMode || 'preview_test'),
      });
      if (giftBannerTimerRef.current) {
        window.clearTimeout(giftBannerTimerRef.current);
      }
      giftBannerTimerRef.current = window.setTimeout(() => {
        setLatestGiftBanner(null);
      }, 5200);
    },
    [pushBurst]
  );

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const closePeerConnection = useCallback((remotePeerId: string) => {
    const pc = pcsRef.current.get(remotePeerId);
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.onsignalingstatechange = null;
        pc.close();
      } catch {
        // Ignore close errors
      }
      pcsRef.current.delete(remotePeerId);
    }
    remoteMediaTracksRef.current.delete(remotePeerId);
    pendingIceMapRef.current.delete(remotePeerId);
    makingOfferMapRef.current.delete(remotePeerId);
    ignoreOfferMapRef.current.delete(remotePeerId);
    pendingRenegotiationRef.current.delete(remotePeerId);
  }, []);

  // Reuse existing audio/video transceivers cleanly so m-lines stay aligned and audio never drops
  const syncLocalTracksToPc = useCallback(
    async (pc: RTCPeerConnection, stream: MediaStream | null) => {
      const audioTrack = stream?.getAudioTracks()[0] || null;
      const videoTrack = stream?.getVideoTracks()[0] || null;

      const transceivers = pc.getTransceivers();
      const findTransceiver = (kind: 'audio' | 'video') =>
        transceivers.find(
          (t) =>
            t.sender?.track?.kind === kind ||
            t.receiver?.track?.kind === kind
        );

      const audioTransceiver = findTransceiver('audio');
      if (audioTransceiver) {
        try {
          await audioTransceiver.sender.replaceTrack(audioTrack);
          audioTransceiver.direction = audioTrack ? 'sendrecv' : 'recvonly';
        } catch {
          // Ignore replaceTrack errors
        }
      } else if (audioTrack && stream) {
        pc.addTrack(audioTrack, stream);
      } else {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {
          // Ignore
        }
      }

      const videoTransceiver = findTransceiver('video');
      if (videoTransceiver) {
        try {
          await videoTransceiver.sender.replaceTrack(videoTrack);
          videoTransceiver.direction = videoTrack ? 'sendrecv' : 'recvonly';
        } catch {
          // Ignore replaceTrack errors
        }
      } else if (videoTrack && stream) {
        pc.addTrack(videoTrack, stream);
      } else {
        try {
          pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          // Ignore
        }
      }

      if (stream) {
        void applySenderBandwidthCap(
          pc,
          lowDataRef.current,
          peersMetaRef.current.size,
          ultraLowDataRef.current
        );
      }
    },
    []
  );

  const flushPendingIce = useCallback(
    async (remotePeerId: string, pc: RTCPeerConnection) => {
      const queued = pendingIceMapRef.current.get(remotePeerId);
      if (!queued || queued.length === 0) return;
      pendingIceMapRef.current.delete(remotePeerId);
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    },
    []
  );

  const ensurePeerConnection = useCallback(
    (remotePeerId: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(rtcConfigRef.current);
      pcsRef.current.set(remotePeerId, pc);

      void syncLocalTracksToPc(pc, localStreamRef.current);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal({
            type: 'webrtc:ice',
            targetPeerId: remotePeerId,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const track = event.track;
        if (!track) return;

        const store = remoteMediaTracksRef.current.get(remotePeerId) || {};
        if (track.kind === 'audio') {
          store.audio = track;
        } else if (track.kind === 'video') {
          store.video = track;
        }
        remoteMediaTracksRef.current.set(remotePeerId, store);

        const rebuildAndPublishStream = () => {
          const curStore = remoteMediaTracksRef.current.get(remotePeerId);
          if (!curStore) return;
          const activeTracks: MediaStreamTrack[] = [];
          if (curStore.video && curStore.video.readyState !== 'ended') {
            activeTracks.push(curStore.video);
          }
          if (curStore.audio && curStore.audio.readyState !== 'ended') {
            activeTracks.push(curStore.audio);
          }
          const combined = activeTracks.length > 0 ? new MediaStream(activeTracks) : null;
          const meta = peersMetaRef.current.get(remotePeerId);
          if (meta) {
            peersMetaRef.current.set(remotePeerId, {
              ...meta,
              stream: combined,
            });
            syncRemotePeersState();
          }
        };

        rebuildAndPublishStream();

        track.onunmute = () => {
          rebuildAndPublishStream();
        };
        track.onended = () => {
          rebuildAndPublishStream();
        };
      };

      pc.onsignalingstatechange = () => {
        if (
          pc.signalingState === 'stable' &&
          pendingRenegotiationRef.current.has(remotePeerId) &&
          !makingOfferMapRef.current.get(remotePeerId)
        ) {
          pendingRenegotiationRef.current.delete(remotePeerId);
          makingOfferMapRef.current.set(remotePeerId, true);
          void syncLocalTracksToPc(pc, localStreamRef.current)
            .then(() => {
              if (pc.signalingState !== 'stable') return null;
              return pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true,
              });
            })
            .then((offer) => (offer ? pc.setLocalDescription(offer) : null))
            .then(() => {
              if (pc.localDescription) {
                sendSignal({
                  type: 'webrtc:offer',
                  targetPeerId: remotePeerId,
                  sdp: pc.localDescription,
                });
              }
            })
            .catch(() => {})
            .finally(() => {
              makingOfferMapRef.current.set(remotePeerId, false);
            });
        }
      };

      pc.onconnectionstatechange = () => {
        const currentMeta = peersMetaRef.current.get(remotePeerId);
        if (currentMeta) {
          const nextStream =
            pc.connectionState === 'failed' || pc.connectionState === 'closed'
              ? null
              : currentMeta.stream;
          peersMetaRef.current.set(remotePeerId, {
            ...currentMeta,
            connectionState: pc.connectionState,
            stream: nextStream,
          });
          syncRemotePeersState();
        }

        if (pc.connectionState === 'disconnected') {
          try {
            pc.restartIce();
            if (selfPeerIdRef.current > remotePeerId && !makingOfferMapRef.current.get(remotePeerId)) {
              makingOfferMapRef.current.set(remotePeerId, true);
              void pc
                .createOffer({
                  iceRestart: true,
                  offerToReceiveAudio: true,
                  offerToReceiveVideo: true,
                })
                .then((offer) => pc.setLocalDescription(offer))
                .then(() => {
                  if (pc.localDescription) {
                    sendSignal({
                      type: 'webrtc:offer',
                      targetPeerId: remotePeerId,
                      sdp: pc.localDescription,
                    });
                  }
                })
                .catch(() => {})
                .finally(() => {
                  makingOfferMapRef.current.set(remotePeerId, false);
                });
            }
          } catch {
            // Ignore ICE restart unsupported error
          }
        }
      };

      return pc;
    },
    [sendSignal, syncLocalTracksToPc, syncRemotePeersState]
  );

  const createAndSendOffer = useCallback(
    async (remotePeerId: string) => {
      const pc = ensurePeerConnection(remotePeerId);
      if (makingOfferMapRef.current.get(remotePeerId)) {
        pendingRenegotiationRef.current.add(remotePeerId);
        return;
      }
      makingOfferMapRef.current.set(remotePeerId, true);
      try {
        await syncLocalTracksToPc(pc, localStreamRef.current);
        if (pc.signalingState !== 'stable') {
          pendingRenegotiationRef.current.add(remotePeerId);
          return;
        }
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        if (pc.signalingState !== 'stable') {
          pendingRenegotiationRef.current.add(remotePeerId);
          return;
        }
        await pc.setLocalDescription(offer);
        sendSignal({
          type: 'webrtc:offer',
          targetPeerId: remotePeerId,
          sdp: pc.localDescription,
        });
      } catch {
        // Ignore transient negotiation errors
      } finally {
        makingOfferMapRef.current.set(remotePeerId, false);
      }
    },
    [ensurePeerConnection, sendSignal, syncLocalTracksToPc]
  );

  const renegotiateAllPeers = useCallback(
    async (stream: MediaStream | null) => {
      for (const [remotePeerId, pc] of pcsRef.current.entries()) {
        if (makingOfferMapRef.current.get(remotePeerId)) {
          pendingRenegotiationRef.current.add(remotePeerId);
          continue;
        }
        makingOfferMapRef.current.set(remotePeerId, true);
        try {
          await syncLocalTracksToPc(pc, stream);
          if (pc.signalingState !== 'stable') {
            pendingRenegotiationRef.current.add(remotePeerId);
            continue;
          }
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
          });
          if (pc.signalingState !== 'stable') {
            pendingRenegotiationRef.current.add(remotePeerId);
            continue;
          }
          await pc.setLocalDescription(offer);
          sendSignal({
            type: 'webrtc:offer',
            targetPeerId: remotePeerId,
            sdp: pc.localDescription,
          });
        } catch {
          // Ignore transient renegotiation errors
        } finally {
          makingOfferMapRef.current.set(remotePeerId, false);
        }
      }
    },
    [sendSignal, syncLocalTracksToPc]
  );

  const retryConnections = useCallback(async () => {
    for (const [remotePeerId, pc] of pcsRef.current.entries()) {
      if (pc.connectionState !== 'connected') {
        try {
          pc.restartIce();
        } catch {
          // Ignore unsupported restartIce
        }
      }
      await createAndSendOffer(remotePeerId);
    }
  }, [createAndSendOffer]);

  const ensureAudioMixer = useCallback(async () => {
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (typeof AudioCtx !== 'function') {
      return null;
    }
    if (!audioMixerCtxRef.current) {
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
      const dest = ctx.createMediaStreamDestination();
      const busGain = ctx.createGain();
      busGain.gain.value = musicVolumeRef.current;
      busGain.connect(dest);

      const localGain = ctx.createGain();
      localGain.gain.value = Math.min(0.45, musicVolumeRef.current * 0.85);
      busGain.connect(localGain);
      localGain.connect(ctx.destination);

      audioMixerCtxRef.current = ctx;
      audioMixerDestRef.current = dest;
      musicBusGainRef.current = busGain;
      musicLocalGainRef.current = localGain;
    }
    const activeCtx = audioMixerCtxRef.current;
    if (activeCtx.state === 'suspended') {
      await activeCtx.resume().catch(() => {});
    }
    if (
      !isMountedRef.current ||
      audioMixerCtxRef.current !== activeCtx ||
      activeCtx.state === 'closed' ||
      !audioMixerDestRef.current ||
      !musicBusGainRef.current ||
      !musicLocalGainRef.current
    ) {
      return null;
    }
    return {
      ctx: activeCtx,
      dest: audioMixerDestRef.current,
      busGain: musicBusGainRef.current,
      localGain: musicLocalGainRef.current,
    };
  }, []);

  const stopMusicGeneratorsOnly = useCallback(() => {
    if (musicSynthTimerRef.current !== null) {
      window.clearInterval(musicSynthTimerRef.current);
      musicSynthTimerRef.current = null;
    }
    if (musicLowPassRef.current) {
      try {
        musicLowPassRef.current.disconnect();
      } catch {
        // Ignore disconnect
      }
      musicLowPassRef.current = null;
    }
    if (musicMediaSourceRef.current) {
      try {
        musicMediaSourceRef.current.disconnect();
      } catch {
        // Ignore disconnect
      }
      musicMediaSourceRef.current = null;
    }
    if (musicAudioElRef.current) {
      try {
        musicAudioElRef.current.pause();
        musicAudioElRef.current.src = '';
      } catch {
        // Ignore pause error
      }
      musicAudioElRef.current = null;
    }
    if (musicObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(musicObjectUrlRef.current);
      } catch {
        // Ignore revoke
      }
      musicObjectUrlRef.current = null;
    }
  }, []);

  const rebuildOutgoingStream = useCallback(
    async (nextMusicActive?: boolean) => {
      const sessionGen = mediaSessionGenRef.current;
      const reqId = ++rebuildReqIdRef.current;
      const isStale = () =>
        !isMountedRef.current ||
        mediaSessionGenRef.current !== sessionGen ||
        rebuildReqIdRef.current !== reqId ||
        !canPublishMediaRef.current;

      const musicActive =
        typeof nextMusicActive === 'boolean' ? nextMusicActive : isPlayingMusicRef.current;
      const readLiveTracks = () => ({
        activeVideoTrack:
          screenVideoTrackRef.current && screenVideoTrackRef.current.readyState === 'live'
            ? screenVideoTrackRef.current
            : rawCamTrackRef.current && rawCamTrackRef.current.readyState === 'live'
              ? rawCamTrackRef.current
              : null,
        micTrack:
          rawMicTrackRef.current && rawMicTrackRef.current.readyState === 'live'
            ? rawMicTrackRef.current
            : null,
        screenAudioTrack:
          screenAudioTrackRef.current && screenAudioTrackRef.current.readyState === 'live'
            ? screenAudioTrackRef.current
            : null,
      });

      const initialTracks = readLiveTracks();
      let activeVideoTrack = initialTracks.activeVideoTrack;
      let outgoingAudioTrack: MediaStreamTrack | null = initialTracks.micTrack;

      if (musicActive || initialTracks.screenAudioTrack) {
        const mixer = await ensureAudioMixer();
        if (isStale()) {
          if (micSourceNodeRef.current) {
            try {
              micSourceNodeRef.current.disconnect();
            } catch {
              // Ignore
            }
            micSourceNodeRef.current = null;
          }
          if (screenAudioSourceNodeRef.current) {
            try {
              screenAudioSourceNodeRef.current.disconnect();
            } catch {
              // Ignore
            }
            screenAudioSourceNodeRef.current = null;
          }
          if (!isMountedRef.current && audioMixerCtxRef.current && audioMixerCtxRef.current.state !== 'closed') {
            audioMixerCtxRef.current.close().catch(() => {});
            audioMixerCtxRef.current = null;
          }
          return null;
        }
        const liveAfterAwait = readLiveTracks();
        activeVideoTrack = liveAfterAwait.activeVideoTrack;
        outgoingAudioTrack = liveAfterAwait.micTrack;
        if (mixer) {
          if (micSourceNodeRef.current) {
            try {
              micSourceNodeRef.current.disconnect();
            } catch {
              // Ignore
            }
            micSourceNodeRef.current = null;
          }
          if (liveAfterAwait.micTrack) {
            try {
              const micSrc = mixer.ctx.createMediaStreamSource(
                new MediaStream([liveAfterAwait.micTrack])
              );
              micSrc.connect(mixer.dest);
              micSourceNodeRef.current = micSrc;
            } catch {
              // Ignore mic attach failure
            }
          }
          if (screenAudioSourceNodeRef.current) {
            try {
              screenAudioSourceNodeRef.current.disconnect();
            } catch {
              // Ignore
            }
            screenAudioSourceNodeRef.current = null;
          }
          if (liveAfterAwait.screenAudioTrack) {
            try {
              const saSrc = mixer.ctx.createMediaStreamSource(
                new MediaStream([liveAfterAwait.screenAudioTrack])
              );
              saSrc.connect(mixer.dest);
              screenAudioSourceNodeRef.current = saSrc;
            } catch {
              // Ignore screen audio attach failure
            }
          }
          outgoingAudioTrack = mixer.dest.stream.getAudioTracks()[0] || liveAfterAwait.micTrack;
        }
      } else {
        if (micSourceNodeRef.current) {
          try {
            micSourceNodeRef.current.disconnect();
          } catch {
            // Ignore
          }
          micSourceNodeRef.current = null;
        }
        if (screenAudioSourceNodeRef.current) {
          try {
            screenAudioSourceNodeRef.current.disconnect();
          } catch {
            // Ignore
          }
          screenAudioSourceNodeRef.current = null;
        }
      }

      if (isStale()) {
        return null;
      }

      const tracks: MediaStreamTrack[] = [];
      if (activeVideoTrack) tracks.push(activeVideoTrack);
      if (outgoingAudioTrack) tracks.push(outgoingAudioTrack);

      const nextStream = tracks.length > 0 ? new MediaStream(tracks) : null;
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      await renegotiateAllPeers(nextStream);
      if (isStale()) {
        return null;
      }
      return nextStream;
    },
    [ensureAudioMixer, renegotiateAllPeers]
  );

  const stopWaitingMusic = useCallback(async () => {
    stopMusicGeneratorsOnly();
    isPlayingMusicRef.current = false;
    musicTrackTitleRef.current = null;
    setIsPlayingMusic(false);
    setMusicTrackTitle(null);
    sendSignal({
      type: 'peer:update',
      role: roleRef.current,
      camOn: camOnRef.current,
      micOn: micOnRef.current,
      isScreenSharing: screenShareRef.current,
      playingMusicTitle: null,
    });
    await rebuildOutgoingStream(false);
  }, [rebuildOutgoingStream, sendSignal, stopMusicGeneratorsOnly]);

  const startBuiltInMusic = useCallback(
    async (presetId: WaitingMusicPreset['id']) => {
      setMediaError(null);
      stopMusicGeneratorsOnly();
      const mixer = await ensureAudioMixer();
      if (!mixer) {
        setMediaError('Background music mixing is not supported in this browser.');
        return;
      }
      const preset =
        WAITING_MUSIC_PRESETS.find((p) => p.id === presetId) || WAITING_MUSIC_PRESETS[0];
      setMusicPresetId(preset.id);

      const lowPass = mixer.ctx.createBiquadFilter();
      lowPass.type = 'lowpass';
      lowPass.frequency.value = preset.id === 'acoustic_keys' ? 2100 : 1350;
      lowPass.connect(mixer.busGain);
      musicLowPassRef.current = lowPass;

      const chordSets: Record<WaitingMusicPreset['id'], number[][]> = {
        warm_lofi: [
          [174.61, 220.0, 261.63, 329.63],
          [164.81, 196.0, 246.94, 293.66],
          [146.83, 174.61, 220.0, 261.63],
          [130.81, 164.81, 196.0, 246.94],
        ],
        studio_lounge: [
          [207.65, 261.63, 311.13, 392.0],
          [174.61, 207.65, 261.63, 349.23],
          [138.59, 174.61, 207.65, 261.63],
          [155.56, 196.0, 233.08, 311.13],
        ],
        acoustic_keys: [
          [261.63, 329.63, 392.0],
          [196.0, 246.94, 392.0],
          [220.0, 261.63, 329.63],
          [174.61, 220.0, 261.63],
        ],
      };
      const chords = chordSets[preset.id];
      let step = 0;

      const triggerChord = () => {
        if (!isPlayingMusicRef.current || !audioMixerCtxRef.current) return;
        const ctx = audioMixerCtxRef.current;
        const now = ctx.currentTime;
        const chord = chords[step % chords.length];
        step += 1;

        chord.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const env = ctx.createGain();
          osc.type = preset.id === 'studio_lounge' ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);

          const delay = preset.id === 'acoustic_keys' ? idx * 0.14 : idx * 0.025;
          const peak = preset.id === 'studio_lounge' ? 0.12 : 0.14;
          env.gain.setValueAtTime(0.0001, now + delay);
          env.gain.linearRampToValueAtTime(peak, now + delay + 0.16);
          env.gain.exponentialRampToValueAtTime(0.0008, now + delay + 1.85);

          osc.connect(env);
          env.connect(lowPass);
          osc.start(now + delay);
          osc.stop(now + delay + 1.95);
        });
      };

      isPlayingMusicRef.current = true;
      musicTrackTitleRef.current = preset.title;
      setIsPlayingMusic(true);
      setMusicTrackTitle(preset.title);
      triggerChord();
      musicSynthTimerRef.current = window.setInterval(triggerChord, 2000);

      await rebuildOutgoingStream(true);
      sendSignal({
        type: 'peer:update',
        role: roleRef.current,
        camOn: camOnRef.current,
        micOn: micOnRef.current,
        isScreenSharing: screenShareRef.current,
        playingMusicTitle: preset.title,
      });
    },
    [ensureAudioMixer, rebuildOutgoingStream, sendSignal, stopMusicGeneratorsOnly]
  );

  const startCustomMusicFile = useCallback(
    async (file: File) => {
      setMediaError(null);
      const allowedAudioMimes = new Set([
        'audio/mpeg',
        'audio/mp3',
        'audio/mp4',
        'audio/x-m4a',
        'audio/webm',
        'audio/ogg',
        'audio/wav',
        'audio/x-wav',
        'audio/aac',
        'audio/flac',
      ]);
      const mime = (file.type || '').toLowerCase();
      const lowerName = (file.name || '').toLowerCase();
      const hasAllowedExt = /\.(mp3|m4a|wav|ogg|aac|flac|webm)$/.test(lowerName);
      if (mime ? !allowedAudioMimes.has(mime) : !hasAllowedExt) {
        setMediaError('Unsupported audio format. Choose MP3, M4A, WAV, OGG, AAC, FLAC, or WEBM.');
        return;
      }
      if (file.size <= 0 || file.size > 25 * 1024 * 1024) {
        setMediaError('Custom music file must be 25 MB or smaller.');
        return;
      }

      stopMusicGeneratorsOnly();
      const mixer = await ensureAudioMixer();
      if (!mixer) {
        setMediaError('Custom music mixing is not supported in this browser.');
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      musicObjectUrlRef.current = objectUrl;

      const audioEl = new Audio();
      audioEl.src = objectUrl;
      audioEl.loop = true;
      musicAudioElRef.current = audioEl;

      const mediaSrc = mixer.ctx.createMediaElementSource(audioEl);
      mediaSrc.connect(mixer.busGain);
      musicMediaSourceRef.current = mediaSrc;

      try {
        await audioEl.play();
      } catch {
        setMediaError('Tap Play on the music control again to allow audio playback in this browser.');
        stopMusicGeneratorsOnly();
        return;
      }

      const cleanTitle = file.name.replace(/\.[^/.]+$/, '').slice(0, 64) || 'Custom Room Music';
      isPlayingMusicRef.current = true;
      musicTrackTitleRef.current = cleanTitle;
      setIsPlayingMusic(true);
      setMusicTrackTitle(cleanTitle);

      await rebuildOutgoingStream(true);
      sendSignal({
        type: 'peer:update',
        role: roleRef.current,
        camOn: camOnRef.current,
        micOn: micOnRef.current,
        isScreenSharing: screenShareRef.current,
        playingMusicTitle: cleanTitle,
      });
    },
    [ensureAudioMixer, rebuildOutgoingStream, sendSignal, stopMusicGeneratorsOnly]
  );

  const setMusicVolume = useCallback((vol: number) => {
    const clamped = Math.max(0.05, Math.min(0.85, vol));
    musicVolumeRef.current = clamped;
    setMusicVolumeState(clamped);
    if (musicBusGainRef.current && audioMixerCtxRef.current) {
      musicBusGainRef.current.gain.setTargetAtTime(
        clamped,
        audioMixerCtxRef.current.currentTime,
        0.04
      );
    }
    if (musicLocalGainRef.current && audioMixerCtxRef.current) {
      musicLocalGainRef.current.gain.setTargetAtTime(
        Math.min(0.45, clamped * 0.85),
        audioMixerCtxRef.current.currentTime,
        0.04
      );
    }
  }, []);

  const prevNonSpectatorCountRef = useRef(0);
  useEffect(() => {
    const nonSpectatorCount = remotePeers.filter((p) => p.role !== 'spectator').length;
    const prevCount = prevNonSpectatorCountRef.current;
    prevNonSpectatorCountRef.current = nonSpectatorCount;
    if (!autoPauseMusicOnJoin || !isPlayingMusic) return;
    if (prevCount === 0 && nonSpectatorCount > 0) {
      void stopWaitingMusic();
    }
  }, [autoPauseMusicOnJoin, isPlayingMusic, remotePeers, stopWaitingMusic]);

  const syncNativeMediaState = useCallback(() => {
    const camTrack = rawCamTrackRef.current;
    const micTrack = rawMicTrackRef.current;
    const screenVidTrack = screenVideoTrackRef.current;
    const audioActive = Boolean(
      micTrack && micTrack.readyState === 'live' && micTrack.enabled
    );
    const camLive = Boolean(
      camTrack && camTrack.readyState === 'live' && camTrack.enabled
    );
    const screenLive = Boolean(
      screenVidTrack && screenVidTrack.readyState === 'live' && screenVidTrack.enabled
    );
    reportNativeMediaState(bridgeInstanceIdRef.current, {
      audioActive,
      videoActive: camLive || screenLive,
    });
  }, []);

  const stopAndDetachRawCam = useCallback(() => {
    if (rawCamTrackRef.current) {
      if (camEndedHandlerRef.current) {
        rawCamTrackRef.current.removeEventListener('ended', camEndedHandlerRef.current);
        camEndedHandlerRef.current = null;
      }
      rawCamTrackRef.current.stop();
      rawCamTrackRef.current = null;
    }
  }, []);

  const stopAndDetachRawMic = useCallback(() => {
    if (rawMicTrackRef.current) {
      if (micEndedHandlerRef.current) {
        rawMicTrackRef.current.removeEventListener('ended', micEndedHandlerRef.current);
        micEndedHandlerRef.current = null;
      }
      rawMicTrackRef.current.stop();
      rawMicTrackRef.current = null;
    }
  }, []);

  const stopAndDetachScreenTracks = useCallback(() => {
    if (screenVideoTrackRef.current) {
      if (screenEndedHandlerRef.current) {
        screenVideoTrackRef.current.removeEventListener('ended', screenEndedHandlerRef.current);
        screenEndedHandlerRef.current = null;
      }
      screenVideoTrackRef.current.stop();
      screenVideoTrackRef.current = null;
    }
    if (screenAudioTrackRef.current) {
      if (screenAudioEndedHandlerRef.current) {
        screenAudioTrackRef.current.removeEventListener('ended', screenAudioEndedHandlerRef.current);
        screenAudioEndedHandlerRef.current = null;
      }
      screenAudioTrackRef.current.stop();
      screenAudioTrackRef.current = null;
    }
  }, []);

  const invalidateMediaSession = useCallback(() => {
    mediaSessionGenRef.current += 1;
  }, []);

  const stopLocalMedia = useCallback(() => {
    invalidateMediaSession();
    stopMusicGeneratorsOnly();
    isPlayingMusicRef.current = false;
    musicTrackTitleRef.current = null;
    setIsPlayingMusic(false);
    setMusicTrackTitle(null);

    stopAndDetachRawCam();
    stopAndDetachRawMic();
    stopAndDetachScreenTracks();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    camOnRef.current = false;
    micOnRef.current = false;
    screenShareRef.current = false;
    setLocalStream(null);
    setCamOn(false);
    setMicOn(false);
    setIsScreenSharing(false);
    setMediaError(null);
    syncNativeMediaState();
    sendSignal({
      type: 'peer:update',
      role: roleRef.current,
      camOn: false,
      micOn: false,
      isScreenSharing: false,
      playingMusicTitle: null,
    });
    void renegotiateAllPeers(null);
  }, [
    invalidateMediaSession,
    renegotiateAllPeers,
    sendSignal,
    stopAndDetachRawCam,
    stopAndDetachRawMic,
    stopAndDetachScreenTracks,
    stopMusicGeneratorsOnly,
    syncNativeMediaState,
  ]);

  const startLocalMedia = useCallback(
    async (video = true, audio = true): Promise<boolean> => {
      setMediaError(null);
      if (!canPublishMediaRef.current || !isMountedRef.current) {
        return false;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMediaError('Camera and microphone access is not supported in this browser.');
        return false;
      }

      const portrait = videoOrientationRef.current === 'portrait';
      const videoConstraints: boolean | MediaTrackConstraints = video
        ? ultraLowDataRef.current
          ? portrait
            ? {
                width: { ideal: 240, max: 320 },
                height: { ideal: 320, max: 426 },
                aspectRatio: { ideal: 9 / 16 },
                frameRate: { ideal: 10, max: 12 },
                facingMode: 'user',
              }
            : {
                width: { ideal: 320, max: 426 },
                height: { ideal: 180, max: 240 },
                aspectRatio: { ideal: 16 / 9 },
                frameRate: { ideal: 10, max: 12 },
                facingMode: 'user',
              }
          : lowDataRef.current
            ? portrait
              ? {
                  width: { ideal: 360, max: 480 },
                  height: { ideal: 640, max: 854 },
                  aspectRatio: { ideal: 9 / 16 },
                  frameRate: { ideal: 15, max: 20 },
                  facingMode: 'user',
                }
              : {
                  width: { ideal: 640, max: 854 },
                  height: { ideal: 360, max: 480 },
                  aspectRatio: { ideal: 16 / 9 },
                  frameRate: { ideal: 15, max: 20 },
                  facingMode: 'user',
                }
            : portrait
              ? {
                  width: { ideal: 720 },
                  height: { ideal: 1280 },
                  aspectRatio: { ideal: 9 / 16 },
                  frameRate: { ideal: 24, max: 30 },
                  facingMode: 'user',
                }
              : {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                  aspectRatio: { ideal: 16 / 9 },
                  frameRate: { ideal: 24, max: 30 },
                  facingMode: 'user',
                }
        : false;

      const audioConstraints: boolean | MediaTrackConstraints = audio
        ? {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }
        : false;

      const sessionGen = mediaSessionGenRef.current;
      const reqId = ++userMediaReqIdRef.current;
      const isCancelled = () =>
        !isMountedRef.current ||
        mediaSessionGenRef.current !== sessionGen ||
        userMediaReqIdRef.current !== reqId ||
        !canPublishMediaRef.current;

      let nextStream: MediaStream | null = null;
      let cameraFallbackUsed = false;
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: audioConstraints,
        });
      } catch {
        if (isCancelled()) {
          return false;
        }
        if (video && audio) {
          try {
            nextStream = await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: audioConstraints,
            });
            cameraFallbackUsed = true;
          } catch {
            nextStream = null;
          }
        }
      }

      if (isCancelled()) {
        if (nextStream) {
          nextStream.getTracks().forEach((t) => t.stop());
        }
        return false;
      }

      if (cameraFallbackUsed && nextStream) {
        setMediaError('Camera unavailable — joined with live microphone audio.');
      }

      if (!nextStream) {
        setMediaError(
          'Microphone or camera permission was denied or no audio device was detected. Allow microphone permission in your browser so guests can hear you.'
        );
        return false;
      }

      if (video) {
        stopAndDetachRawCam();
        const nextCamTrack = nextStream.getVideoTracks()[0] || null;
        if (nextCamTrack) {
          const handleCamEnded = () => {
            if (rawCamTrackRef.current !== nextCamTrack) return;
            rawCamTrackRef.current = null;
            camEndedHandlerRef.current = null;
            const stillSharing = Boolean(
              screenVideoTrackRef.current && screenVideoTrackRef.current.readyState === 'live'
            );
            camOnRef.current = stillSharing;
            setCamOn(stillSharing);
            syncNativeMediaState();
          };
          camEndedHandlerRef.current = handleCamEnded;
          nextCamTrack.addEventListener('ended', handleCamEnded);
        }
        rawCamTrackRef.current = nextCamTrack;
      } else {
        nextStream.getVideoTracks().forEach((t) => t.stop());
      }

      if (audio) {
        stopAndDetachRawMic();
        const nextMicTrack = nextStream.getAudioTracks()[0] || null;
        if (nextMicTrack) {
          const handleMicEnded = () => {
            if (rawMicTrackRef.current !== nextMicTrack) return;
            rawMicTrackRef.current = null;
            micEndedHandlerRef.current = null;
            micOnRef.current = false;
            setMicOn(false);
            syncNativeMediaState();
          };
          micEndedHandlerRef.current = handleMicEnded;
          nextMicTrack.addEventListener('ended', handleMicEnded);
        }
        rawMicTrackRef.current = nextMicTrack;
      } else {
        nextStream.getAudioTracks().forEach((t) => t.stop());
      }

      const activeScreenLive = Boolean(
        screenShareRef.current &&
          screenVideoTrackRef.current &&
          screenVideoTrackRef.current.readyState === 'live'
      );
      const hasVideo =
        activeScreenLive || (Boolean(rawCamTrackRef.current) && Boolean(rawCamTrackRef.current?.enabled ?? true));
      const hasAudio = Boolean(rawMicTrackRef.current) && Boolean(rawMicTrackRef.current?.enabled ?? true);
      camOnRef.current = hasVideo;
      micOnRef.current = hasAudio;
      screenShareRef.current = activeScreenLive;
      setCamOn(hasVideo);
      setMicOn(hasAudio);
      setIsScreenSharing(activeScreenLive);
      syncNativeMediaState();

      await rebuildOutgoingStream(isPlayingMusicRef.current);
      if (isCancelled()) {
        return false;
      }
      sendSignal({
        type: 'peer:update',
        role: roleRef.current,
        camOn: hasVideo,
        micOn: hasAudio,
        isScreenSharing: activeScreenLive,
        playingMusicTitle: musicTrackTitleRef.current,
      });
      return true;
    },
    [rebuildOutgoingStream, sendSignal, stopAndDetachRawCam, stopAndDetachRawMic, syncNativeMediaState]
  );

  // Re-acquire camera orientation automatically when toggling Portrait 9:16 <-> Landscape 16:9 while cam is active
  const prevOrientationRef = useRef<VideoOrientation>(videoOrientation);
  useEffect(() => {
    if (prevOrientationRef.current === videoOrientation) return;
    prevOrientationRef.current = videoOrientation;
    if (camOnRef.current && !screenShareRef.current && rawCamTrackRef.current) {
      void startLocalMedia(true, micOnRef.current);
    }
  }, [videoOrientation, startLocalMedia]);

  const toggleCam = useCallback(() => {
    const camTrack = rawCamTrackRef.current;
    if (!camTrack) {
      void startLocalMedia(true, micOnRef.current);
      return;
    }
    const nextCam = !camOnRef.current;
    camTrack.enabled = nextCam;
    camOnRef.current = nextCam;
    setCamOn(nextCam);
    syncNativeMediaState();
    sendSignal({
      type: 'peer:update',
      role: roleRef.current,
      camOn: nextCam,
      micOn: micOnRef.current,
      isScreenSharing: screenShareRef.current,
      playingMusicTitle: musicTrackTitleRef.current,
    });
  }, [sendSignal, startLocalMedia, syncNativeMediaState]);

  const toggleMic = useCallback(() => {
    const micTrack = rawMicTrackRef.current;
    if (!micTrack) {
      void startLocalMedia(camOnRef.current, true);
      return;
    }
    const nextMic = !micOnRef.current;
    micTrack.enabled = nextMic;
    micOnRef.current = nextMic;
    setMicOn(nextMic);
    syncNativeMediaState();
    sendSignal({
      type: 'peer:update',
      role: roleRef.current,
      camOn: camOnRef.current,
      micOn: nextMic,
      isScreenSharing: screenShareRef.current,
      playingMusicTitle: musicTrackTitleRef.current,
    });
  }, [sendSignal, startLocalMedia, syncNativeMediaState]);

  const stopPresentationShare = useCallback(async () => {
    const sessionGen = mediaSessionGenRef.current;
    screenShareReqIdRef.current += 1;
    stopAndDetachScreenTracks();
    screenShareRef.current = false;
    setIsScreenSharing(false);

    const hasLiveCam = Boolean(
      rawCamTrackRef.current &&
        rawCamTrackRef.current.readyState === 'live' &&
        rawCamTrackRef.current.enabled
    );
    camOnRef.current = hasLiveCam;
    setCamOn(hasLiveCam);
    syncNativeMediaState();
    await rebuildOutgoingStream(isPlayingMusicRef.current);
    if (!isMountedRef.current || mediaSessionGenRef.current !== sessionGen) return;
    sendSignal({
      type: 'peer:update',
      role: roleRef.current,
      camOn: hasLiveCam,
      micOn: micOnRef.current,
      isScreenSharing: false,
      playingMusicTitle: musicTrackTitleRef.current,
    });
  }, [rebuildOutgoingStream, sendSignal, stopAndDetachScreenTracks, syncNativeMediaState]);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      await stopPresentationShare();
      return;
    }
    if (!canPublishMediaRef.current || !isMountedRef.current) {
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setMediaError(
        'Native desktop window sharing is unavailable on this mobile browser. Use the Built-In Slide & Outlook Presenter to share slides directly!'
      );
      return;
    }
    const sessionGen = mediaSessionGenRef.current;
    const reqId = ++screenShareReqIdRef.current;
    const isCancelled = () =>
      !isMountedRef.current ||
      mediaSessionGenRef.current !== sessionGen ||
      screenShareReqIdRef.current !== reqId ||
      !canPublishMediaRef.current;

    let screenStream: MediaStream | null = null;
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: 'window',
          logicalSurface: true,
          frameRate: { ideal: 15, max: 30 },
        } as MediaTrackConstraints,
        audio: true,
      });
    } catch {
      if (isCancelled()) return;
      try {
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      } catch {
        return;
      }
    }

    if (isCancelled()) {
      if (screenStream) {
        screenStream.getTracks().forEach((t) => t.stop());
      }
      return;
    }

    const screenVid = screenStream.getVideoTracks()[0];
    if (!screenVid) {
      screenStream.getTracks().forEach((t) => t.stop());
      return;
    }
    if ('contentHint' in screenVid) {
      try {
        screenVid.contentHint = 'detail';
      } catch {
        // Ignore read-only contentHint
      }
    }

    stopAndDetachScreenTracks();
    screenVideoTrackRef.current = screenVid;
    const nextScreenAudio = screenStream.getAudioTracks()[0] || null;
    if (nextScreenAudio) {
      const handleScreenAudioEnded = () => {
        if (screenAudioTrackRef.current !== nextScreenAudio) return;
        screenAudioTrackRef.current = null;
        screenAudioEndedHandlerRef.current = null;
        syncNativeMediaState();
      };
      screenAudioEndedHandlerRef.current = handleScreenAudioEnded;
      nextScreenAudio.addEventListener('ended', handleScreenAudioEnded);
    }
    screenAudioTrackRef.current = nextScreenAudio;

    const handleScreenEnded = () => {
      if (screenVideoTrackRef.current !== screenVid) return;
      void stopPresentationShare();
    };
    screenEndedHandlerRef.current = handleScreenEnded;
    screenVid.addEventListener('ended', handleScreenEnded);

    camOnRef.current = true;
    screenShareRef.current = true;
    setCamOn(true);
    setIsScreenSharing(true);
    syncNativeMediaState();
    await rebuildOutgoingStream(isPlayingMusicRef.current);
    if (isCancelled()) return;
    sendSignal({
      type: 'peer:update',
      role: roleRef.current,
      camOn: true,
      micOn: micOnRef.current,
      isScreenSharing: true,
      playingMusicTitle: musicTrackTitleRef.current,
    });
  }, [
    isScreenSharing,
    rebuildOutgoingStream,
    sendSignal,
    stopAndDetachScreenTracks,
    stopPresentationShare,
    syncNativeMediaState,
  ]);

  const startCanvasPresentationStream = useCallback(
    async (canvasEl: HTMLCanvasElement): Promise<boolean> => {
      if (!canPublishMediaRef.current || !isMountedRef.current) {
        return false;
      }
      if (typeof canvasEl.captureStream !== 'function') {
        setMediaError('Canvas slide streaming is not supported in this browser.');
        return false;
      }
      const sessionGen = mediaSessionGenRef.current;
      const reqId = ++screenShareReqIdRef.current;
      const isCancelled = () =>
        !isMountedRef.current ||
        mediaSessionGenRef.current !== sessionGen ||
        screenShareReqIdRef.current !== reqId ||
        !canPublishMediaRef.current;

      const stream = canvasEl.captureStream(10);
      if (isCancelled()) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      const vidTrack = stream.getVideoTracks()[0];
      if (!vidTrack) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      stream.getTracks().forEach((t) => {
        if (t !== vidTrack) t.stop();
      });
      if ('contentHint' in vidTrack) {
        try {
          vidTrack.contentHint = 'detail';
        } catch {
          // Ignore
        }
      }
      stopAndDetachScreenTracks();
      const handleCanvasEnded = () => {
        if (screenVideoTrackRef.current !== vidTrack) return;
        screenVideoTrackRef.current = null;
        screenEndedHandlerRef.current = null;
        screenShareRef.current = false;
        setIsScreenSharing(false);
        const hasLiveCam = Boolean(
          rawCamTrackRef.current &&
            rawCamTrackRef.current.readyState === 'live' &&
            rawCamTrackRef.current.enabled
        );
        camOnRef.current = hasLiveCam;
        setCamOn(hasLiveCam);
        syncNativeMediaState();
      };
      screenEndedHandlerRef.current = handleCanvasEnded;
      vidTrack.addEventListener('ended', handleCanvasEnded);
      screenVideoTrackRef.current = vidTrack;
      camOnRef.current = true;
      screenShareRef.current = true;
      setCamOn(true);
      setIsScreenSharing(true);
      syncNativeMediaState();
      await rebuildOutgoingStream(isPlayingMusicRef.current);
      if (isCancelled()) {
        return false;
      }
      sendSignal({
        type: 'peer:update',
        role: roleRef.current,
        camOn: true,
        micOn: micOnRef.current,
        isScreenSharing: true,
        playingMusicTitle: musicTrackTitleRef.current,
      });
      return true;
    },
    [rebuildOutgoingStream, sendSignal, stopAndDetachScreenTracks, syncNativeMediaState]
  );

  const sendBurstEmoji = useCallback(
    (emoji: string) => {
      pushBurst(emoji, displayNameRef.current);
      sendSignal({
        type: 'live:reaction',
        emoji,
        senderName: displayNameRef.current,
      });
    },
    [pushBurst, sendSignal]
  );

  const sendWsRoomChat = useCallback(
    (
      text: string,
      overrideSenderName?: string,
      senderRole?: 'host' | 'participant' | 'spectator'
    ): WsRoomChatMessageItem | null => {
      const clean = text.trim().slice(0, 400);
      if (!clean || !roomKey) return null;
      const roomId = roomKey.replace(/^(video|live):/, '');
      const message: WsRoomChatMessageItem = {
        id: `wsmsg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        roomId,
        senderId: userIdRef.current,
        senderName: (overrideSenderName || displayNameRef.current || 'Guest').slice(0, 60),
        ...(senderRole ? { senderRole } : {}),
        text: clean,
        createdAtMs: Date.now(),
      };
      setWsRoomMessages((prev) => [...prev.slice(-149), message]);
      sendSignal({
        type: 'room:chat',
        ...message,
      });
      return message;
    },
    [roomKey, sendSignal]
  );

  const sendStageRequest = useCallback(() => {
    setWsMyStageStatus('requested');
    sendSignal({ type: 'stage:request' });
  }, [sendSignal]);

  const cancelStageRequest = useCallback(() => {
    setWsMyStageStatus('none');
    sendSignal({ type: 'stage:cancel' });
  }, [sendSignal]);

  const approveWsStageRequest = useCallback(
    (targetUserId: string) => {
      setWsStageRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
      sendSignal({ type: 'stage:approve', targetUserId });
    },
    [sendSignal]
  );

  const declineWsStageRequest = useCallback(
    (targetUserId: string) => {
      setWsStageRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
      sendSignal({ type: 'stage:decline', targetUserId });
    },
    [sendSignal]
  );

  const stepDownWsStage = useCallback(
    (targetUserId?: string) => {
      if (!targetUserId || targetUserId === userIdRef.current) {
        setWsMyStageStatus('none');
        sendSignal({ type: 'stage:cancel' });
        return;
      }
      sendSignal({ type: 'stage:stepdown', targetUserId });
    },
    [sendSignal]
  );

  const muteRemotePeer = useCallback(
    (targetUserId: string) => {
      if (!targetUserId) return;
      sendSignal({ type: 'host:mute-peer', targetUserId });
    },
    [sendSignal]
  );

  const kickRemotePeer = useCallback(
    (targetUserId: string) => {
      if (!targetUserId) return;
      sendSignal({ type: 'host:kick-peer', targetUserId });
    },
    [sendSignal]
  );

  const clearHostModerationNotice = useCallback(() => {
    setHostModerationNotice(null);
  }, []);

  const removeLocalWsRoomMessage = useCallback((messageId: string) => {
    setWsRoomMessages((prev) => prev.filter((m) => m.id !== messageId));
  }, []);

  const clearLocalWsRoomMessages = useCallback((targetRoomId: string) => {
    setWsRoomMessages((prev) => prev.filter((m) => m.roomId !== targetRoomId));
  }, []);

  // If user loses media publishing privilege (e.g. moved from participant back to spectator), stop camera/mic cleanly
  useEffect(() => {
    if (!canPublishMedia) {
      invalidateMediaSession();
      const hasActiveMedia = Boolean(
        localStreamRef.current ||
          rawCamTrackRef.current ||
          rawMicTrackRef.current ||
          screenVideoTrackRef.current ||
          screenAudioTrackRef.current
      );
      if (hasActiveMedia) {
        stopLocalMedia();
      }
    }
  }, [canPublishMedia, invalidateMediaSession, stopLocalMedia]);

  // Sync role and displayName updates on signaling socket
  useEffect(() => {
    sendSignal({
      type: 'peer:update',
      role,
      displayName,
      camOn: camOnRef.current,
      micOn: micOnRef.current,
    });
  }, [role, displayName, sendSignal]);

  // WebSocket signaling room lifecycle with Perfect Negotiation, ICE queueing, heartbeat & chat relay
  useEffect(() => {
    setWsRoomMessages([]);
    setWsStageRequests([]);
    setWsMyStageStatus('none');
    setAuthError(null);
    setGuestPassExpiresAtMs(null);
    setGuestPassExpired(false);
    if (!roomKey) {
      setWsConnected(false);
      setWsReconnecting(false);
      setWsConnectionFailed(false);
      return;
    }

    const MAX_WS_RECONNECT_ATTEMPTS = 8;
    const MAX_WS_MESSAGE_BYTES = 256 * 1024;
    let unmounted = false;
    let stoppedByAuth = false;
    let stoppedByMaxRetries = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let activeWs: WebSocket | null = null;

    const connectSocket = () => {
      if (unmounted || stoppedByAuth || stoppedByMaxRetries) return;
      const wsUrl = wsLiveUrl();
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setWsConnected(false);
        setWsReconnecting(false);
        setWsConnectionFailed(true);
        setMediaError('Live room signaling endpoint is unavailable on this host.');
        stoppedByMaxRetries = true;
        return;
      }
      activeWs = ws;
      wsRef.current = ws;

      ws.onopen = async () => {
        if (unmounted || activeWs !== ws) return;
        let authToken: string | null = null;
        if (getAuthTokenRef.current) {
          try {
            authToken = await getAuthTokenRef.current();
          } catch {
            authToken = null;
          }
        }
        if (unmounted || activeWs !== ws || ws.readyState !== WebSocket.OPEN) return;

        reconnectAttempt = 0;
        stoppedByMaxRetries = false;
        setAuthError(null);
        setWsConnected(true);
        setWsReconnecting(false);
        setWsConnectionFailed(false);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomKey,
            peerId: selfPeerIdRef.current,
            userId: userIdRef.current,
            displayName: displayNameRef.current,
            role: roleRef.current,
            camOn: camOnRef.current,
            micOn: micOnRef.current,
            isScreenSharing: screenShareRef.current,
            playingMusicTitle: musicTrackTitleRef.current,
            ...(authToken ? { authToken } : {}),
          })
        );

        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        heartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = async (event) => {
        try {
          if (typeof event.data !== 'string' || event.data.length > MAX_WS_MESSAGE_BYTES) {
            return;
          }
          const parsed = JSON.parse(event.data);
          if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
            return;
          }
          const msg = parsed as Record<string, any>;
          if (msg.type === 'pong') return;

          if (msg.type === 'auth:required') {
            stoppedByAuth = true;
            setAuthError(
              String(msg.error || 'Please log in with a registered account to join this live room.')
            );
            setWsConnected(false);
            setWsReconnecting(false);
            onAuthRequiredRef.current?.();
            try {
              ws.close();
            } catch {
              // Ignore
            }
            return;
          }

          if (msg.type === 'room:forbidden') {
            stoppedByAuth = true;
            setAuthError(
              String(msg.error || 'You do not have permission to access this room.')
            );
            setWsConnected(false);
            setWsReconnecting(false);
            try {
              ws.close();
            } catch {
              // Ignore
            }
            return;
          }

          if (msg.type === 'guest:pass' && typeof msg.expiresAtMs === 'number') {
            setGuestPassExpiresAtMs(msg.expiresAtMs);
            setGuestPassExpired(false);
            return;
          }

          if (msg.type === 'guest:expired') {
            stoppedByAuth = true;
            setGuestPassExpired(true);
            const errMsg = String(
              msg.error ||
                'Your 45-minute free guest connection for today has finished. Sign in or register free to continue.'
            );
            setAuthError(errMsg);
            setWsConnected(false);
            setWsReconnecting(false);
            invalidateMediaSession();
            stopAndDetachRawCam();
            stopAndDetachRawMic();
            stopAndDetachScreenTracks();
            if (localStreamRef.current) {
              localStreamRef.current.getTracks().forEach((t) => t.stop());
              localStreamRef.current = null;
            }
            camOnRef.current = false;
            micOnRef.current = false;
            screenShareRef.current = false;
            setLocalStream(null);
            setCamOn(false);
            setMicOn(false);
            setIsScreenSharing(false);
            syncNativeMediaState();
            onGuestPassExpiredRef.current?.(errMsg);
            try {
              ws.close();
            } catch {
              // Ignore
            }
            return;
          }

          if (msg.type === 'room:chat-history' && Array.isArray(msg.messages)) {
            setWsRoomMessages((prev) => {
              const seen = new Set(prev.map((m) => m.id));
              const merged = [...prev];
              for (const rawItem of msg.messages.slice(-150)) {
                if (
                  !rawItem ||
                  typeof rawItem !== 'object' ||
                  typeof rawItem.id !== 'string' ||
                  typeof rawItem.roomId !== 'string' ||
                  typeof rawItem.text !== 'string' ||
                  seen.has(rawItem.id)
                ) {
                  continue;
                }
                const safeItem: WsRoomChatMessageItem = {
                  id: rawItem.id.slice(0, 80),
                  roomId: rawItem.roomId.slice(0, 80),
                  senderId: String(rawItem.senderId || '').slice(0, 80),
                  senderName: String(rawItem.senderName || 'Guest').slice(0, 60),
                  ...(rawItem.senderRole ? { senderRole: rawItem.senderRole } : {}),
                  text: rawItem.text.slice(0, 400),
                  createdAtMs: Number.isFinite(rawItem.createdAtMs)
                    ? rawItem.createdAtMs
                    : Date.now(),
                };
                seen.add(safeItem.id);
                merged.push(safeItem);
              }
              return merged.sort((a, b) => a.createdAtMs - b.createdAtMs).slice(-150);
            });
            return;
          }

          if (msg.type === 'room:chat' && msg.message && typeof msg.message === 'object') {
            const raw = msg.message as Record<string, unknown>;
            if (
              typeof raw.id !== 'string' ||
              typeof raw.roomId !== 'string' ||
              typeof raw.text !== 'string'
            ) {
              return;
            }
            const incoming: WsRoomChatMessageItem = {
              id: raw.id.slice(0, 80),
              roomId: raw.roomId.slice(0, 80),
              senderId: String(raw.senderId || '').slice(0, 80),
              senderName: String(raw.senderName || 'Guest').slice(0, 60),
              text: raw.text.slice(0, 400),
              createdAtMs:
                typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
                  ? raw.createdAtMs
                  : Date.now(),
            };
            setWsRoomMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              return [...prev.slice(-149), incoming];
            });
            return;
          }

          if (msg.type === 'room:chat-cleared') {
            const targetRoomId = String(msg.roomId || '');
            setWsRoomMessages((prev) => prev.filter((m) => m.roomId !== targetRoomId));
            return;
          }

          if (msg.type === 'room:chat-deleted') {
            const targetRoomId = String(msg.roomId || '');
            const targetMsgId = String(msg.messageId || '');
            setWsRoomMessages((prev) =>
              prev.filter((m) => !(m.roomId === targetRoomId && m.id === targetMsgId))
            );
            return;
          }

          if (msg.type === 'room:deleted') {
            const targetRoomId = String(msg.roomId || '');
            setWsRoomMessages((prev) => prev.filter((m) => m.roomId !== targetRoomId));
            onRoomDeletedRef.current?.(targetRoomId);
            return;
          }

          if (msg.type === 'stage:requests' && Array.isArray(msg.requests)) {
            setWsStageRequests(msg.requests as WsStageRequestItem[]);
            return;
          }

          if (msg.type === 'host:muted') {
            if (rawMicTrackRef.current) {
              rawMicTrackRef.current.enabled = false;
            }
            micOnRef.current = false;
            setMicOn(false);
            syncNativeMediaState();
            const notice = `Your microphone was muted by ${String(msg.byName || 'the host')}.`;
            setHostModerationNotice(notice);
            setMediaError(notice);
            sendSignal({
              type: 'peer:update',
              role: roleRef.current,
              camOn: camOnRef.current,
              micOn: false,
              isScreenSharing: screenShareRef.current,
              playingMusicTitle: musicTrackTitleRef.current,
            });
            return;
          }

          if (msg.type === 'host:kicked') {
            stoppedByAuth = true;
            const errMsg = String(
              msg.error || 'You were removed from this session by the host or moderator.'
            );
            setHostModerationNotice(errMsg);
            setAuthError(errMsg);
            setWsConnected(false);
            setWsReconnecting(false);
            invalidateMediaSession();
            stopAndDetachRawCam();
            stopAndDetachRawMic();
            stopAndDetachScreenTracks();
            if (localStreamRef.current) {
              localStreamRef.current.getTracks().forEach((t) => t.stop());
              localStreamRef.current = null;
            }
            camOnRef.current = false;
            micOnRef.current = false;
            screenShareRef.current = false;
            setLocalStream(null);
            setCamOn(false);
            setMicOn(false);
            setIsScreenSharing(false);
            syncNativeMediaState();
            try {
              ws.close();
            } catch {
              // Ignore close error
            }
            return;
          }

          if (msg.type === 'stage:decision') {
            if (msg.decision === 'approved') {
              setWsMyStageStatus('approved');
            } else {
              setWsMyStageStatus('none');
            }
            return;
          }

          if (msg.type === 'room:peers' && Array.isArray(msg.peers)) {
            const prevPeers = new Map(peersMetaRef.current);
            const nextPeerIds = new Set<string>();
            peersMetaRef.current.clear();
            for (const p of msg.peers) {
              if (!p?.peerId || p.peerId === selfPeerIdRef.current) continue;
              const prevPeer = prevPeers.get(p.peerId);
              nextPeerIds.add(p.peerId);
              peersMetaRef.current.set(p.peerId, {
                peerId: p.peerId,
                userId: p.userId || p.peerId,
                displayName: p.displayName || 'Member',
                role: p.role || 'spectator',
                camOn: Boolean(p.camOn),
                micOn: Boolean(p.micOn),
                isScreenSharing: Boolean(p.isScreenSharing),
                playingMusicTitle: p.playingMusicTitle || null,
                stream: prevPeer?.stream || null,
                ...(prevPeer?.connectionState ? { connectionState: prevPeer.connectionState } : {}),
              });
              // Polite/impolite tie-breaker: higher peerId initiates first
              if (selfPeerIdRef.current > p.peerId) {
                await createAndSendOffer(p.peerId);
              } else {
                ensurePeerConnection(p.peerId);
              }
            }
            for (const existingPeerId of Array.from(pcsRef.current.keys())) {
              if (!nextPeerIds.has(existingPeerId)) {
                closePeerConnection(existingPeerId);
              }
            }
            syncRemotePeersState();
          } else if (msg.type === 'peer:joined' && msg.peer) {
            const p = msg.peer;
            if (!p.peerId || p.peerId === selfPeerIdRef.current) return;
            peersMetaRef.current.set(p.peerId, {
              peerId: p.peerId,
              userId: p.userId || p.peerId,
              displayName: p.displayName || 'Member',
              role: p.role || 'spectator',
              camOn: Boolean(p.camOn),
              micOn: Boolean(p.micOn),
              isScreenSharing: Boolean(p.isScreenSharing),
              playingMusicTitle: p.playingMusicTitle || null,
              stream: null,
            });
            syncRemotePeersState();
            if (selfPeerIdRef.current > p.peerId) {
              await createAndSendOffer(p.peerId);
            } else {
              ensurePeerConnection(p.peerId);
            }
          } else if (msg.type === 'peer:updated' && msg.peer) {
            const p = msg.peer;
            if (!p.peerId || p.peerId === selfPeerIdRef.current) return;
            const prev = peersMetaRef.current.get(p.peerId);
            peersMetaRef.current.set(p.peerId, {
              peerId: p.peerId,
              userId: p.userId || prev?.userId || p.peerId,
              displayName: p.displayName || prev?.displayName || 'Member',
              role: p.role || prev?.role || 'spectator',
              camOn: Boolean(p.camOn),
              micOn: Boolean(p.micOn),
              isScreenSharing: Boolean(p.isScreenSharing),
              playingMusicTitle:
                p.playingMusicTitle !== undefined
                  ? p.playingMusicTitle || null
                  : prev?.playingMusicTitle || null,
              stream: prev?.stream || null,
            });
            syncRemotePeersState();
          } else if (msg.type === 'peer:left' && msg.peerId) {
            closePeerConnection(msg.peerId);
            peersMetaRef.current.delete(msg.peerId);
            syncRemotePeersState();
          } else if (msg.type === 'webrtc:offer' && msg.fromPeerId && msg.sdp) {
            const fromPeerId = String(msg.fromPeerId);
            const pc = ensurePeerConnection(fromPeerId);
            const polite = selfPeerIdRef.current < fromPeerId;
            const offerCollision =
              Boolean(makingOfferMapRef.current.get(fromPeerId)) ||
              pc.signalingState !== 'stable';
            const ignoreOffer = !polite && offerCollision;
            ignoreOfferMapRef.current.set(fromPeerId, ignoreOffer);
            if (ignoreOffer) return;

            if (offerCollision && polite) {
              try {
                await pc.setLocalDescription({ type: 'rollback' });
              } catch {
                // Ignore rollback fallback if browser auto-rolls back
              }
            }

            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              await flushPendingIce(fromPeerId, pc);
              await syncLocalTracksToPc(pc, localStreamRef.current);

              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendSignal({
                type: 'webrtc:answer',
                targetPeerId: fromPeerId,
                sdp: pc.localDescription,
              });
            } catch {
              try {
                pc.restartIce?.();
              } catch {
                // Ignore if browser does not support restartIce
              }
            }
          } else if (msg.type === 'webrtc:answer' && msg.fromPeerId && msg.sdp) {
            const fromPeerId = String(msg.fromPeerId);
            const pc = pcsRef.current.get(fromPeerId);
            if (pc && pc.signalingState === 'have-local-offer') {
              try {
                await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
                await flushPendingIce(fromPeerId, pc);
              } catch {
                try {
                  pc.restartIce?.();
                } catch {
                  // Ignore if browser does not support restartIce
                }
              }
            }
          } else if (msg.type === 'webrtc:ice' && msg.fromPeerId && msg.candidate) {
            const fromPeerId = String(msg.fromPeerId);
            const pc = ensurePeerConnection(fromPeerId);
            if (!pc.remoteDescription || !pc.remoteDescription.type) {
              const queue = pendingIceMapRef.current.get(fromPeerId) || [];
              queue.push(msg.candidate as RTCIceCandidateInit);
              pendingIceMapRef.current.set(fromPeerId, queue);
            } else {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
              } catch {
                if (!ignoreOfferMapRef.current.get(fromPeerId)) {
                  // Ignore late candidate
                }
              }
            }
          } else if (msg.type === 'live:reaction' && msg.emoji) {
            pushBurst(String(msg.emoji), String(msg.senderName || 'Viewer'));
          } else if (msg.type === 'live:gift' && msg.gift) {
            pushGiftCelebration(msg.gift as Record<string, unknown>);
          } else if (msg.type === 'call:invite' && msg.roomId && msg.callerId) {
            onCallInviteRef.current?.({
              roomId: String(msg.roomId),
              callerId: String(msg.callerId),
              callerName: String(msg.callerName || 'Friend'),
            });
          }
        } catch {
          // Ignore malformed signal payloads
        }
      };

      ws.onclose = () => {
        if (activeWs !== ws) return;
        if (heartbeatTimer) {
          window.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        setWsConnected(false);
        if (!unmounted && !stoppedByAuth && !stoppedByMaxRetries) {
          if (reconnectAttempt >= MAX_WS_RECONNECT_ATTEMPTS) {
            stoppedByMaxRetries = true;
            setWsReconnecting(false);
            setWsConnectionFailed(true);
            setMediaError(
              'Could not connect to the live room server after multiple attempts. Check your connection or verify the live /ws/live backend is configured.'
            );
            return;
          }
          setWsReconnecting(true);
          const delay = Math.min(10_000, 1500 * Math.pow(2, reconnectAttempt));
          reconnectAttempt += 1;
          reconnectTimer = window.setTimeout(connectSocket, delay);
        }
      };
    };

    connectSocket();

    const handleOnlineReconnect = () => {
      if (!unmounted && !stoppedByAuth && (!activeWs || activeWs.readyState !== WebSocket.OPEN)) {
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        reconnectAttempt = 0;
        stoppedByMaxRetries = false;
        setWsConnectionFailed(false);
        connectSocket();
      }
    };
    window.addEventListener('online', handleOnlineReconnect);

    return () => {
      unmounted = true;
      window.removeEventListener('online', handleOnlineReconnect);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      if (activeWs) {
        if (activeWs.readyState === WebSocket.OPEN) {
          activeWs.send(JSON.stringify({ type: 'room:leave', roomKey }));
        }
        activeWs.close();
      }
      wsRef.current = null;
      for (const peerId of Array.from(pcsRef.current.keys())) {
        closePeerConnection(peerId);
      }
      peersMetaRef.current.clear();
      setRemotePeers([]);
      setWsConnected(false);
      setWsReconnecting(false);
    };
  }, [
    roomKey,
    userId,
    closePeerConnection,
    createAndSendOffer,
    ensurePeerConnection,
    flushPendingIce,
    invalidateMediaSession,
    pushBurst,
    pushGiftCelebration,
    sendSignal,
    syncLocalTracksToPc,
    syncRemotePeersState,
  ]);

  // Stop local media and audio mixer when unmounting hook consumer
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      invalidateMediaSession();
      if (giftBannerTimerRef.current) {
        window.clearTimeout(giftBannerTimerRef.current);
        giftBannerTimerRef.current = null;
      }
      for (const timerId of reactionTimersRef.current) {
        window.clearTimeout(timerId);
      }
      reactionTimersRef.current.clear();
      stopMusicGeneratorsOnly();
      stopAndDetachRawCam();
      stopAndDetachRawMic();
      stopAndDetachScreenTracks();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      clearNativeMediaState(bridgeInstanceIdRef.current);
      if (audioMixerCtxRef.current) {
        if (audioMixerCtxRef.current.state !== 'closed') {
          audioMixerCtxRef.current.close().catch(() => {});
        }
        audioMixerCtxRef.current = null;
      }
    };
  }, [
    invalidateMediaSession,
    stopAndDetachRawCam,
    stopAndDetachRawMic,
    stopAndDetachScreenTracks,
    stopMusicGeneratorsOnly,
  ]);

  return {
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
    guestPassExpiresAtMs,
    guestPassExpired,
    wsConnected,
    wsReconnecting,
    wsConnectionFailed,
    hasTurnServer,
    remotePeers,
    reactionBursts,
    latestGiftBanner,
    wsRoomMessages,
    wsStageRequests,
    wsMyStageStatus,
    hostModerationNotice,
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
    muteRemotePeer,
    kickRemotePeer,
    clearHostModerationNotice,
    removeLocalWsRoomMessage,
    clearLocalWsRoomMessages,
    retryConnections,
  };
}
