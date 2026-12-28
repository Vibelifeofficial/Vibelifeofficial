import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import React from 'react';

import {
  NATIVE_MEDIA_BRIDGE_GLOBAL,
  NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
  clearNativeMediaState,
  computeAggregatedNativeMediaState,
  createNativeMediaBridgeInstanceId,
  reportNativeMediaState,
  resetAllNativeMediaStates,
} from '../src/lib/nativeMediaBridge.ts';
import { useLiveMediaRoom } from '../src/hooks/useLiveMediaRoom.ts';

const ORIGINAL_GLOBALS = {
  windowDesc: Object.getOwnPropertyDescriptor(globalThis, 'window'),
  navigatorDesc: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  mediaStreamDesc: Object.getOwnPropertyDescriptor(globalThis, 'MediaStream'),
  webSocketDesc: Object.getOwnPropertyDescriptor(globalThis, 'WebSocket'),
  fetchDesc: Object.getOwnPropertyDescriptor(globalThis, 'fetch'),
  reactDispatcher:
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H,
};

function restoreDescriptor(key, desc) {
  if (desc) {
    Object.defineProperty(globalThis, key, desc);
  } else {
    delete globalThis[key];
  }
}

function restoreGlobals() {
  resetAllNativeMediaStates();
  restoreDescriptor('window', ORIGINAL_GLOBALS.windowDesc);
  restoreDescriptor('navigator', ORIGINAL_GLOBALS.navigatorDesc);
  restoreDescriptor('MediaStream', ORIGINAL_GLOBALS.mediaStreamDesc);
  restoreDescriptor('WebSocket', ORIGINAL_GLOBALS.webSocketDesc);
  restoreDescriptor('fetch', ORIGINAL_GLOBALS.fetchDesc);
  React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H =
    ORIGINAL_GLOBALS.reactDispatcher;
}

