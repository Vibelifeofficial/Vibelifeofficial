import { useCallback, useEffect, useRef, useState } from 'react';
import { getInitials } from '../types/vibe';
import {
  checkRecordingStorageQuota,
  saveRecordingToVault,
  type RecordingSessionType,
  type SavedSessionRecording,
} from '../lib/recordingVault';
import type { RemoteMediaPeer } from './useLiveMediaRoom';

const MAX_RECORDING_DURATION_SEC = 60 * 60; // 1 hour
const MAX_RECORDING_BYTES = 250 * 1024 * 1024; // 250 MB
const MIN_START_FREE_STORAGE_BYTES = 15 * 1024 * 1024; // 15 MB minimum before starting

interface UseSessionRecorderOptions {
  sessionId: string | null;
  title: string;
  sessionType: RecordingSessionType | null;
  selfName: string;
  canIncludeLocalStream?: boolean;
  localStream: MediaStream | null;
  remotePeers: RemoteMediaPeer[];
  isScreenSharing?: boolean;
  spotlightTileKey?: string | null;
  isDataSaverActive?: boolean;
  videoOrientation?: 'portrait' | 'landscape';
  onSaved?: (recording: SavedSessionRecording) => void;
  onError?: (message: string) => void;
}

interface CompositorTile {
  key: string;
  label: string;
  stream: MediaStream | null;
  isScreen: boolean;
  isSpotlight: boolean;
}

const RECORDER_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

interface TrackedAudioSource {
  source: MediaStreamAudioSourceNode;
  trackSignature: string;
}

interface RecordingRunState {
  id: number;
  roomId: string;
  title: string;
  sessionType: RecordingSessionType;
  maxParticipantsCount: number;
  mimeType: string;
  startMs: number;
  hasMixedAudio: boolean;
  stopRequested: boolean;
  finalized: boolean;
  hadError: boolean;
  errorMessage: string | null;
}

function pickSupportedRecorderMimeType(): string {
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function'
  ) {
    return '';
  }
  for (const mime of RECORDER_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore probe error
    }
  }
  return '';
}

function getLiveAudioTrackSignature(stream: MediaStream | null | undefined): string {
  if (!stream) return '';
  const ids = stream
    .getAudioTracks()
    .filter((track) => track.readyState === 'live')
    .map((track) => track.id)
    .sort();
  return ids.join(',');
}

