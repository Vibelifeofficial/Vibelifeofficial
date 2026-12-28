export const NATIVE_MEDIA_BRIDGE_GLOBAL = 'VibeMediaBridge';
export const NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE = 'vibelife:media-state';

export interface NativeMediaState {
  audioActive: boolean;
  videoActive: boolean;
}

export interface NativeMediaBridgePayload extends NativeMediaState {
  type: typeof NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE;
}

interface NativeMediaBridgeTarget {
  postMessage: (message: string) => void;
}

const instanceStates = new Map<string, NativeMediaState>();
let lastPostedState: NativeMediaState | null = null;
let instanceCounter = 0;
let unloadListenerTarget: object | null = null;

function normalizeState(state: NativeMediaState): NativeMediaState {
  return {
    audioActive: Boolean(state && typeof state === 'object' && state.audioActive === true),
    videoActive: Boolean(state && typeof state === 'object' && state.videoActive === true),
  };
}

function getBridgeTarget(): NativeMediaBridgeTarget | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as Record<string, unknown>)[NATIVE_MEDIA_BRIDGE_GLOBAL];
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as { postMessage?: unknown }).postMessage === 'function'
  ) {
    return candidate as NativeMediaBridgeTarget;
  }
  return null;
}

function ensureUnloadListeners(): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  if (unloadListenerTarget === window) return;
  unloadListenerTarget = window;
  const handlePageExit = () => {
    resetAllNativeMediaStates();
  };
  window.addEventListener('pagehide', handlePageExit);
  window.addEventListener('beforeunload', handlePageExit);
}

function postAggregatedState(force = false): boolean {
  const next = computeAggregatedNativeMediaState();
  if (
    !force &&
    lastPostedState &&
    lastPostedState.audioActive === next.audioActive &&
    lastPostedState.videoActive === next.videoActive
  ) {
    return false;
  }

  const target = getBridgeTarget();
  if (!target) {
    return false;
  }

  const payload: NativeMediaBridgePayload = {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: next.audioActive,
    videoActive: next.videoActive,
  };

  try {
    target.postMessage(JSON.stringify(payload));
    lastPostedState = next;
    return true;
  } catch {
    return false;
  }
}

export function createNativeMediaBridgeInstanceId(prefix = 'media'): string {
  instanceCounter += 1;
  return `${prefix}_${instanceCounter}`;
}

export function computeAggregatedNativeMediaState(): NativeMediaState {
  let audioActive = false;
  let videoActive = false;
  for (const state of instanceStates.values()) {
    if (state.audioActive) audioActive = true;
    if (state.videoActive) videoActive = true;
    if (audioActive && videoActive) break;
  }
  return { audioActive, videoActive };
}

export function reportNativeMediaState(instanceId: string, state: NativeMediaState): boolean {
  if (!instanceId || typeof instanceId !== 'string') return false;
  ensureUnloadListeners();
  const normalized = normalizeState(state);
  if (!normalized.audioActive && !normalized.videoActive) {
    instanceStates.delete(instanceId);
  } else {
    instanceStates.set(instanceId, normalized);
  }
  return postAggregatedState(false);
}

export function clearNativeMediaState(instanceId: string): boolean {
  if (!instanceId || typeof instanceId !== 'string') return false;
  instanceStates.delete(instanceId);
  return postAggregatedState(false);
}

export function resetAllNativeMediaStates(): boolean {
  instanceStates.clear();
  return postAggregatedState(true);
}