function installMockBridge(extraWindow = {}) {
  const messages = [];
  const listeners = new Map();
  const windowObj = {
    location: {
      origin: 'https://vibelife-life.sibusisozungou.workers.dev',
      protocol: 'https:',
      host: 'vibelife-life.sibusisozungou.workers.dev',
      hostname: 'vibelife-life.sibusisozungou.workers.dev',
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    [NATIVE_MEDIA_BRIDGE_GLOBAL]: {
      postMessage(raw) {
        messages.push(raw);
      },
    },
    addEventListener(event, handler) {
      const list = listeners.get(event) || [];
      list.push(handler);
      listeners.set(event, list);
    },
    removeEventListener(event, handler) {
      const list = listeners.get(event) || [];
      listeners.set(
        event,
        list.filter((fn) => fn !== handler)
      );
    },
    dispatchEvent(event) {
      const list = listeners.get(event) || [];
      for (const fn of [...list]) fn();
    },
    ...extraWindow,
  };
  Object.defineProperty(globalThis, 'window', {
    value: windowObj,
    configurable: true,
    writable: true,
  });
  return { messages, listeners, windowObj };
}

function createFakeTrack(kind) {
  const listeners = new Map();
  const track = {
    kind,
    enabled: true,
    readyState: 'live',
    contentHint: '',
    stopCount: 0,
    stop() {
      this.stopCount += 1;
      this.readyState = 'ended';
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(
        type,
        list.filter((h) => h !== fn)
      );
    },
    emit(type) {
      const list = listeners.get(type) || [];
      for (const fn of [...list]) fn();
    },
  };
  return track;
}

class FakeMediaStream {
  constructor(tracks = []) {
    this._tracks = [...tracks];
  }
  getTracks() {
    return [...this._tracks];
  }
  getVideoTracks() {
    return this._tracks.filter((t) => t.kind === 'video');
  }
  getAudioTracks() {
    return this._tracks.filter((t) => t.kind === 'audio');
  }
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function depsChanged(prev, next) {
  if (!prev || !next || prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

function mountLiveMediaRoom(initialProps, { getUserMedia, getDisplayMedia, onAudioContext } = {}) {
  const bridge = installMockBridge(onAudioContext ? { AudioContext: onAudioContext } : {});
  const sockets = [];

  class FakeWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    constructor(url) {
      this.url = url;
      this.readyState = FakeWebSocket.OPEN;
      this.sent = [];
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      sockets.push(this);
    }
    send(raw) {
      this.sent.push(JSON.parse(raw));
    }
    close() {
      this.readyState = FakeWebSocket.CLOSED;
      if (this.onclose) this.onclose();
    }
  }

  Object.defineProperty(globalThis, 'MediaStream', {
    value: FakeMediaStream,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'WebSocket', {
    value: FakeWebSocket,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'fetch', {
    value: async () => ({ ok: false }),
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      mediaDevices: {
        getUserMedia,
        getDisplayMedia,
      },
    },
    configurable: true,
    writable: true,
  });

  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const hooks = [];
  let hookIndex = 0;
  let props = { ...initialProps };
  let latestResult = null;
  let mounted = true;
  const pendingEffects = [];

  const dispatcher = {
    useState(initial) {
      const idx = hookIndex++;
      if (!(idx in hooks)) {
        hooks[idx] = { value: typeof initial === 'function' ? initial() : initial };
      }
      const setState = (updater) => {
        hooks[idx].value =
          typeof updater === 'function' ? updater(hooks[idx].value) : updater;
      };
      return [hooks[idx].value, setState];
    },
    useRef(initial) {
      const idx = hookIndex++;
      if (!(idx in hooks)) {
        hooks[idx] = { current: initial };
      }
      return hooks[idx];
    },
    useCallback(fn, deps) {
      const idx = hookIndex++;
      const slot = hooks[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        hooks[idx] = { fn, deps };
      }
      return hooks[idx].fn;
    },
    useEffect(effect, deps) {
      const idx = hookIndex++;
      const slot = hooks[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        pendingEffects.push({ idx, effect, deps, prevCleanup: slot?.cleanup });
        hooks[idx] = { effect, deps, cleanup: slot?.cleanup };
      }
    },
    useMemo(factory, deps) {
      const idx = hookIndex++;
      const slot = hooks[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        hooks[idx] = { value: factory(), deps };
      }
      return hooks[idx].value;
    },
  };

  function flushEffects() {
    while (pendingEffects.length > 0) {
      const item = pendingEffects.shift();
      if (typeof item.prevCleanup === 'function') {
        item.prevCleanup();
      }
      const cleanup = item.effect();
      hooks[item.idx].cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
  }

  function render(nextProps) {
    if (!mounted) return latestResult;
    if (nextProps) {
      props = { ...props, ...nextProps };
    }
    hookIndex = 0;
    const prev = internals.H;
    internals.H = dispatcher;
    try {
      latestResult = useLiveMediaRoom(props);
    } finally {
      internals.H = prev;
    }
    flushEffects();
    return latestResult;
  }

  function unmount() {
    if (!mounted) return;
    mounted = false;
    for (const slot of hooks) {
      if (slot && typeof slot.cleanup === 'function') {
        slot.cleanup();
        slot.cleanup = undefined;
      }
    }
  }

  function simulateStrictModeRemount() {
    if (!mounted) return;
    for (const slot of hooks) {
      if (slot && typeof slot.cleanup === 'function') {
        slot.cleanup();
        slot.cleanup = undefined;
      }
    }
    for (const slot of hooks) {
      if (slot && typeof slot.effect === 'function') {
        const cleanup = slot.effect();
        slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
      }
    }
  }

  render();
  return {
    get current() {
      return latestResult;
    },
    messages: bridge.messages,
    sockets,
    rerender: render,
    unmount,
    simulateStrictModeRemount,
  };
}

async function flushMicrotasks(ticks = 6) {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

test('nativeMediaBridge safely no-ops when window or bridge object is absent', (t) => {
  t.after(restoreGlobals);
  delete globalThis.window;
  resetAllNativeMediaStates();
  const id = createNativeMediaBridgeInstanceId('noop');
  assert.equal(reportNativeMediaState(id, { audioActive: true, videoActive: false }), false);
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: true, videoActive: false });
  assert.equal(clearNativeMediaState(id), false);
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: false, videoActive: false });
});

test('nativeMediaBridge emits exact schema, deduplicates, aggregates, and handles active-to-inactive transitions', (t) => {
  t.after(restoreGlobals);
  const { messages } = installMockBridge();
  resetAllNativeMediaStates();
  messages.length = 0;

  const loungeId = createNativeMediaBridgeInstanceId('lounge');
  const homecellId = createNativeMediaBridgeInstanceId('homecell');

  assert.equal(reportNativeMediaState(loungeId, { audioActive: true, videoActive: false }), true);
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: true,
    videoActive: false,
  });

  // Duplicate state is deduplicated
  assert.equal(reportNativeMediaState(loungeId, { audioActive: true, videoActive: false }), false);
  assert.equal(messages.length, 1);

  // Instance B starts video only -> aggregated OR is audio=true, video=true
  assert.equal(reportNativeMediaState(homecellId, { audioActive: false, videoActive: true }), true);
  assert.equal(messages.length, 2);
  assert.deepEqual(JSON.parse(messages[1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: true,
    videoActive: true,
  });

  // Explicit active-to-inactive transition via reportNativeMediaState
  assert.equal(reportNativeMediaState(loungeId, { audioActive: false, videoActive: false }), true);
  assert.equal(messages.length, 3);
  assert.deepEqual(JSON.parse(messages[2]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: true,
  });

  assert.equal(reportNativeMediaState(homecellId, { audioActive: false, videoActive: false }), true);
  assert.equal(messages.length, 4);
  assert.deepEqual(JSON.parse(messages[3]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: false, videoActive: false });
});

test('nativeMediaBridge recovers cleanly after postMessage throws', (t) => {
  t.after(restoreGlobals);
  let shouldThrow = true;
  const messages = [];
  Object.defineProperty(globalThis, 'window', {
    value: {
      [NATIVE_MEDIA_BRIDGE_GLOBAL]: {
        postMessage(raw) {
          if (shouldThrow) throw new Error('bridge unavailable');
          messages.push(raw);
        },
      },
      addEventListener() {},
    },
    configurable: true,
    writable: true,
  });
  resetAllNativeMediaStates();
  const id = createNativeMediaBridgeInstanceId('throw');

  // First post fails without recording lastPostedState
  assert.equal(reportNativeMediaState(id, { audioActive: true, videoActive: true }), false);
  assert.equal(messages.length, 0);

  // Recovery: retrying the exact same state succeeds and emits
  shouldThrow = false;
  assert.equal(reportNativeMediaState(id, { audioActive: true, videoActive: true }), true);
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: true,
    videoActive: true,
  });

  assert.equal(clearNativeMediaState(id), true);
  assert.equal(messages.length, 2);
  assert.deepEqual(JSON.parse(messages[1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });
});