function createMediaRecorderWithFallback(
  stream: MediaStream,
  preferredMimeType: string,
  videoBitsPerSecond: number
): { recorder: MediaRecorder; effectiveMimeType: string } {
  const attempts: MediaRecorderOptions[] = [];
  if (preferredMimeType) {
    attempts.push({
      mimeType: preferredMimeType,
      videoBitsPerSecond,
      audioBitsPerSecond: 64_000,
    });
    attempts.push({ mimeType: preferredMimeType });
  }
  attempts.push({ videoBitsPerSecond, audioBitsPerSecond: 64_000 });
  attempts.push({});

  let lastError: unknown = null;
  for (const options of attempts) {
    try {
      const recorder =
        Object.keys(options).length > 0
          ? new MediaRecorder(stream, options)
          : new MediaRecorder(stream);
      return {
        recorder,
        effectiveMimeType: recorder.mimeType || options.mimeType || preferredMimeType || '',
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to initialize MediaRecorder with any supported codec.');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const radius = Math.max(0, Math.min(r, safeW / 2, safeH / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + safeW - radius, y);
  ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + radius);
  ctx.lineTo(x + safeW, y + safeH - radius);
  ctx.quadraticCurveTo(x + safeW, y + safeH, x + safeW - radius, y + safeH);
  ctx.lineTo(x + radius, y + safeH);
  ctx.quadraticCurveTo(x, y + safeH, x, y + safeH - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawOverflowBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightX: number,
  topY: number
) {
  ctx.save();
  ctx.font = '700 11px system-ui, sans-serif';
  const paddingX = 8;
  const badgeW = Math.ceil(ctx.measureText(text).width) + paddingX * 2;
  const badgeH = 22;
  const bx = rightX - badgeW;
  ctx.fillStyle = 'rgba(5, 8, 17, 0.85)';
  drawRoundedRect(ctx, bx, topY, badgeW, badgeH, 6);
  ctx.fill();
  ctx.strokeStyle = '#00d2ff';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#f4f6fb';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + badgeW / 2, topY + badgeH / 2);
  ctx.restore();
}

export function useSessionRecorder({
  sessionId,
  title,
  sessionType,
  selfName,
  canIncludeLocalStream = true,
  localStream,
  remotePeers,
  isScreenSharing = false,
  spotlightTileKey = null,
  isDataSaverActive = false,
  videoOrientation = 'portrait',
  onSaved,
  onError,
}: UseSessionRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isSavingRecording, setIsSavingRecording] = useState(false);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);

  const recordingSupported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';

  // Keep latest reactive inputs for the frame loop & stop handler
  const latestRef = useRef({
    sessionId,
    title,
    sessionType,
    selfName,
    canIncludeLocalStream,
    localStream,
    remotePeers,
    isScreenSharing,
    spotlightTileKey,
    isDataSaverActive,
    videoOrientation,
    onSaved,
    onError,
  });

  useEffect(() => {
    latestRef.current = {
      sessionId,
      title,
      sessionType,
      selfName,
      canIncludeLocalStream,
      localStream,
      remotePeers,
      isScreenSharing,
      spotlightTileKey,
      isDataSaverActive,
      videoOrientation,
      onSaved,
      onError,
    };
  }, [
    sessionId,
    title,
    sessionType,
    selfName,
    canIncludeLocalStream,
    localStream,
    remotePeers,
    isScreenSharing,
    spotlightTileKey,
    isDataSaverActive,
    videoOrientation,
    onSaved,
    onError,
  ]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const drawIntervalRef = useRef<number | null>(null);
  const elapsedIntervalRef = useRef<number | null>(null);
  const errorFinalizeTimerRef = useRef<number | null>(null);
  const runCounterRef = useRef<number>(0);
  const activeRunRef = useRef<RecordingRunState | null>(null);
  const isStartingRef = useRef<boolean>(false);
  const isSavingRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const startAbortedRef = useRef<boolean>(false);

  const videoMapRef = useRef<Map<MediaStream, HTMLVideoElement>>(new Map());
  const videoPlayRetryRef = useRef<WeakMap<HTMLVideoElement, number>>(new WeakMap());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const silentOscRef = useRef<OscillatorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const audioSourcesRef = useRef<Map<MediaStream, TrackedAudioSource>>(new Map());
  const observedAudioStreamsRef = useRef<Map<MediaStream, () => void>>(new Map());
  const observedAudioTracksRef = useRef<Map<MediaStreamTrack, () => void>>(new Map());
  const syncAudioSourcesRef = useRef<() => void>(() => {});
  const combinedStreamRef = useRef<MediaStream | null>(null);
  const stopPromiseRef = useRef<Promise<SavedSessionRecording | null> | null>(null);
  const stopResolverRef = useRef<((rec: SavedSessionRecording | null) => void) | null>(null);

  const clearTimers = useCallback(() => {
    if (drawIntervalRef.current !== null) {
      window.clearInterval(drawIntervalRef.current);
      drawIntervalRef.current = null;
    }
    if (elapsedIntervalRef.current !== null) {
      window.clearInterval(elapsedIntervalRef.current);
      elapsedIntervalRef.current = null;
    }
  }, []);

  const clearAudioListeners = useCallback(() => {
    for (const [, removeListeners] of observedAudioTracksRef.current) {
      try {
        removeListeners();
      } catch {
        // Ignore listener removal errors
      }
    }
    observedAudioTracksRef.current.clear();

    for (const [, removeListeners] of observedAudioStreamsRef.current) {
      try {
        removeListeners();
      } catch {
        // Ignore listener removal errors
      }
    }
    observedAudioStreamsRef.current.clear();
  }, []);

  const cleanupResources = useCallback(() => {
    clearTimers();
    if (errorFinalizeTimerRef.current !== null) {
      window.clearTimeout(errorFinalizeTimerRef.current);
      errorFinalizeTimerRef.current = null;
    }
    clearAudioListeners();

    for (const [, vid] of videoMapRef.current) {
      try {
        vid.pause();
        vid.srcObject = null;
      } catch {
        // Ignore cleanup errors
      }
    }
    videoMapRef.current.clear();
    videoPlayRetryRef.current = new WeakMap();

    for (const [, tracked] of audioSourcesRef.current) {
      try {
        tracked.source.disconnect();
      } catch {
        // Ignore
      }
    }
    audioSourcesRef.current.clear();

    if (silentOscRef.current) {
      try {
        silentOscRef.current.stop();
      } catch {
        // Oscillator may already be stopped
      }
      try {
        silentOscRef.current.disconnect();
      } catch {
        // Ignore
      }
      silentOscRef.current = null;
    }

    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      silentGainRef.current = null;
    }

    if (audioDestRef.current) {
      try {
        for (const track of audioDestRef.current.stream.getTracks()) {
          track.stop();
        }
      } catch {
        // Ignore
      }
      audioDestRef.current = null;
    }

    if (audioCtxRef.current) {
      const ctxToClose = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctxToClose.state !== 'closed') {
        ctxToClose.close().catch(() => {});
      }
    }

    if (canvasStreamRef.current) {
      for (const track of canvasStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      canvasStreamRef.current = null;
    }

    if (combinedStreamRef.current) {
      for (const track of combinedStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      combinedStreamRef.current = null;
    }

    canvasRef.current = null;
    recorderRef.current = null;
  }, [clearAudioListeners, clearTimers]);

  const resolveStop = useCallback((result: SavedSessionRecording | null) => {
    const resolver = stopResolverRef.current;
    stopResolverRef.current = null;
    stopPromiseRef.current = null;
    resolver?.(result);
  }, []);

  // Sync active audio sources dynamically while recording, including track changes on an existing MediaStream
  const syncAudioSources = useCallback(() => {
    const ctx = audioCtxRef.current;
    const dest = audioDestRef.current;
    if (!ctx || !dest || ctx.state === 'closed') {
      clearAudioListeners();
      return;
    }

    const { canIncludeLocalStream: includeLocal, localStream: local, remotePeers: peers } =
      latestRef.current;

    const candidateStreams = new Set<MediaStream>();
    if (includeLocal && local) {
      candidateStreams.add(local);
    }
    for (const peer of peers) {
      if (peer.stream) {
        candidateStreams.add(peer.stream);
      }
    }

    // Remove stream listeners for streams that are no longer active candidates
    for (const [stream, removeListeners] of observedAudioStreamsRef.current.entries()) {
      if (!candidateStreams.has(stream)) {
        try {
          removeListeners();
        } catch {
          // Ignore
        }
        observedAudioStreamsRef.current.delete(stream);
      }
    }

    // Attach addtrack/removetrack listeners once per active candidate stream
    for (const stream of candidateStreams) {
      if (
        !observedAudioStreamsRef.current.has(stream) &&
        typeof stream.addEventListener === 'function'
      ) {
        const handleStreamTrackChange = () => {
          syncAudioSourcesRef.current();
        };
        stream.addEventListener('addtrack', handleStreamTrackChange);
        stream.addEventListener('removetrack', handleStreamTrackChange);
        observedAudioStreamsRef.current.set(stream, () => {
          stream.removeEventListener('addtrack', handleStreamTrackChange);
          stream.removeEventListener('removetrack', handleStreamTrackChange);
        });
      }
    }

    // Track ended events once per audio track across all candidate streams
    const candidateAudioTracks = new Set<MediaStreamTrack>();
    for (const stream of candidateStreams) {
      for (const track of stream.getAudioTracks()) {
        candidateAudioTracks.add(track);
      }
    }
    for (const [track, removeListeners] of observedAudioTracksRef.current.entries()) {
      if (!candidateAudioTracks.has(track)) {
        try {
          removeListeners();
        } catch {
          // Ignore
        }
        observedAudioTracksRef.current.delete(track);
      }
    }
    for (const track of candidateAudioTracks) {
      if (
        !observedAudioTracksRef.current.has(track) &&
        typeof track.addEventListener === 'function'
      ) {
        const handleTrackEnded = () => {
          syncAudioSourcesRef.current();
        };
        track.addEventListener('ended', handleTrackEnded);
        observedAudioTracksRef.current.set(track, () => {
          track.removeEventListener('ended', handleTrackEnded);
        });
      }
    }

    const desiredStreams = new Map<MediaStream, string>();
    for (const stream of candidateStreams) {
      const sig = getLiveAudioTrackSignature(stream);
      if (sig) desiredStreams.set(stream, sig);
    }

    // Remove stale streams or streams whose live audio track set changed
    for (const [stream, tracked] of audioSourcesRef.current.entries()) {
      const nextSig = desiredStreams.get(stream);
      if (!nextSig || nextSig !== tracked.trackSignature) {
        try {
          tracked.source.disconnect();
        } catch {
          // Ignore
        }
        audioSourcesRef.current.delete(stream);
      }
    }

    // Connect newly arrived or track-updated streams
    let addedSource = false;
    for (const [stream, trackSignature] of desiredStreams.entries()) {
      if (!audioSourcesRef.current.has(stream)) {
        try {
          const source = ctx.createMediaStreamSource(stream);
          source.connect(dest);
          audioSourcesRef.current.set(stream, { source, trackSignature });
          addedSource = true;
        } catch {
          // Ignore stream source error if browser rejects track
        }
      }
    }

    if (addedSource && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }, [clearAudioListeners]);

  useEffect(() => {
    syncAudioSourcesRef.current = syncAudioSources;
  }, [syncAudioSources]);

  useEffect(() => {
    if (!isRecording) return;
    syncAudioSources();
  }, [isRecording, localStream, remotePeers, canIncludeLocalStream, syncAudioSources]);

  const stopAndSaveRecording = useCallback((): Promise<SavedSessionRecording | null> => {
    if (stopPromiseRef.current) {
      return stopPromiseRef.current;
    }

    if (isStartingRef.current && !recorderRef.current) {
      startAbortedRef.current = true;
      return Promise.resolve(null);
    }

    const recorder = recorderRef.current;
    const activeRun = activeRunRef.current;

    if (!recorder || !activeRun || activeRun.finalized) {
      if (isMountedRef.current) {
        setIsRecording(false);
        setRecordingElapsedSec(0);
      }
      if (!isSavingRef.current) {
        cleanupResources();
      }
      return Promise.resolve(null);
    }

    if (recorder.state === 'inactive') {
      if (activeRun.stopRequested) {
        // Already stopping; wait for queued onstop handler to finalize.
        const pendingPromise = new Promise<SavedSessionRecording | null>((resolve) => {
          stopResolverRef.current = resolve;
        });
        stopPromiseRef.current = pendingPromise;
        return pendingPromise;
      }
      if (isMountedRef.current) {
        setIsRecording(false);
        setRecordingElapsedSec(0);
      }
      cleanupResources();
      return Promise.resolve(null);
    }

    if (isMountedRef.current) {
      setIsSavingRecording(true);
    }

    const promise = new Promise<SavedSessionRecording | null>((resolve) => {
      stopResolverRef.current = resolve;
      if (activeRun.stopRequested) {
        return;
      }
      activeRun.stopRequested = true;
      try {
        recorder.stop();
      } catch (err) {
        if (activeRun.finalized) {
          return;
        }
        activeRun.finalized = true;
        activeRunRef.current = null;
        chunksRef.current = [];
        isSavingRef.current = false;
        cleanupResources();
        if (isMountedRef.current) {
          setIsRecording(false);
          setIsSavingRecording(false);
          setRecordingElapsedSec(0);
          latestRef.current.onError?.(
            err instanceof Error ? err.message : 'Unable to finalize recording.'
          );
        }
        resolveStop(null);
      }
    });

    stopPromiseRef.current = promise;
    return promise;
  }, [cleanupResources, resolveStop]);

  const startRecording = useCallback(async () => {
    if (!recordingSupported) {
      latestRef.current.onError?.(
        'Recording is not supported in this browser. Try Chrome, Edge, or Android Chrome.'
      );
      return;
    }
    if (
      isStartingRef.current ||
      isSavingRef.current ||
      (recorderRef.current && recorderRef.current.state !== 'inactive') ||
      (activeRunRef.current && !activeRunRef.current.finalized)
    ) {
      return;
    }

    const snap = latestRef.current;
    if (!snap.sessionId || !snap.sessionType) {
      snap.onError?.('Join a Live Broadcast or Video Conference before starting recording.');
      return;
    }

    const startQuota = await checkRecordingStorageQuota(MIN_START_FREE_STORAGE_BYTES);
    if (!startQuota.ok) {
      snap.onError?.(
        'Not enough device storage to start recording. Delete older recordings or free space and try again.'
      );
      return;
    }

    isStartingRef.current = true;
    startAbortedRef.current = false;
    const runId = ++runCounterRef.current;
    const startSessionId = snap.sessionId;
    const startSessionType = snap.sessionType;
    let audioWarningMessage: string | null = null;
    let hasMixedAudio = false;
    let totalBufferedBytes = 0;

    try {
      const hasScreenSpotlight =
        (Boolean(snap.canIncludeLocalStream) && Boolean(snap.isScreenSharing)) ||
        snap.remotePeers.some((p) => p.isScreenSharing);
      const isPortraitRec = snap.videoOrientation === 'portrait' && !hasScreenSpotlight;
      const width = isPortraitRec
        ? snap.isDataSaverActive
          ? 450
          : 720
        : snap.isDataSaverActive
          ? 854
          : 1280;
      const height = isPortraitRec
        ? snap.isDataSaverActive
          ? 800
          : 1280
        : snap.isDataSaverActive
          ? 480
          : 720;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvasRef.current = canvas;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize video compositor canvas.');
      }

      // Setup mixed audio destination when Web Audio API is available
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (typeof AudioCtx !== 'function') {
        audioWarningMessage =
          'Recording started in video-only mode: Web Audio is unavailable in this browser, so mixed audio cannot be captured.';
        console.warn(audioWarningMessage);
      } else {
        try {
          const audioCtx = new AudioCtx();
          audioCtxRef.current = audioCtx;
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }

          if (
            !isMountedRef.current ||
            startAbortedRef.current ||
            latestRef.current.sessionId !== startSessionId
          ) {
            cleanupResources();
            return;
          }

          if (
            audioCtx.state !== 'closed' &&
            typeof audioCtx.createMediaStreamDestination === 'function'
          ) {
            const dest = audioCtx.createMediaStreamDestination();
            const silentOsc = audioCtx.createOscillator();
            const silentGain = audioCtx.createGain();
            silentGain.gain.value = 0;
            silentOsc.connect(silentGain);
            silentGain.connect(dest);
            silentOsc.start();

            silentOscRef.current = silentOsc;
            silentGainRef.current = silentGain;
            audioDestRef.current = dest;
            hasMixedAudio = audioCtx.state === 'running';

            if (!hasMixedAudio) {
              audioWarningMessage =
                'Recording video; mixed audio may be unavailable because the browser kept audio capture suspended.';
              console.warn(audioWarningMessage);
            }
          } else {
            audioWarningMessage =
              'Recording started in video-only mode: mixed audio capture is unavailable in this browser.';
            console.warn(audioWarningMessage);
          }
        } catch (audioErr) {
          audioWarningMessage =
            'Recording started in video-only mode: mixed audio capture could not be initialized.';
          console.warn(audioWarningMessage, audioErr);
          if (silentOscRef.current) {
            try {
              silentOscRef.current.stop();
            } catch {
              // Ignore
            }
            try {
              silentOscRef.current.disconnect();
            } catch {
              // Ignore
            }
            silentOscRef.current = null;
          }
          if (silentGainRef.current) {
            try {
              silentGainRef.current.disconnect();
            } catch {
              // Ignore
            }
            silentGainRef.current = null;
          }
          if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
            audioCtxRef.current.close().catch(() => {});
          }
          audioCtxRef.current = null;
          audioDestRef.current = null;
          hasMixedAudio = false;
        }
      }

      if (
        !isMountedRef.current ||
        startAbortedRef.current ||
        latestRef.current.sessionId !== startSessionId
      ) {
        cleanupResources();
        return;
      }

      const ensureVideoEl = (stream: MediaStream): HTMLVideoElement => {
        let vid = videoMapRef.current.get(stream);
        if (!vid) {
          vid = document.createElement('video');
          vid.muted = true;
          vid.setAttribute('muted', '');
          vid.playsInline = true;
          vid.setAttribute('playsinline', '');
          vid.autoplay = true;
          vid.srcObject = stream;
          vid.play().catch(() => {});
          videoMapRef.current.set(stream, vid);
          videoPlayRetryRef.current.set(vid, Date.now());
        } else if (vid.paused && vid.readyState >= 2) {
          const lastTry = videoPlayRetryRef.current.get(vid) ?? 0;
          const now = Date.now();
          if (now - lastTry > 2000) {
            videoPlayRetryRef.current.set(vid, now);
            vid.play().catch(() => {});
          }
        }
        return vid;
      };

      const drawTile = (
        tile: CompositorTile,
        x: number,
        y: number,
        w: number,
        h: number
      ) => {
        const safeW = Math.max(1, w);
        const safeH = Math.max(1, h);

        ctx.save();
        drawRoundedRect(ctx, x, y, safeW, safeH, 12);
        ctx.clip();

        ctx.fillStyle = '#101420';
        ctx.fillRect(x, y, safeW, safeH);

        const hasLiveVideo = Boolean(
          tile.stream &&
            tile.stream
              .getVideoTracks()
              .some((t) => t.readyState === 'live' && t.enabled)
        );

        let drewVideo = false;
        if (hasLiveVideo && tile.stream) {
          const vid = ensureVideoEl(tile.stream);
          if (vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
            const vw = vid.videoWidth;
            const vh = vid.videoHeight;
            if (tile.isScreen) {
              // Contain screen share cleanly inside tile
              ctx.fillStyle = '#000000';
              ctx.fillRect(x, y, safeW, safeH);
              const scale = Math.min(safeW / vw, safeH / vh);
              const dw = vw * scale;
              const dh = vh * scale;
              ctx.drawImage(vid, x + (safeW - dw) / 2, y + (safeH - dh) / 2, dw, dh);
            } else {
              // Cover camera stream inside tile
              const scale = Math.max(safeW / vw, safeH / vh);
              const dw = vw * scale;
              const dh = vh * scale;
              ctx.drawImage(vid, x + (safeW - dw) / 2, y + (safeH - dh) / 2, dw, dh);
            }
            drewVideo = true;
          }
        }

        if (!drewVideo) {
          // Avatar placeholder tile
          const r = Math.max(14, Math.min(safeW, safeH) * 0.16);
          ctx.fillStyle = '#161c2c';
          ctx.beginPath();
          ctx.arc(x + safeW / 2, y + safeH / 2 - 8, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = tile.key === 'self' ? '#00d2ff' : '#2f3b59';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = tile.key === 'self' ? '#00d2ff' : '#f5c542';
          ctx.font = `700 ${Math.max(11, Math.round(r * 0.65))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(getInitials(tile.label), x + safeW / 2, y + safeH / 2 - 8);
        }

        // Nameplate pill clipped to available tile width
        const maxPillW = Math.max(0, Math.min(safeW - 16, 220));
        if (maxPillW >= 32 && safeH >= 48) {
          const pillH = Math.max(18, Math.min(28, safeH * 0.16));
          const pillX = x + 8;
          const pillY = y + safeH - pillH - 8;
          ctx.save();
          drawRoundedRect(ctx, pillX, pillY, maxPillW, pillH, 6);
          ctx.fillStyle = 'rgba(5, 8, 17, 0.72)';
          ctx.fill();
          ctx.clip();

          ctx.fillStyle = '#f4f6fb';
          ctx.font = `600 ${Math.max(10, Math.min(13, pillH * 0.5))}px system-ui, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tile.label.slice(0, 26), pillX + 7, pillY + pillH / 2);
          ctx.restore();
        }

        ctx.restore();

        // Tile border
        ctx.strokeStyle = tile.isScreen || tile.isSpotlight ? '#00d2ff' : '#21293e';
        ctx.lineWidth = tile.isScreen || tile.isSpotlight ? 2 : 1;
        drawRoundedRect(ctx, x, y, safeW, safeH, 12);
        ctx.stroke();
      };

      const renderFrame = () => {
        const cur = latestRef.current;
        const runStartMs = activeRunRef.current?.startMs ?? Date.now();
        ctx.fillStyle = '#050811';
        ctx.fillRect(0, 0, width, height);

        const tiles: CompositorTile[] = [];
        if (cur.canIncludeLocalStream) {
          tiles.push({
            key: 'self',
            label: `${cur.selfName} (You)`,
            stream: cur.localStream,
            isScreen: Boolean(cur.isScreenSharing),
            isSpotlight: cur.spotlightTileKey === 'self' || Boolean(cur.isScreenSharing),
          });
        }

        for (const rp of cur.remotePeers) {
          tiles.push({
            key: rp.peerId,
            label: rp.displayName,
            stream: rp.stream,
            isScreen: Boolean(rp.isScreenSharing),
            isSpotlight:
              cur.spotlightTileKey === rp.peerId || Boolean(rp.isScreenSharing),
          });
        }

        if (activeRunRef.current && tiles.length > activeRunRef.current.maxParticipantsCount) {
          activeRunRef.current.maxParticipantsCount = tiles.length;
        }

        // Cleanup video elements for streams no longer active
        const activeStreams = new Set(
          tiles.map((t) => t.stream).filter((s): s is MediaStream => Boolean(s))
        );
        for (const [stream, vid] of videoMapRef.current.entries()) {
          if (!activeStreams.has(stream)) {
            try {
              vid.pause();
              vid.srcObject = null;
            } catch {
              // Ignore
            }
            videoMapRef.current.delete(stream);
          }
        }

        const pad = 12;
        const headerH = 34;
        const stageY = headerH + 6;
        const stageW = Math.max(1, width - pad * 2);
        const stageH = Math.max(1, height - stageY - pad);

        if (tiles.length === 0) {
          ctx.fillStyle = '#93a0ba';
          ctx.font = '600 18px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Recording Vibelife Session...', width / 2, height / 2);
        } else {
          const spotlight =
            tiles.find((t) => t.key === cur.spotlightTileKey) ||
            tiles.find((t) => t.isScreen) ||
            null;

          if (spotlight && tiles.length > 1) {
            const others = tiles.filter((t) => t.key !== spotlight.key);
            const gap = 8;

            if (height > width) {
              // Portrait layout: spotlight on top, participant strip horizontally below
              const mainH = Math.round(stageH * 0.72);
              const stripY = stageY + mainH + gap;
              const stripH = Math.max(1, stageH - mainH - gap);
              drawTile(spotlight, pad, stageY, stageW, mainH);

              const maxStripTiles = Math.min(others.length, 4);
              const tileW = Math.max(
                1,
                Math.floor((stageW - (maxStripTiles - 1) * gap) / maxStripTiles)
              );
              for (let i = 0; i < maxStripTiles; i++) {
                drawTile(others[i], pad + i * (tileW + gap), stripY, tileW, stripH);
              }
              const overflow = others.length - maxStripTiles;
              if (overflow > 0) {
                drawOverflowBadge(
                  ctx,
                  `+${overflow} not shown`,
                  pad + stageW - 6,
                  stripY + 6
                );
              }
            } else {
              // Landscape layout: spotlight on left, participant strip vertically on right
              const mainW = Math.round(stageW * 0.74);
              const sideX = pad + mainW + 10;
              const sideW = Math.max(1, stageW - mainW - 10);
              drawTile(spotlight, pad, stageY, mainW, stageH);

              const maxSideTiles = Math.min(others.length, 5);
              const tileH = Math.max(
                1,
                Math.floor((stageH - (maxSideTiles - 1) * gap) / maxSideTiles)
              );
              for (let i = 0; i < maxSideTiles; i++) {
                drawTile(
                  others[i],
                  sideX,
                  stageY + i * (tileH + gap),
                  sideW,
                  tileH
                );
              }
              const overflow = others.length - maxSideTiles;
              if (overflow > 0) {
                drawOverflowBadge(
                  ctx,
                  `+${overflow} not shown`,
                  sideX + sideW - 6,
                  stageY + 6
                );
              }
            }
          } else {
            const visible = tiles.slice(0, 25);
            const count = visible.length;
            const cols =
              count === 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : count <= 16 ? 4 : 5;
            const rows = Math.ceil(count / cols);
            const gap = 8;
            const cellW = Math.max(1, Math.floor((stageW - gap * (cols - 1)) / cols));
            const cellH = Math.max(1, Math.floor((stageH - gap * (rows - 1)) / rows));

            visible.forEach((tile, idx) => {
              const col = idx % cols;
              const row = Math.floor(idx / cols);
              drawTile(
                tile,
                pad + col * (cellW + gap),
                stageY + row * (cellH + gap),
                cellW,
                cellH
              );
            });

            const overflow = tiles.length - visible.length;
            if (overflow > 0) {
              drawOverflowBadge(
                ctx,
                `Showing ${visible.length}/${tiles.length} (+${overflow})`,
                pad + stageW - 6,
                stageY + 6
              );
            }
          }
        }

        // Top bar branding + timer
        ctx.fillStyle = '#0b101d';
        ctx.fillRect(0, 0, width, headerH);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(18, headerH / 2, 5, 0, Math.PI * 2);
        ctx.fill();

        const sec = Math.max(0, Math.floor((Date.now() - runStartMs) / 1000));
        const mm = String(Math.floor(sec / 60)).padStart(2, '0');
        const ss = String(sec % 60).padStart(2, '0');

        ctx.fillStyle = '#fca5a5';
        ctx.font = '700 13px monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`REC ${mm}:${ss}`, width - 16, headerH / 2);

        ctx.save();
        ctx.beginPath();
        ctx.rect(30, 0, Math.max(0, width - 130), headerH);
        ctx.clip();
        ctx.fillStyle = '#f4f6fb';
        ctx.font = '700 13px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`Vibelife · ${cur.title.slice(0, 48)}`, 30, headerH / 2);
        ctx.restore();
      };

      const initialIncludedCount =
        (snap.canIncludeLocalStream ? 1 : 0) + snap.remotePeers.length;
      const runState: RecordingRunState = {
        id: runId,
        roomId: startSessionId,
        title: snap.title || 'Vibelife Session',
        sessionType: startSessionType,
        maxParticipantsCount: initialIncludedCount,
        mimeType: '',
        startMs: Date.now(),
        hasMixedAudio,
        stopRequested: false,
        finalized: false,
        hadError: false,
        errorMessage: null,
      };
      activeRunRef.current = runState;

      renderFrame();
      drawIntervalRef.current = window.setInterval(renderFrame, Math.round(1000 / 24));

      const canvasStream = canvas.captureStream(24);
      canvasStreamRef.current = canvasStream;
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      if (audioDestRef.current) {
        tracks.push(...audioDestRef.current.stream.getAudioTracks());
      }
      const combinedStream = new MediaStream(tracks);
      combinedStreamRef.current = combinedStream;

      const preferredMimeType = pickSupportedRecorderMimeType();
      const videoBitsPerSecond = snap.isDataSaverActive ? 650_000 : 1_600_000;
      const { recorder, effectiveMimeType } = createMediaRecorderWithFallback(
        combinedStream,
        preferredMimeType,
        videoBitsPerSecond
      );
      runState.mimeType = effectiveMimeType || 'video/webm';

      chunksRef.current = [];
      totalBufferedBytes = 0;

      const triggerCapStop = (reason: string) => {
        if (runState.finalized || runState.stopRequested || activeRunRef.current?.id !== runState.id) {
          return;
        }
        runState.stopRequested = true;
        clearTimers();
        if (isMountedRef.current) {
          setIsSavingRecording(true);
          latestRef.current.onError?.(reason);
        }
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        } catch {
          void finalizeRecording();
        }
      };

      recorder.ondataavailable = (ev: BlobEvent) => {
        // Keep collecting chunks until onstop/onerror finalizes this run
        if (activeRunRef.current?.id !== runState.id || runState.finalized) return;
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
          totalBufferedBytes += ev.data.size;
          if (totalBufferedBytes >= MAX_RECORDING_BYTES) {
            triggerCapStop(
              'Recording reached the 250 MB safety limit and is being saved automatically.'
            );
          }
        }
      };

      const finalizeRecording = async () => {
        if (runState.finalized || activeRunRef.current?.id !== runState.id) return;
        runState.finalized = true;
        activeRunRef.current = null;

        // Snapshot chunks and metadata BEFORE cleanup releases streams/refs
        const recordedChunks = [...chunksRef.current];
        chunksRef.current = [];
        const firstChunkType =
          recordedChunks[0] instanceof Blob ? recordedChunks[0].type : '';
        const finalMimeType =
          recorder.mimeType || firstChunkType || runState.mimeType || 'video/webm';
        const elapsed = Math.max(1, Math.round((Date.now() - runState.startMs) / 1000));
        const recordedBlob = new Blob(recordedChunks, { type: finalMimeType });
        const finalIncludedCount =
          (latestRef.current.canIncludeLocalStream ? 1 : 0) +
          latestRef.current.remotePeers.length;
        const participantsToRecord = Math.max(
          1,
          runState.maxParticipantsCount,
          finalIncludedCount
        );

        cleanupResources();
        if (isMountedRef.current) {
          setIsRecording(false);
          setRecordingElapsedSec(0);
        }

        if (recordedBlob.size === 0) {
          isSavingRef.current = false;
          if (isMountedRef.current) {
            setIsSavingRecording(false);
            latestRef.current.onError?.(
              runState.hadError
                ? runState.errorMessage
                  ? `Recording stopped due to a media encoder error (${runState.errorMessage}) and no recoverable data was captured.`
                  : 'Recording stopped due to a media encoder error and no recoverable data was captured.'
                : 'Recording was empty and could not be saved.'
            );
          }
          resolveStop(null);
          return;
        }

        isSavingRef.current = true;
        if (isMountedRef.current) {
          setIsSavingRecording(true);
        }

        try {
          const saved = await saveRecordingToVault({
            title: runState.title,
            roomId: runState.roomId,
            sessionType: runState.sessionType,
            durationSec: elapsed,
            mimeType: recordedBlob.type || finalMimeType,
            participantsCount: participantsToRecord,
            blob: recordedBlob,
          });
          isSavingRef.current = false;
          if (isMountedRef.current) {
            setIsSavingRecording(false);
            latestRef.current.onSaved?.(saved);
            if (runState.hadError) {
              latestRef.current.onError?.(
                runState.errorMessage
                  ? `Recording ended early due to a media encoder error (${runState.errorMessage}). A partial recording was saved.`
                  : 'Recording ended early due to a media encoder error. A partial recording was saved.'
              );
            }
          }
          resolveStop(saved);
        } catch (err) {
          isSavingRef.current = false;
          const saveErrorMsg =
            err instanceof Error ? err.message : 'Failed to save recording locally.';
          if (isMountedRef.current) {
            setIsSavingRecording(false);
            latestRef.current.onError?.(
              runState.hadError
                ? `Recording stopped due to a media encoder error and the partial recording could not be saved: ${saveErrorMsg}`
                : saveErrorMsg
            );
          }
          resolveStop(null);
        }
      };

      recorder.onerror = (ev: Event) => {
        if (runState.finalized || activeRunRef.current?.id !== runState.id) return;

        const errorObj = (ev as Event & { error?: DOMException | Error | null }).error;
        const detail =
          errorObj && typeof errorObj.message === 'string' && errorObj.message.trim()
            ? errorObj.message.trim()
            : errorObj && typeof errorObj.name === 'string' && errorObj.name.trim()
              ? errorObj.name.trim()
              : null;

        runState.hadError = true;
        if (!runState.errorMessage && detail) {
          runState.errorMessage = detail;
        }

        // Stop drawing/elapsed ticks while waiting for pending dataavailable/onstop events
        clearTimers();
        if (isMountedRef.current) {
          setIsSavingRecording(true);
        }

        if (recorder.state !== 'inactive' && !runState.stopRequested) {
          runState.stopRequested = true;
          try {
            recorder.stop();
          } catch {
            void finalizeRecording();
            return;
          }
        } else {
          runState.stopRequested = true;
        }

        // Fallback finalization in case the browser never dispatches onstop after onerror
        if (!runState.finalized && errorFinalizeTimerRef.current === null) {
          errorFinalizeTimerRef.current = window.setTimeout(() => {
            errorFinalizeTimerRef.current = null;
            void finalizeRecording();
          }, 2000);
        }
      };

      recorder.onstop = () => {
        void finalizeRecording();
      };

      recorderRef.current = recorder;
      syncAudioSources();
      recorder.start(1000);

      if (isMountedRef.current) {
        setIsRecording(true);
        setRecordingElapsedSec(0);
        if (audioWarningMessage) {
          latestRef.current.onError?.(audioWarningMessage);
        }
      }
      elapsedIntervalRef.current = window.setInterval(() => {
        if (!isMountedRef.current || activeRunRef.current?.id !== runState.id) return;
        const elapsedSec = Math.max(0, Math.floor((Date.now() - runState.startMs) / 1000));
        setRecordingElapsedSec(elapsedSec);
        if (elapsedSec >= MAX_RECORDING_DURATION_SEC) {
          triggerCapStop(
            'Recording reached the 60-minute safety limit and is being saved automatically.'
          );
        }
      }, 500);
    } catch (err) {
      if (activeRunRef.current?.id === runId) {
        activeRunRef.current.finalized = true;
        activeRunRef.current = null;
      }
      chunksRef.current = [];
      isSavingRef.current = false;
      cleanupResources();
      if (isMountedRef.current) {
        setIsRecording(false);
        setIsSavingRecording(false);
        setRecordingElapsedSec(0);
        latestRef.current.onError?.(
          err instanceof Error ? err.message : 'Unable to start session recording.'
        );
      }
      resolveStop(null);
    } finally {
      isStartingRef.current = false;
      startAbortedRef.current = false;
    }
  }, [cleanupResources, recordingSupported, resolveStop, syncAudioSources]);

  // Auto-save if the active session disappears or switches to a different room while recording
  useEffect(() => {
    const activeRun = activeRunRef.current;
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive' || !activeRun || activeRun.finalized) {
      return;
    }
    if (!sessionId || sessionId !== activeRun.roomId) {
      void stopAndSaveRecording();
    }
  }, [sessionId, stopAndSaveRecording]);

  // Final cleanup on unmount (StrictMode safe: re-marks mounted on setup)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      startAbortedRef.current = true;
      clearTimers();

      const recorder = recorderRef.current;
      const activeRun = activeRunRef.current;
      if (activeRun && !activeRun.finalized) {
        if (recorder && recorder.state !== 'inactive') {
          if (!activeRun.stopRequested) {
            activeRun.stopRequested = true;
            try {
              recorder.stop();
            } catch {
              activeRun.finalized = true;
              activeRunRef.current = null;
              chunksRef.current = [];
              isSavingRef.current = false;
              cleanupResources();
              resolveStop(null);
              return;
            }
          }
          // Arm fallback cleanup in case onstop never fires after unmount
          if (errorFinalizeTimerRef.current === null) {
            errorFinalizeTimerRef.current = window.setTimeout(() => {
              errorFinalizeTimerRef.current = null;
              if (activeRun && !activeRun.finalized) {
                activeRun.finalized = true;
                activeRunRef.current = null;
                chunksRef.current = [];
                isSavingRef.current = false;
                cleanupResources();
                resolveStop(null);
              }
            }, 2500);
          }
          return;
        }
        if (activeRun.stopRequested) {
          // Recorder transitioned to inactive and onstop is queued; do not discard chunks prematurely.
          return;
        }
      }

      if (!isSavingRef.current) {
        cleanupResources();
      }
      resolveStop(null);
    };
  }, [cleanupResources, clearTimers, resolveStop]);

  return {
    isRecording,
    isSavingRecording,
    recordingElapsedSec,
    recordingSupported,
    startRecording,
    stopAndSaveRecording,
  };
}