test('nativeMediaBridge clears active state on pagehide and beforeunload events', (t) => {
  t.after(restoreGlobals);
  const { messages, windowObj } = installMockBridge();
  resetAllNativeMediaStates();
  messages.length = 0;

  const id = createNativeMediaBridgeInstanceId('unload');
  assert.equal(reportNativeMediaState(id, { audioActive: true, videoActive: true }), true);
  assert.equal(messages.length, 1);

  windowObj.dispatchEvent('pagehide');
  assert.equal(messages.length, 2);
  assert.deepEqual(JSON.parse(messages[1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: false, videoActive: false });

  // Re-activate and verify beforeunload resets as well
  assert.equal(reportNativeMediaState(id, { audioActive: false, videoActive: true }), true);
  assert.equal(messages.length, 3);
  windowObj.dispatchEvent('beforeunload');
  assert.equal(messages.length, 4);
  assert.deepEqual(JSON.parse(messages[3]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: false, videoActive: false });
});

test('nativeMediaBridge safely handles invalid inputs and non-boolean fields', (t) => {
  t.after(restoreGlobals);
  const { messages } = installMockBridge();
  resetAllNativeMediaStates();
  messages.length = 0;

  assert.equal(reportNativeMediaState('', { audioActive: true, videoActive: true }), false);
  assert.equal(reportNativeMediaState(null, { audioActive: true, videoActive: true }), false);
  assert.equal(clearNativeMediaState(''), false);
  assert.equal(clearNativeMediaState(undefined), false);
  assert.equal(reportNativeMediaState('bad_state', null), false);
  assert.equal(reportNativeMediaState('bad_state', undefined), false);
  assert.equal(
    reportNativeMediaState('truthy_non_bool', { audioActive: 'true', videoActive: 1 }),
    false
  );
  assert.equal(messages.length, 0);
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: false, videoActive: false });
});

test('nativeMediaBridge keeps passive viewer state inactive (audio=false, video=false)', (t) => {
  t.after(restoreGlobals);
  const { messages } = installMockBridge();
  resetAllNativeMediaStates();
  messages.length = 0;

  const viewerId = createNativeMediaBridgeInstanceId('viewer');
  assert.equal(reportNativeMediaState(viewerId, { audioActive: false, videoActive: false }), false);
  assert.equal(messages.length, 0);
  assert.deepEqual(computeAggregatedNativeMediaState(), { audioActive: false, videoActive: false });
});

test('useLiveMediaRoom stops late-resolving getUserMedia tracks after stopLocalMedia', async (t) => {
  t.after(restoreGlobals);
  const deferred = createDeferred();
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:race-stop',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    { getUserMedia: async () => deferred.promise }
  );
  harness.messages.length = 0;

  const startPromise = harness.current.startLocalMedia(true, true);
  harness.current.stopLocalMedia();

  const camTrack = createFakeTrack('video');
  const micTrack = createFakeTrack('audio');
  deferred.resolve(new FakeMediaStream([camTrack, micTrack]));
  const started = await startPromise;
  await flushMicrotasks();

  assert.equal(started, false);
  assert.equal(camTrack.stopCount, 1);
  assert.equal(micTrack.stopCount, 1);
  const parsed = harness.messages.map((m) => JSON.parse(m));
  assert.ok(parsed.every((p) => !p.audioActive && !p.videoActive));
  harness.unmount();
});

test('useLiveMediaRoom stops late-resolving getUserMedia tracks after host:kicked and guest:expired', async (t) => {
  t.after(restoreGlobals);
  for (const eventType of ['host:kicked', 'guest:expired']) {
    const deferred = createDeferred();
    const harness = mountLiveMediaRoom(
      {
        roomKey: `video:race-${eventType}`,
        userId: 'u1',
        displayName: 'Tester',
        role: 'participant',
        canPublishMedia: true,
      },
      { getUserMedia: async () => deferred.promise }
    );
    harness.messages.length = 0;

    const startPromise = harness.current.startLocalMedia(true, true);
    const ws = harness.sockets[harness.sockets.length - 1];
    await ws.onmessage({ data: JSON.stringify({ type: eventType }) });

    const camTrack = createFakeTrack('video');
    const micTrack = createFakeTrack('audio');
    deferred.resolve(new FakeMediaStream([camTrack, micTrack]));
    const started = await startPromise;
    await flushMicrotasks();

    assert.equal(started, false, `${eventType} must reject late getUserMedia`);
    assert.equal(camTrack.stopCount, 1, `${eventType} must stop late cam track`);
    assert.equal(micTrack.stopCount, 1, `${eventType} must stop late mic track`);
    const parsed = harness.messages.map((m) => JSON.parse(m));
    assert.ok(parsed.every((p) => !p.audioActive && !p.videoActive));
    harness.unmount();
  }
});

test('useLiveMediaRoom stops late-resolving getDisplayMedia tracks after cancellation and cleans up missing-video early return', async (t) => {
  t.after(restoreGlobals);
  const deferred = createDeferred();
  let getUserMediaCalls = 0;
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:screen-race',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => {
        getUserMediaCalls += 1;
        return new FakeMediaStream([createFakeTrack('video')]);
      },
      getDisplayMedia: async () => deferred.promise,
    }
  );
  harness.messages.length = 0;

  const sharePromise = harness.current.toggleScreenShare();
  await harness.current.stopPresentationShare();

  const screenVid = createFakeTrack('video');
  const screenAud = createFakeTrack('audio');
  deferred.resolve(new FakeMediaStream([screenVid, screenAud]));
  await sharePromise;
  await flushMicrotasks();

  assert.equal(screenVid.stopCount, 1);
  assert.equal(screenAud.stopCount, 1);
  assert.equal(getUserMediaCalls, 0);
  const parsed = harness.messages.map((m) => JSON.parse(m));
  assert.ok(parsed.every((p) => !p.audioActive && !p.videoActive));
  harness.unmount();

  // Early-return cleanup when getDisplayMedia yields audio without video track
  const orphanAud = createFakeTrack('audio');
  const harness2 = mountLiveMediaRoom(
    {
      roomKey: 'video:screen-no-video',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getDisplayMedia: async () => new FakeMediaStream([orphanAud]),
    }
  );
  await harness2.current.toggleScreenShare();
  assert.equal(orphanAud.stopCount, 1);
  harness2.unmount();
});

test('useLiveMediaRoom stops late-resolving getUserMedia and getDisplayMedia tracks on unmount', async (t) => {
  t.after(restoreGlobals);
  const userMediaDeferred = createDeferred();
  const displayMediaDeferred = createDeferred();
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:unmount-race',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => userMediaDeferred.promise,
      getDisplayMedia: async () => displayMediaDeferred.promise,
    }
  );
  harness.messages.length = 0;

  const camStart = harness.current.startLocalMedia(true, true);
  const screenStart = harness.current.toggleScreenShare();
  harness.unmount();

  const camTrack = createFakeTrack('video');
  const micTrack = createFakeTrack('audio');
  const screenVid = createFakeTrack('video');
  const screenAud = createFakeTrack('audio');
  userMediaDeferred.resolve(new FakeMediaStream([camTrack, micTrack]));
  displayMediaDeferred.resolve(new FakeMediaStream([screenVid, screenAud]));

  const started = await camStart;
  await screenStart;
  await flushMicrotasks();

  assert.equal(started, false);
  assert.equal(camTrack.stopCount, 1);
  assert.equal(micTrack.stopCount, 1);
  assert.equal(screenVid.stopCount, 1);
  assert.equal(screenAud.stopCount, 1);
  const parsed = harness.messages.map((m) => JSON.parse(m));
  assert.ok(parsed.every((p) => !p.audioActive && !p.videoActive));
});

test('useLiveMediaRoom revokes individual active track refs when canPublishMedia flips false before localStream is built', async (t) => {
  t.after(restoreGlobals);
  const resumeDeferred = createDeferred();
  const screenVid = createFakeTrack('video');
  const screenAud = createFakeTrack('audio');

  class PendingAudioContext {
    constructor() {
      this.state = 'suspended';
      this.destination = {};
      this.currentTime = 0;
    }
    createMediaStreamDestination() {
      return { stream: new FakeMediaStream([]) };
    }
    createGain() {
      return { gain: { value: 1, setTargetAtTime() {} }, connect() {} };
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    resume() {
      return resumeDeferred.promise;
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:revoke-individual',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getDisplayMedia: async () => new FakeMediaStream([screenVid, screenAud]),
      onAudioContext: PendingAudioContext,
    }
  );
  harness.messages.length = 0;

  // Starts screen share with audio -> screenVideoTrackRef and screenAudioTrackRef are populated
  // while rebuildOutgoingStream is paused on AudioContext.resume(), so localStreamRef.current is still null.
  const sharePromise = harness.current.toggleScreenShare();
  await flushMicrotasks();

  assert.equal(harness.current.localStream, null);
  assert.equal(screenVid.stopCount, 0);
  assert.equal(screenAud.stopCount, 0);

  // Revoke publishing permission -> must clean up individual track refs even with localStream === null
  harness.rerender({ canPublishMedia: false });
  assert.equal(screenVid.stopCount, 1);
  assert.equal(screenAud.stopCount, 1);

  const lastMessage = JSON.parse(harness.messages[harness.messages.length - 1]);
  assert.deepEqual(lastMessage, {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });

  resumeDeferred.resolve();
  await sharePromise;
  harness.unmount();
});

test('useLiveMediaRoom screen-share termination does not restart the camera', async (t) => {
  t.after(restoreGlobals);
  let getUserMediaCalls = 0;
  const screenVid = createFakeTrack('video');
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:screen-end',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => {
        getUserMediaCalls += 1;
        return new FakeMediaStream([createFakeTrack('video')]);
      },
      getDisplayMedia: async () => new FakeMediaStream([screenVid]),
    }
  );
  harness.messages.length = 0;

  await harness.current.toggleScreenShare();
  assert.deepEqual(JSON.parse(harness.messages[harness.messages.length - 1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: true,
  });

  // Trigger OS-initiated screen share ended event
  screenVid.emit('ended');
  await flushMicrotasks();

  assert.equal(getUserMediaCalls, 0);
  assert.equal(screenVid.stopCount, 1);
  assert.deepEqual(JSON.parse(harness.messages[harness.messages.length - 1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });
  harness.rerender();
  assert.equal(harness.current.camOn, false);
  assert.equal(harness.current.isScreenSharing, false);
  harness.unmount();
});

test('MainActivity.kt enforces WebMessageListener security, try/catch fallback, and cellular/ringtone audio safety', () => {
  const kt = fs.readFileSync('mobile/android/app/src/main/java/com/vibe/social/MainActivity.kt', 'utf8');
  assert.match(kt, /WebViewFeature\.isFeatureSupported\(WebViewFeature\.WEB_MESSAGE_LISTENER\)/);
  assert.match(kt, /try\s*\{\s*WebViewCompat\.addWebMessageListener/);
  assert.match(kt, /catch \(_: Exception\)\s*\{\s*isMediaBridgeActive = false/);
  assert.match(kt, /WebViewCompat\.removeWebMessageListener/);
  assert.match(kt, /if \(!isMainFrame\) return@runOnUiThread/);
  assert.match(kt, /if \(!isAllowedInternalUri\(sourceOrigin\)\) return@runOnUiThread/);
  assert.match(kt, /mediaBridgeMaxBytes = 256/);
  assert.match(kt, /expectedBridgeKeys = setOf\("type", "audioActive", "videoActive"\)/);
  assert.match(kt, /audioValue !is Boolean \|\| videoValue !is Boolean/);
  assert.match(kt, /ownsCommunicationAudioMode/);
  assert.match(kt, /AudioManager\.MODE_IN_CALL/);
  assert.match(kt, /AudioManager\.MODE_RINGTONE/);
  assert.match(kt, /AudioManager\.MODE_IN_COMMUNICATION/);
  assert.match(kt, /AudioManager\.MODE_CALL_SCREENING/);
  assert.match(kt, /if \(!::webView\.isInitialized \|\| view === webView\)\s*\{\s*resetNativeMediaState\(\)/);
  assert.match(kt, /setAcceptThirdPartyCookies\(this, true\)/);
  assert.doesNotMatch(kt, /com\.google\.android\.gms|play-services/);
});

test('useLiveMediaRoom.ts wires generation cancellation, track cleanup, and no camera restart in stopPresentationShare', () => {
  const src = fs.readFileSync('src/hooks/useLiveMediaRoom.ts', 'utf8');
  assert.match(src, /mediaSessionGenRef/);
  assert.match(src, /userMediaReqIdRef/);
  assert.match(src, /screenShareReqIdRef/);
  assert.match(src, /rebuildReqIdRef/);
  assert.match(src, /invalidateMediaSession/);
  assert.match(src, /stopAndDetachRawCam/);
  assert.match(src, /stopAndDetachRawMic/);
  assert.match(src, /stopAndDetachScreenTracks/);
  const stopPresentationBlock = src.slice(
    src.indexOf('const stopPresentationShare = useCallback'),
    src.indexOf('const toggleScreenShare = useCallback')
  );
  assert.doesNotMatch(stopPresentationBlock, /startLocalMedia\(/);
});

test('useLiveMediaRoom cancels rebuildOutgoingStream while ensureAudioMixer() is pending without assigning stale localStream', async (t) => {
  t.after(restoreGlobals);
  const resumeDeferred = createDeferred();
  let closeCalls = 0;
  let createSourceCalls = 0;
  const mixerAudioTrack = createFakeTrack('audio');

  class PendingAudioContext {
    constructor() {
      this.state = 'suspended';
      this.destination = {};
      this.currentTime = 0;
    }
    createMediaStreamDestination() {
      return { stream: new FakeMediaStream([mixerAudioTrack]) };
    }
    createGain() {
      return { gain: { value: 1, setTargetAtTime() {} }, connect() {} };
    }
    createMediaStreamSource() {
      createSourceCalls += 1;
      return { connect() {}, disconnect() {} };
    }
    resume() {
      return resumeDeferred.promise;
    }
    close() {
      closeCalls += 1;
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const screenVid = createFakeTrack('video');
  const screenAud = createFakeTrack('audio');
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:rebuild-cancel',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getDisplayMedia: async () => new FakeMediaStream([screenVid, screenAud]),
      onAudioContext: PendingAudioContext,
    }
  );
  harness.messages.length = 0;

  const sharePromise = harness.current.toggleScreenShare();
  await flushMicrotasks();

  // Session ends while AudioContext.resume() is pending
  harness.current.stopLocalMedia();
  assert.equal(screenVid.stopCount, 1);
  assert.equal(screenAud.stopCount, 1);

  resumeDeferred.resolve();
  await sharePromise;
  await flushMicrotasks();

  harness.rerender();
  assert.equal(harness.current.localStream, null);
  assert.equal(createSourceCalls, 0);
  const ws = harness.sockets[harness.sockets.length - 1];
  assert.ok(ws.sent.every((m) => !(m.type === 'peer:update' && m.isScreenSharing === true)));
  assert.deepEqual(JSON.parse(harness.messages[harness.messages.length - 1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });

  // Now verify unmount closes the mixer context cleanly if still open
  harness.unmount();
  assert.equal(closeCalls, 1);
});

test('useLiveMediaRoom stopPresentationShare keeps muted camera camOn=false in state, signalling, and native bridge', async (t) => {
  t.after(restoreGlobals);
  const camTrack = createFakeTrack('video');
  const screenVid = createFakeTrack('video');
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:muted-cam-share',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => new FakeMediaStream([camTrack]),
      getDisplayMedia: async () => new FakeMediaStream([screenVid]),
    }
  );
  harness.messages.length = 0;

  await harness.current.startLocalMedia(true, false);
  harness.rerender();
  assert.equal(harness.current.camOn, true);

  // Mute camera (track stays live, enabled=false)
  harness.current.toggleCam();
  harness.rerender();
  assert.equal(camTrack.enabled, false);
  assert.equal(harness.current.camOn, false);

  // Start then stop screen share
  await harness.current.toggleScreenShare();
  harness.rerender();
  assert.equal(harness.current.isScreenSharing, true);

  await harness.current.stopPresentationShare();
  harness.rerender();

  assert.equal(harness.current.isScreenSharing, false);
  assert.equal(harness.current.camOn, false);
  const ws = harness.sockets[harness.sockets.length - 1];
  const lastPeerUpdate = [...ws.sent].reverse().find((m) => m.type === 'peer:update');
  assert.equal(lastPeerUpdate.camOn, false);
  assert.equal(lastPeerUpdate.isScreenSharing, false);
  assert.deepEqual(JSON.parse(harness.messages[harness.messages.length - 1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });
  harness.unmount();
});

test('useLiveMediaRoom synchronizes camOnRef and micOnRef for same-tick toggles and host:muted', async (t) => {
  t.after(restoreGlobals);
  const camTrack = createFakeTrack('video');
  const micTrack = createFakeTrack('audio');
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:same-tick-toggles',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => new FakeMediaStream([camTrack, micTrack]),
    }
  );

  await harness.current.startLocalMedia(true, true);
  harness.rerender();
  const ws = harness.sockets[harness.sockets.length - 1];
  ws.sent.length = 0;

  // Toggle cam and mic in the exact same tick without rerendering in between
  harness.current.toggleCam();
  harness.current.toggleMic();

  const updates = ws.sent.filter((m) => m.type === 'peer:update');
  assert.equal(updates.length, 2);
  assert.equal(updates[0].camOn, false);
  assert.equal(updates[0].micOn, true);
  assert.equal(updates[1].camOn, false);
  assert.equal(updates[1].micOn, false);

  // Re-enable mic, then trigger host:muted and verify micOnRef resets synchronously
  harness.current.toggleMic();
  assert.equal(micTrack.enabled, true);
  ws.sent.length = 0;
  await ws.onmessage({ data: JSON.stringify({ type: 'host:muted', byName: 'Host' }) });
  assert.equal(micTrack.enabled, false);
  harness.rerender();
  harness.current.toggleCam();
  const afterMuteCamUpdate = [...ws.sent].reverse().find((m) => m.type === 'peer:update');
  assert.equal(afterMuteCamUpdate.micOn, false);
  assert.equal(afterMuteCamUpdate.camOn, true);
  harness.unmount();
});

test('useLiveMediaRoom revokes raw camera and raw microphone refs when canPublishMedia flips false while localStream is null', async (t) => {
  t.after(restoreGlobals);
  const resumeDeferred = createDeferred();
  const camTrack = createFakeTrack('video');
  const micTrack = createFakeTrack('audio');
  const screenVid = createFakeTrack('video');
  const screenAud = createFakeTrack('audio');

  class PendingAudioContext {
    constructor() {
      this.state = 'suspended';
      this.destination = {};
      this.currentTime = 0;
    }
    createMediaStreamDestination() {
      return { stream: new FakeMediaStream([]) };
    }
    createGain() {
      return { gain: { value: 1, setTargetAtTime() {} }, connect() {} };
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    resume() {
      return resumeDeferred.promise;
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:revoke-raw-cam-mic',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => new FakeMediaStream([camTrack, micTrack]),
      getDisplayMedia: async () => new FakeMediaStream([screenVid, screenAud]),
      onAudioContext: PendingAudioContext,
    }
  );
  harness.messages.length = 0;

  // First pause a screen-share rebuild before localStream is assigned; then populate raw cam/mic while localStream is still null
  const sharePromise = harness.current.toggleScreenShare();
  await flushMicrotasks();
  const camPromise = harness.current.startLocalMedia(true, true);
  await flushMicrotasks();

  assert.equal(harness.current.localStream, null);
  assert.equal(camTrack.stopCount, 0);
  assert.equal(micTrack.stopCount, 0);

  harness.rerender({ canPublishMedia: false });
  assert.equal(camTrack.stopCount, 1);
  assert.equal(micTrack.stopCount, 1);
  assert.equal(screenVid.stopCount, 1);
  assert.equal(screenAud.stopCount, 1);
  assert.deepEqual(JSON.parse(harness.messages[harness.messages.length - 1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: false,
  });

  resumeDeferred.resolve();
  await Promise.all([sharePromise, camPromise]);
  harness.unmount();
});

test('useLiveMediaRoom blocks getUserMedia and getDisplayMedia prompts when canPublishMedia is false', async (t) => {
  t.after(restoreGlobals);
  let getUserMediaCalls = 0;
  let getDisplayMediaCalls = 0;
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:no-publish-prompt',
      userId: 'u1',
      displayName: 'Viewer',
      role: 'spectator',
      canPublishMedia: false,
    },
    {
      getUserMedia: async () => {
        getUserMediaCalls += 1;
        return new FakeMediaStream([createFakeTrack('video')]);
      },
      getDisplayMedia: async () => {
        getDisplayMediaCalls += 1;
        return new FakeMediaStream([createFakeTrack('video')]);
      },
    }
  );
  harness.messages.length = 0;

  const started = await harness.current.startLocalMedia(true, true);
  await harness.current.toggleScreenShare();
  const canvasStarted = await harness.current.startCanvasPresentationStream({
    captureStream: () => new FakeMediaStream([createFakeTrack('video')]),
  });

  assert.equal(started, false);
  assert.equal(canvasStarted, false);
  assert.equal(getUserMediaCalls, 0);
  assert.equal(getDisplayMediaCalls, 0);
  assert.equal(harness.messages.length, 0);
  harness.unmount();
});

test('useLiveMediaRoom drops stale overlapping getUserMedia and getDisplayMedia requests', async (t) => {
  t.after(restoreGlobals);
  const camReq1 = createDeferred();
  const camReq2 = createDeferred();
  let camCalls = 0;
  const screenReq1 = createDeferred();
  const screenReq2 = createDeferred();
  let screenCalls = 0;

  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:overlap',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => (++camCalls === 1 ? camReq1.promise : camReq2.promise),
      getDisplayMedia: async () => (++screenCalls === 1 ? screenReq1.promise : screenReq2.promise),
    }
  );

  const p1 = harness.current.startLocalMedia(true, true);
  const p2 = harness.current.startLocalMedia(true, true);

  const staleCam = createFakeTrack('video');
  const staleMic = createFakeTrack('audio');
  const freshCam = createFakeTrack('video');
  const freshMic = createFakeTrack('audio');

  camReq2.resolve(new FakeMediaStream([freshCam, freshMic]));
  camReq1.resolve(new FakeMediaStream([staleCam, staleMic]));
  assert.equal(await p2, true);
  assert.equal(await p1, false);
  assert.equal(staleCam.stopCount, 1);
  assert.equal(staleMic.stopCount, 1);
  assert.equal(freshCam.stopCount, 0);
  assert.equal(freshMic.stopCount, 0);

  const s1 = harness.current.toggleScreenShare();
  const s2 = harness.current.toggleScreenShare();
  const staleScreen = createFakeTrack('video');
  const freshScreen = createFakeTrack('video');
  screenReq2.resolve(new FakeMediaStream([freshScreen]));
  screenReq1.resolve(new FakeMediaStream([staleScreen]));
  await Promise.all([s1, s2]);
  assert.equal(staleScreen.stopCount, 1);
  assert.equal(freshScreen.stopCount, 0);
  harness.unmount();
});

test('useLiveMediaRoom startCanvasPresentationStream cancels pending getDisplayMedia and guards stale completion', async (t) => {
  t.after(restoreGlobals);
  const pendingDisplay = createDeferred();
  const canvasVid = createFakeTrack('video');
  const extraAud = createFakeTrack('audio');

  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:canvas-cancel',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getDisplayMedia: async () => pendingDisplay.promise,
    }
  );

  const displayPromise = harness.current.toggleScreenShare();
  const startedCanvas = await harness.current.startCanvasPresentationStream({
    captureStream: () => new FakeMediaStream([canvasVid, extraAud]),
  });
  assert.equal(startedCanvas, true);
  assert.equal(canvasVid.stopCount, 0);
  assert.equal(extraAud.stopCount, 1);

  const lateDisplayVid = createFakeTrack('video');
  pendingDisplay.resolve(new FakeMediaStream([lateDisplayVid]));
  await displayPromise;
  assert.equal(lateDisplayVid.stopCount, 1);
  assert.equal(canvasVid.stopCount, 0);
  harness.unmount();
});

test('useLiveMediaRoom preserves acquisition after simulated React StrictMode double-mount', async (t) => {
  t.after(restoreGlobals);
  const camTrack = createFakeTrack('video');
  const harness = mountLiveMediaRoom(
    {
      roomKey: 'video:strict-mode',
      userId: 'u1',
      displayName: 'Tester',
      role: 'participant',
      canPublishMedia: true,
    },
    {
      getUserMedia: async () => new FakeMediaStream([camTrack]),
    }
  );
  harness.messages.length = 0;

  // Simulate React StrictMode mount -> cleanup -> remount effect cycle
  harness.simulateStrictModeRemount();
  const started = await harness.current.startLocalMedia(true, false);
  await flushMicrotasks();

  assert.equal(started, true);
  assert.equal(camTrack.stopCount, 0);
  assert.deepEqual(JSON.parse(harness.messages[harness.messages.length - 1]), {
    type: NATIVE_MEDIA_BRIDGE_MESSAGE_TYPE,
    audioActive: false,
    videoActive: true,
  });
  harness.unmount();
  assert.equal(camTrack.readyState, 'ended');
  assert.ok(camTrack.stopCount >= 1);
});

