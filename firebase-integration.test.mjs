import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ADMIN_EMAIL,
  app,
  auth,
  db,
  firebaseAuthDomain,
  firebaseConfigSource,
  firebaseDatabaseId,
  firebaseProjectId,
  googleProvider,
  hasValidFirebaseConfig,
  isFirestoreOfflineOrUnavailableError,
  isVerifiedFirebaseUser,
  refreshCurrentUser,
  registerWithEmailPassword,
  resendVerificationEmail,
  resetPasswordWithEmail,
  resolveFirebaseSettings,
  signInWithEmailPassword,
  signOutFirebase,
} from '../src/lib/firebase.ts';
import {
  makeBibleVerseNoteId,
} from '../src/lib/vibeStore.ts';
import {
  makeFriendshipId,
  makeSafeId,
  VIBE_LIMITS,
} from '../src/types/vibe.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('Firebase modular config resolves VITE_FIREBASE_* overrides for Vibelife-46522 cleanly', () => {
  const overridden = resolveFirebaseSettings({
    VITE_FIREBASE_API_KEY: 'AIzaTestVibelifeKey123456',
    VITE_FIREBASE_AUTH_DOMAIN: 'vibelife-46522.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: 'vibelife-46522',
    VITE_FIREBASE_STORAGE_BUCKET: 'vibelife-46522.firebasestorage.app',
    VITE_FIREBASE_MESSAGING_SENDER_ID: '70216747913',
    VITE_FIREBASE_APP_ID: '1:70216747913:web:testappid123456',
    VITE_FIREBASE_DATABASE_ID: '(default)',
  });

  assert.equal(overridden.source, 'env');
  assert.equal(overridden.projectId, 'vibelife-46522');
  assert.equal(overridden.authDomain, 'vibelife-46522.firebaseapp.com');
  assert.equal(overridden.firestoreDatabaseId, '(default)');
  assert.equal(overridden.options.apiKey, 'AIzaTestVibelifeKey123456');
  assert.equal(overridden.options.projectId, 'vibelife-46522');
  assert.equal(overridden.options.storageBucket, 'vibelife-46522.firebasestorage.app');
  assert.equal(overridden.options.messagingSenderId, '70216747913');
  assert.equal(overridden.options.appId, '1:70216747913:web:testappid123456');

  const missingKeyFallback = resolveFirebaseSettings({
    VITE_FIREBASE_API_KEY: '',
    VITE_FIREBASE_AUTH_DOMAIN: 'vibelife-46522.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: 'vibelife-46522',
    VITE_FIREBASE_STORAGE_BUCKET: 'vibelife-46522.firebasestorage.app',
    VITE_FIREBASE_MESSAGING_SENDER_ID: '70216747913',
    VITE_FIREBASE_APP_ID: '',
    VITE_FIREBASE_DATABASE_ID: '(default)',
  });
  assert.equal(missingKeyFallback.source, 'applet-config');

  const customDb = resolveFirebaseSettings({
    VITE_FIREBASE_API_KEY: 'AIzaTestVibelifeKey123456',
    VITE_FIREBASE_PROJECT_ID: 'Vibelife-46522',
    VITE_FIREBASE_AUTH_DOMAIN: 'vibelife-46522.firebaseapp.com',
    VITE_FIREBASE_DATABASE_ID: 'vibelife-db',
  });
  assert.equal(customDb.firestoreDatabaseId, 'vibelife-db');
});

test('Firebase modular SDK resolves active .env configuration to vibelife-46522 cleanly', () => {
  assert.ok(auth, 'Firebase Auth instance should be initialized');
  assert.ok(db, 'Cloud Firestore instance should be initialized');
  assert.ok(googleProvider, 'GoogleAuthProvider should be initialized');
  assert.equal(hasValidFirebaseConfig, true);
  assert.equal(firebaseConfigSource, 'env');
  assert.equal(firebaseProjectId, 'vibelife-46522');
  assert.equal(firebaseAuthDomain, 'vibelife-46522.firebaseapp.com');
  assert.equal(firebaseDatabaseId, '(default)');
  assert.equal(app.options.projectId, 'vibelife-46522');
  assert.equal(app.options.authDomain, 'vibelife-46522.firebaseapp.com');
  assert.equal(app.options.storageBucket, 'vibelife-46522.firebasestorage.app');
  assert.equal(app.options.messagingSenderId, '70216747913');
  assert.ok(app.options.apiKey && app.options.apiKey.length > 10);
  assert.ok(app.options.appId && app.options.appId.includes(':70216747913:web:'));
  assert.equal(ADMIN_EMAIL, 'sibusisozungou@gmail.com');

  assert.equal(typeof registerWithEmailPassword, 'function');
  assert.equal(typeof signInWithEmailPassword, 'function');
  assert.equal(typeof resetPasswordWithEmail, 'function');
  assert.equal(typeof resendVerificationEmail, 'function');
  assert.equal(typeof refreshCurrentUser, 'function');
  assert.equal(typeof signOutFirebase, 'function');
});

test('isVerifiedFirebaseUser enforces emailVerified before allowing Firestore writes', () => {
  assert.equal(isVerifiedFirebaseUser(null), false);
  assert.equal(isVerifiedFirebaseUser(undefined), false);
  assert.equal(
    isVerifiedFirebaseUser({ uid: 'u1', emailVerified: false }),
    false
  );
  assert.equal(
    isVerifiedFirebaseUser({ uid: 'u2', emailVerified: true }),
    true
  );
});

test('resendVerificationEmail and refreshCurrentUser return safely when no user is signed in', async () => {
  const sent = await resendVerificationEmail(null);
  const refreshed = await refreshCurrentUser();
  assert.equal(sent, false);
  assert.equal(refreshed, null);
  await signOutFirebase();
});

test('Firestore offline detector identifies offline and transient network errors accurately', () => {
  assert.equal(isFirestoreOfflineOrUnavailableError({ code: 'unavailable', message: '' }), true);
  assert.equal(
    isFirestoreOfflineOrUnavailableError(new Error('Failed to get document because the client is offline.')),
    true
  );
  assert.equal(
    isFirestoreOfflineOrUnavailableError(new Error('permission-denied: Missing or insufficient permissions')),
    false
  );
});

test('ID generators comply with Firestore rules isValidId regex and VIBE_LIMITS', () => {
  const idRegex = /^[a-zA-Z0-9_-]{1,128}$/;

  const postId = makeSafeId('post');
  const commentId = makeSafeId('cmt');
  const studyId = makeSafeId('bstudy');
  const triviaId = makeSafeId('btrivia');
  const scoreId = makeSafeId('bscore');
  const friendshipId = makeFriendshipId('userB_999', 'userA_123');
  const noteId = makeBibleVerseNoteId('1 Corinthians', 13, 4);

  for (const id of [postId, commentId, studyId, triviaId, scoreId, friendshipId, noteId]) {
    assert.match(id, idRegex, `ID "${id}" must match Firestore isValidId`);
  }
  assert.equal(friendshipId, 'userA_123__userB_999');
  assert.equal(noteId, 'v_1_corinthians_13_4');
  assert.ok(VIBE_LIMITS.POST_TEXT_MAX <= 2000);
  assert.ok(VIBE_LIMITS.COMMENT_TEXT_MAX <= 500);
});

test('Firestore security rules forbid unrestricted public read/write and enforce ownership + verification', () => {
  const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');

  // Default deny catch-all
  assert.match(rulesText, /match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/);

  // Never allow public unrestricted read/write rules
  assert.doesNotMatch(rulesText, /allow\s+(read|write|create|update|delete|list|get)\s*:\s*if\s+true\s*;/);

  // Verification helper must require authenticated + verified email
  assert.match(rulesText, /function isVerifiedUser\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;\s*\}/);

  // Required collections for users, posts, comments, likes, and Bible Platform
  const requiredMatches = [
    'match /users/{userId}',
    'match /bible_notes/{noteId}',
    'match /bible_progress/{progressId}',
    'match /public_profiles/{userId}',
    'match /posts/{postId}',
    'match /likes/{userId}',
    'match /comments/{commentId}',
    'match /bible_studies/{studyId}',
    'match /discussions/{commentId}',
    'match /bible_trivia_questions/{questionId}',
    'match /bible_trivia_scores/{scoreId}',
  ];
  for (const pattern of requiredMatches) {
    assert.ok(rulesText.includes(pattern), `Missing expected match block: ${pattern}`);
  }
});

test('firebase-blueprint.json documents every integrated user, social, and Bible Platform collection', () => {
  const blueprint = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8')
  );
  const paths = Object.keys(blueprint.firestore || {});
  const expectedPaths = [
    '/users/{userId}',
    '/users/{userId}/bible_notes/{noteId}',
    '/users/{userId}/bible_progress/{progressId}',
    '/public_profiles/{userId}',
    '/posts/{postId}',
    '/posts/{postId}/likes/{userId}',
    '/posts/{postId}/comments/{commentId}',
    '/bible_studies/{studyId}',
    '/bible_studies/{studyId}/discussions/{commentId}',
    '/bible_trivia_questions/{questionId}',
    '/bible_trivia_scores/{scoreId}',
  ];
  for (const p of expectedPaths) {
    assert.ok(paths.includes(p), `Missing schema blueprint for ${p}`);
  }
});

test('UI components guard Cloud Firestore mutations and subscriptions behind isVerifiedFirebaseUser', () => {
  const guardedFiles = [
    'src/App.tsx',
    'src/components/FeedView.tsx',
    'src/components/SearchView.tsx',
    'src/components/ProfileView.tsx',
    'src/components/BiblePlatformView.tsx',
    'src/components/PagesView.tsx',
    'src/components/ReactionBar.tsx',
    'src/components/LiveLoungeView.tsx',
  ];
  for (const relPath of guardedFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    assert.ok(
      content.includes('isVerifiedFirebaseUser'),
      `${relPath} should guard Firestore access with isVerifiedFirebaseUser`
    );
  }

  // Ensure local_* and starter_* targets never attach Firestore listeners in ReactionBar or FeedView
  const reactionBarText = fs.readFileSync(path.join(ROOT_DIR, 'src/components/ReactionBar.tsx'), 'utf8');
  assert.match(reactionBarText, /function isLocalReactionTarget/);
  assert.match(reactionBarText, /targetId\.startsWith\('local_'\)/);
  assert.match(reactionBarText, /if \(!userId\)\s*\{[\s\S]*?return;\s*\}/);

  const feedViewText = fs.readFileSync(path.join(ROOT_DIR, 'src/components/FeedView.tsx'), 'utf8');
  assert.match(feedViewText, /!isVerifiedFirebaseUser\(user\)/);
  assert.match(feedViewText, /expandedPostId\.startsWith\('local_'\)/);

  // Ensure hardcoded project ID link was removed from App.tsx
  const appText = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
  assert.equal(
    appText.includes('console.firebase.google.com/project/gen-lang-client-0569554016'),
    false,
    'App.tsx must use dynamic firebaseProjectId for console links'
  );

  // Registration links must open modal in register mode
  assert.match(appText, /setAuthMode\(wantsRegister \? 'register' : 'login'\)/);
  // Likes use diff-fetching and optimistic rollback
  assert.match(appText, /fetchedLikeIdsRef/);
  assert.match(appText, /setDbLikes\(\(prev\) => \(\{ \.\.\.prev, \[post\.id\]: currentlyLiked \}\)\)/);
  // Public posts support incremental pagination limit
  assert.match(appText, /subscribePublicPosts\(setDbPosts,\s*postsLimit\)/);

  // FriendsHubView guards Cloud friendship mutations with isVerifiedFirebaseUser
  const friendsHubText = fs.readFileSync(path.join(ROOT_DIR, 'src/components/FriendsHubView.tsx'), 'utf8');
  assert.match(friendsHubText, /isVerifiedFirebaseUser/);

  // vibeStore exposes post editing, comment deletion, subcollection cleanup, and Auth profile sync
  const storeText = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/vibeStore.ts'), 'utf8');
  assert.match(storeText, /export async function updatePost/);
  assert.match(storeText, /export async function deletePostComment/);
  assert.match(storeText, /await updateProfile\(targetAuthUser, \{ displayName \}\)/);
  assert.match(storeText, /collection\(db, 'posts', postId, 'comments'\)/);
  assert.match(storeText, /collection\(db, 'posts', postId, 'likes'\)/);
  assert.match(storeText, /collection\(db, 'posts', postId, 'reactions'\)/);

  // firestore.rules allows commentsCount - 1 and post author subcollection delete cleanup
  const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
  assert.match(rulesText, /incoming\(\)\.commentsCount == existing\(\)\.commentsCount - 1/);
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/posts\/\$\(postId\)\)\.data\.authorId == request\.auth\.uid/);
});

test('Live local server preserves routes, Bible API, and auth endpoint validation', async (t) => {
  let healthOk = false;
  try {
    const res = await fetch('http://127.0.0.1:3000/api/auth/me');
    healthOk = res.ok;
  } catch {
    healthOk = false;
  }

  if (!healthOk) {
    t.skip('Local dev server on port 3000 is not reachable during standalone test run.');
    return;
  }

  // Verify preserved SPA & Bible routes
  const preservedRoutes = [
    '/',
    '/app',
    '/feed',
    '/vibes',
    '/bible',
    '/bible/trivia',
    '/bible/studies',
    '/bible/materials',
    '/friends',
    '/pages',
    '/live',
    '/messages',
    '/market',
    '/profile',
    '/install',
    '/today',
  ];
  for (const route of preservedRoutes) {
    const res = await fetch(`http://127.0.0.1:3000${route}`);
    assert.equal(res.status, 200, `Route ${route} should return HTTP 200`);
  }

  // Verify Bible Platform passage API
  const bibleRes = await fetch('http://127.0.0.1:3000/api/bible/passage?book=John&chapter=3&translation=web');
  assert.equal(bibleRes.status, 200);
  const bibleJson = await bibleRes.json();
  assert.equal(bibleJson.bookName, 'John');
  assert.equal(bibleJson.chapter, 3);
  assert.ok(Array.isArray(bibleJson.verses) && bibleJson.verses.length > 0);

  // Verify /api/auth/me returns { user: null } unauthenticated & /api/auth/login rejects malformed input
  const meRes = await fetch('http://127.0.0.1:3000/api/auth/me');
  assert.equal(meRes.status, 200);
  const meJson = await meRes.json();
  assert.equal(meJson.user, null);

  const badLogin = await fetch('http://127.0.0.1:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email', password: '123' }),
  });
  assert.equal(badLogin.status, 400);

  // Unknown email must return 401 (no silent user creation on login)
  const unknownLogin = await fetch('http://127.0.0.1:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'nonexistent-audit-user@vibelife.invalid',
      password: 'NotARealPassword123',
    }),
  });
  assert.equal(unknownLogin.status, 401);

  // Migration bundle requires authentication
  const unauthBundle = await fetch('http://127.0.0.1:3000/api/direct-messages/migration-bundle');
  assert.equal(unauthBundle.status, 401);

  // Marketplace creation rejects unauthenticated callers
  const unauthMarket = await fetch('http://127.0.0.1:3000/api/marketplace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Test',
      description: 'Test item',
      imageData: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    }),
  });
  assert.equal(unauthMarket.status, 401);

  // Ad click and Vibe view validate IDs cleanly
  const badAdClick = await fetch('http://127.0.0.1:3000/api/ads/bad..id/click', { method: 'POST' });
  assert.equal(badAdClick.status, 400);
  const missingAdClick = await fetch('http://127.0.0.1:3000/api/ads/missing_ad_poc/click', {
    method: 'POST',
  });
  assert.equal(missingAdClick.status, 404);

  const badVibeView = await fetch('http://127.0.0.1:3000/api/vibes/bad..id/view', { method: 'POST' });
  assert.equal(badVibeView.status, 400);
  const missingVibeView = await fetch('http://127.0.0.1:3000/api/vibes/missing_vibe_poc/view', {
    method: 'POST',
  });
  assert.equal(missingVibeView.status, 404);

  const logoutRes = await fetch('http://127.0.0.1:3000/api/auth/logout', { method: 'POST' });
  assert.equal(logoutRes.status, 200);
  const logoutJson = await logoutRes.json();
  assert.equal(logoutJson.ok, true);
});

test('Phase 3 config alignment targets vibelife-46522 with storage.rules and firestore.indexes.json', () => {
  const firebaserc = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, '.firebaserc'), 'utf8'));
  assert.equal(firebaserc?.projects?.default, 'vibelife-46522');

  const appletConfig = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8')
  );
  assert.equal(appletConfig.projectId, 'vibelife-46522');
  assert.equal(appletConfig.authDomain, 'vibelife-46522.firebaseapp.com');
  assert.equal(appletConfig.storageBucket, 'vibelife-46522.firebasestorage.app');
  assert.equal(appletConfig.messagingSenderId, '70216747913');

  const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'firebase.json'), 'utf8'));
  assert.equal(firebaseJson?.firestore?.rules, 'firestore.rules');
  assert.equal(firebaseJson?.firestore?.indexes, 'firestore.indexes.json');
  assert.equal(firebaseJson?.storage?.rules, 'storage.rules');

  // Ensure legacy fallback ID is removed from config, server, and firebase client
  for (const rel of [
    '.firebaserc',
    'firebase-applet-config.json',
    'firebase.json',
    'server.ts',
    'src/lib/firebase.ts',
  ]) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.equal(
      content.includes('gen-lang-client-0569554016'),
      false,
      `${rel} must not contain gen-lang-client-0569554016 fallback`
    );
  }

  const storageRules = fs.readFileSync(path.join(ROOT_DIR, 'storage.rules'), 'utf8');
  assert.match(storageRules, /allow read, write: if false;/);
  assert.match(storageRules, /request\.auth\.token\.email_verified == true/);
  assert.match(storageRules, /image\/\(png\|jpeg\|webp\)/);
  assert.match(storageRules, /video\/\(mp4\|webm\|quicktime\)/);

  const indexes = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firestore.indexes.json'), 'utf8')
  );
  assert.ok(Array.isArray(indexes.indexes) && indexes.indexes.length >= 20);
  const dmMessagesIdx = indexes.indexes.find(
    (idx) =>
      idx.collectionGroup === 'messages' &&
      Array.isArray(idx.fields) &&
      idx.fields.some((f) => f.fieldPath === 'threadId') &&
      idx.fields.some((f) => f.fieldPath === 'participantIds')
  );
  assert.ok(dmMessagesIdx, 'Missing Firestore composite index for dm_threads messages');
});

test('Phase 3 security rules, backend hardening, and durable DM architecture checks', () => {
  const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('match /dm_threads/{threadId}'));
  assert.ok(rulesText.includes('match /clicks/{userId}'));
  assert.ok(rulesText.includes('function isValidNotificationContext'));
  assert.match(rulesText, /'commentsCount', 'lastCommentId', 'updatedAt'/);
  assert.match(rulesText, /duration\.value\(25, 'h'\)/);
  assert.match(rulesText, /resource\.data\.expiresAt > request\.time/);
  assert.match(rulesText, /match \/public_profiles\/\{userId\}[\s\S]*?allow delete: if isAdmin\(\)/);

  const blueprint = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8')
  );
  for (const requiredPath of [
    '/dm_threads/{threadId}',
    '/dm_threads/{threadId}/messages/{messageId}',
    '/ads/{adId}/clicks/{userId}',
  ]) {
    assert.ok(blueprint.firestore?.[requiredPath], `Missing blueprint schema for ${requiredPath}`);
  }

  const serverText = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  assert.match(serverText, /email_verified !== true/);
  assert.match(serverText, /verifyRoomWsAccess/);
  assert.match(serverText, /room:forbidden/);
  assert.ok(serverText.includes('data:image\\/(?:png|jpeg|jpg|webp);base64'));
  assert.match(serverText, /\/api\/direct-messages\/migration-bundle/);

  const storeText = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/vibeStore.ts'), 'utf8');
  assert.match(storeText, /export function subscribeDmThreads/);
  assert.match(storeText, /export function subscribeDmThreadMessages/);
  assert.match(storeText, /export async function createOrFindDmThreadInFirestore/);
  assert.match(storeText, /export async function sendDmMessageInFirestore/);
  assert.match(storeText, /export async function deleteDmThreadAndHistory/);
  assert.match(storeText, /export async function migrateLegacyDmThreadsToFirestore/);
  assert.match(storeText, /async function deleteQueryDocsPaginated/);

  const dmUiText = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/MessagesHubView.tsx'),
    'utf8'
  );
  assert.match(dmUiText, /subscribeDmThreads/);
  assert.match(dmUiText, /migrateLegacyDmThreadsToFirestore/);
  assert.match(dmUiText, /sendDmMessageInFirestore/);

  const hookText = fs.readFileSync(path.join(ROOT_DIR, 'src/hooks/useLiveMediaRoom.ts'), 'utf8');
  assert.match(hookText, /msg\.type === 'room:forbidden'/);
});

test('WebSocket /ws/live blocks unauthenticated and invalid room joins without leaking peers', async (t) => {
  let serverReachable = false;
  try {
    const res = await fetch('http://127.0.0.1:3000/api/auth/me');
    serverReachable = res.ok;
  } catch {
    serverReachable = false;
  }
  if (!serverReachable) {
    t.skip('Local dev server on port 3000 is not reachable during standalone test run.');
    return;
  }

  const { WebSocket } = await import('ws');

  // 1) Unauthenticated join into a private/live room must emit auth:required and never join
  await new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:3000/ws/live');
    const timeout = setTimeout(() => {
      try { ws.terminate(); } catch {}
      reject(new Error('Timed out waiting for auth:required on /ws/live'));
    }, 4000);

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomKey: 'video:vcall_private_audit',
          peerId: 'audit_peer_1',
        })
      );
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'room:joined' || msg.type === 'room:peers') {
        clearTimeout(timeout);
        try { ws.close(); } catch {}
        reject(new Error(`Unauthorized client unexpectedly received ${msg.type}`));
        return;
      }
      if (msg.type === 'auth:required') {
        clearTimeout(timeout);
        try { ws.close(); } catch {}
        resolve();
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  // 2) Malformed roomKey must emit room:forbidden and never join
  await new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:3000/ws/live');
    const timeout = setTimeout(() => {
      try { ws.terminate(); } catch {}
      reject(new Error('Timed out waiting for room:forbidden on /ws/live'));
    }, 4000);

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomKey: 'invalid/../room',
          peerId: 'audit_peer_2',
        })
      );
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'room:joined' || msg.type === 'room:peers') {
        clearTimeout(timeout);
        try { ws.close(); } catch {}
        reject(new Error(`Malformed room key unexpectedly received ${msg.type}`));
        return;
      }
      if (msg.type === 'room:forbidden') {
        clearTimeout(timeout);
        try { ws.close(); } catch {}
        resolve();
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  // 3) Invalid peerId must emit room:forbidden cleanly
  await new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:3000/ws/live');
    const timeout = setTimeout(() => {
      try { ws.terminate(); } catch {}
      reject(new Error('Timed out waiting for room:forbidden on invalid peerId'));
    }, 4000);

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomKey: 'video:vroom_test',
          peerId: '!!!',
        })
      );
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'room:forbidden') {
        clearTimeout(timeout);
        try { ws.close(); } catch {}
        resolve();
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
});

test('Homecell feature preserves vibelife-46522 and enforces Firestore/Storage/WebSocket security', () => {
  const firebaseCfg = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8')
  );
  assert.equal(firebaseCfg.projectId, 'vibelife-46522');

  const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
  assert.match(rulesText, /match \/homecells\/\{homecellId\}/);
  assert.match(rulesText, /match \/members\/\{userId\}/);
  assert.match(rulesText, /match \/requests\/\{userId\}/);
  assert.match(rulesText, /match \/meetings\/\{meetingId\}/);
  assert.match(rulesText, /match \/discussions\/\{postId\}/);
  assert.match(rulesText, /match \/prayers\/\{prayerId\}/);
  assert.match(rulesText, /function isHomecellStaff\(homecellId, uid\)/);
  assert.match(rulesText, /function isHomecellOwnerOrLeader\(homecellId, uid\)/);

  const storageRulesText = fs.readFileSync(path.join(ROOT_DIR, 'storage.rules'), 'utf8');
  assert.match(storageRulesText, /match \/homecells\/\{userId\}\/\{fileName\}/);

  const indexesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firestore.indexes.json'), 'utf8')
  );
  assert.ok(
    indexesJson.indexes.some((idx) => idx.collectionGroup === 'homecells'),
    'Missing homecells index'
  );
  assert.ok(
    indexesJson.indexes.some((idx) => idx.collectionGroup === 'prayers'),
    'Missing homecell prayers index'
  );
  assert.ok(
    indexesJson.indexes.some((idx) => idx.collectionGroup === 'discussions'),
    'Missing homecell discussions index'
  );
  assert.ok(
    indexesJson.indexes.some((idx) => idx.collectionGroup === 'meetings'),
    'Missing homecell meetings index'
  );

  const blueprint = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8')
  );
  for (const hcPath of [
    '/homecells/{homecellId}',
    '/homecells/{homecellId}/members/{userId}',
    '/homecells/{homecellId}/requests/{userId}',
    '/homecells/{homecellId}/meetings/{meetingId}',
    '/homecells/{homecellId}/discussions/{postId}',
    '/homecells/{homecellId}/prayers/{prayerId}',
  ]) {
    assert.ok(blueprint.firestore?.[hcPath], `Missing blueprint schema for ${hcPath}`);
  }

  const serverText = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  assert.match(serverText, /checkFirestoreHomecellMember/);
  assert.match(serverText, /host:mute-peer/);
  assert.match(serverText, /host:kick-peer/);

  const bibleViewText = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/BiblePlatformView.tsx'),
    'utf8'
  );
  assert.match(bibleViewText, /id:\s*'homecell'/);
  assert.match(bibleViewText, /<HomecellHubView/);

  const hcHubText = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/HomecellHubView.tsx'),
    'utf8'
  );
  assert.match(hcHubText, /isVerifiedFirebaseUser/);
  assert.match(hcHubText, /<HomecellMediaPanel/);

  const hcMediaText = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/HomecellMediaPanel.tsx'),
    'utf8'
  );
  assert.match(hcMediaText, /isVerifiedFirebaseUser/);
  assert.match(hcMediaText, /useLiveMediaRoom/);
});

test('Phase 6 Security Audit: Firestore & Storage rules enforce Ads, Trivia, Live, Call, DM, Notification, Status, and Homecell hardening', () => {
  const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');

  // A. Ads: non-admin creation locked to pending / pending_payment; reads & clicks require public + paid
  assert.match(
    rulesText,
    /incoming\(\)\.visibility == 'pending' && incoming\(\)\.billingStatus == 'pending_payment'/
  );
  assert.match(
    rulesText,
    /existing\(\)\.visibility == 'public' && \(!\('billingStatus' in existing\(\)\) \|\| existing\(\)\.billingStatus == 'paid'\)/
  );

  // B. Bible Trivia scores: client writes disabled (admin/trusted backend only)
  assert.match(
    rulesText,
    /match \/bible_trivia_scores\/\{scoreId\}[\s\S]*?allow create: if isAdmin\(\)/
  );

  // C. Live sessions: immutable homecellId, gated reactions by session visibility + status == 'live'
  assert.match(rulesText, /incoming\(\)\.homecellId == existing\(\)\.homecellId/);
  assert.match(
    rulesText,
    /match \/live_sessions\/\{sessionId\}[\s\S]*?match \/reactions\/\{userId\}[\s\S]*?status == 'live'/
  );

  // D. Video rooms: immutable calleeId and homecellId on update
  assert.match(rulesText, /incoming\(\)\.calleeId == existing\(\)\.calleeId/);

  // E. Direct messages: message delete validates current dm_threads participantIds
  assert.match(
    rulesText,
    /match \/dm_threads\/\{threadId\}[\s\S]*?match \/messages\/\{messageId\}[\s\S]*?allow delete:[\s\S]*?participantIds/
  );

  // F. Notifications: comment/reply validates lastCommentId + authorId; status reaction validates expiresAt > request.time
  assert.match(rulesText, /lastCommentId/);
  assert.match(
    rulesText,
    /\(data\.type == 'reaction' && data\.targetCollection == 'statuses'[\s\S]*?expiresAt > request\.time/
  );

  // G. Statuses: reactions require parent status expiresAt > request.time
  assert.match(
    rulesText,
    /match \/statuses\/\{statusId\}[\s\S]*?match \/reactions\/\{userId\}[\s\S]*?expiresAt > request\.time/
  );

  // Homecell: allow list uses resource.data only (no isHomecellMember get()), private prayer supporters/reactions gated
  const hcListMatch = rulesText.match(/match \/homecells\/\{homecellId\}[\s\S]*?(allow list:[^;]+;)/);
  assert.ok(hcListMatch && !hcListMatch[1].includes('isHomecellMember'), 'homecells allow list must not call get()/exists()');
  assert.match(
    rulesText,
    /match \/prayers\/\{prayerId\}[\s\S]*?match \/supporters\/\{userId\}[\s\S]*?allow get:[\s\S]*?isPrivate == false/
  );

  // Storage rules: strictly scoped to the 3 real app upload paths (no invented /users or /vibes paths)
  const storageText = fs.readFileSync(path.join(ROOT_DIR, 'storage.rules'), 'utf8');
  assert.match(storageText, /match \/dm_attachments\/\{threadId\}\/\{userId\}\/\{fileName\}/);
  assert.match(storageText, /match \/homecells\/\{userId\}\/\{fileName\}/);
  assert.match(storageText, /match \/homecell_media\/\{homecellId\}\/\{userId\}\/\{fileName\}/);
  assert.doesNotMatch(storageText, /match \/users\/\{userId\}/);
  assert.doesNotMatch(storageText, /match \/vibes\/\{userId\}/);
  assert.match(storageText, /function isSafeAudioOrRecordingType/);
  assert.match(storageText, /function isSafeChatAttachmentType/);
});

test('Phase 6 Security Audit: Server hardening, Trivia verification, and Migration Plan deliverables', () => {
  const serverText = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  assert.match(serverText, /app\.post\('\/api\/bible\/trivia\/start'/);
  assert.match(serverText, /app\.post\('\/api\/bible\/trivia\/answer'/);
  assert.match(serverText, /app\.post\('\/api\/bible\/trivia\/finish'/);
  assert.match(serverText, /app\.get\('\/api\/bible\/trivia\/leaderboard'/);
  assert.match(serverText, /app\.post\('\/api\/ads\/:id\/approve'/);
  assert.match(serverText, /app\.get\('\/api\/admin\/migration-plan'/);
  assert.match(serverText, /Never expose correctIndex in \/start payload/);
  assert.match(serverText, /scope:\s*'own'/);
  assert.match(serverText, /targetGroup\.memberIds\.includes\(member\.uid\)/);
  assert.match(serverText, /PAYFAST_PASSPHRASE/);
  assert.match(serverText, /crypto\.timingSafeEqual/);

  const storeText = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/vibeStore.ts'), 'utf8');
  assert.match(storeText, /export async function startServerTriviaRound/);
  assert.match(storeText, /export async function submitServerTriviaAnswer/);
  assert.match(storeText, /export async function finishServerTriviaRound/);
  assert.match(storeText, /export async function uploadHomecellMediaFile/);
  assert.match(storeText, /export async function uploadDmAttachmentFile/);
  assert.match(storeText, /const adVisibility:\s*'public'\s*\|\s*'pending'\s*=\s*[\s\S]*?isAdminActor && safeBillingStatus === 'paid'\s*\?\s*'public'\s*:\s*'pending'/);
  assert.doesNotMatch(storeText, /export async function recordBibleTriviaScore/);

  const bibleText = fs.readFileSync(path.join(ROOT_DIR, 'src/components/BiblePlatformView.tsx'), 'utf8');
  assert.match(bibleText, /startServerTriviaRound/);
  assert.match(bibleText, /submitServerTriviaAnswer/);
  assert.match(bibleText, /finishServerTriviaRound/);

  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'MIGRATION_PLAN.md')), true);
});

test('Final Security Audit: Ads paid invariant, null-doc get guards, live moderation sync, Storage exists guards, WS lock, and 38 composite indexes', () => {
  const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
  const storageText = fs.readFileSync(path.join(ROOT_DIR, 'storage.rules'), 'utf8');
  const serverText = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  const storeText = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/vibeStore.ts'), 'utf8');
  const indexesJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'firestore.indexes.json'), 'utf8'));

  // 1. Public ads invariant in rules & server
  assert.match(
    rulesText,
    /\(data\.visibility != 'public' \|\| !\('billingStatus' in data\) \|\| data\.billingStatus == 'paid'\)/
  );
  assert.match(serverText, /if \(ad\.billingStatus !== 'paid' \|\| ad\.visibility !== 'public'\)/);
  assert.match(serverText, /if \(targetAd\.billingStatus !== 'paid' \|\| targetAd\.visibility !== 'public'\)/);
  assert.match(serverText, /const serverBillingStatus: AdBillingStatus = admin \? 'paid' : 'pending_payment';/);

  // 2. Null-doc resource == null || guards on root collection allow get rules
  for (const col of ['statuses', 'posts', 'pages', 'chat_messages', 'live_sessions', 'video_rooms', 'ads', 'dm_threads', 'homecells']) {
    const colRegex = new RegExp(`match \\/${col}\\/\\{[^}]+\\}\\s*\\{\\s*allow get:[\\s\\S]*?resource == null`);
    assert.match(rulesText, colRegex, `Collection /${col} allow get should guard resource == null`);
  }

  // 3. Live & Video moderation sync (lastModeratedUid, host mute, spectator media lock)
  assert.match(rulesText, /lastModeratedUid/);
  assert.match(rulesText, /getAfter\(\/databases\/[^\n]+\)\.data\.role == 'spectator'/);
  assert.match(rulesText, /incoming\(\)\.camOn == false\s*&& incoming\(\)\.micOn == false/);
  assert.match(storeText, /lastModeratedUid:\s*targetUserId/);
  assert.match(storeText, /isModerationRemoval[\s\S]*?lastModeratedUid:\s*userId/);
  assert.match(serverText, /const canBroadcastMedia = activePeer\.role === 'host' \|\| activePeer\.role === 'participant';/);

  // 4. Every firestore.get(...) in storage.rules is preceded by firestore.exists(...)
  assert.match(
    storageText,
    /firestore\.exists\(\/databases\/\(default\)\/documents\/dm_threads\/\$\(threadId\)\)[\s\S]*?firestore\.get\(\/databases\/\(default\)\/documents\/dm_threads\/\$\(threadId\)\)/
  );
  assert.match(
    storageText,
    /firestore\.exists\(\/databases\/\(default\)\/documents\/homecells\/\$\(homecellId\)\)[\s\S]*?firestore\.get\(\/databases\/\(default\)\/documents\/homecells\/\$\(homecellId\)\)/
  );
  assert.match(
    storageText,
    /firestore\.exists\(\/databases\/\(default\)\/documents\/homecells\/\$\(homecellId\)\/members\/\$\(request\.auth\.uid\)\) &&[\s\S]*?firestore\.get\(\/databases\/\(default\)\/documents\/homecells\/\$\(homecellId\)\/members\/\$\(request\.auth\.uid\)\)/
  );

  // 5. All 38 composite indexes (24 core + 14 Homecell) valid and deduplicated
  assert.ok(Array.isArray(indexesJson.indexes), 'firestore.indexes.json must contain indexes array');
  assert.equal(indexesJson.indexes.length, 38, 'Expected 38 composite indexes (24 core + 14 Homecell)');
  const signatures = new Set();
  for (const idx of indexesJson.indexes) {
    assert.ok(typeof idx.collectionGroup === 'string' && idx.collectionGroup.length > 0);
    assert.ok(idx.queryScope === 'COLLECTION' || idx.queryScope === 'COLLECTION_GROUP');
    assert.ok(Array.isArray(idx.fields) && idx.fields.length >= 2);
    const sig = `${idx.queryScope}:${idx.collectionGroup}:${idx.fields.map((f) => `${f.fieldPath}=${f.order || f.arrayConfig}`).join(',')}`;
    assert.equal(signatures.has(sig), false, `Duplicate composite index: ${sig}`);
    signatures.add(sig);
  }
});

test('Phase 6 Security Audit: Live HTTP endpoints enforce auth, admin RBAC, CSRF origin, and safe defaults', async (t) => {
  let serverReachable = false;
  try {
    const res = await fetch('http://127.0.0.1:3000/api/bible/trivia/leaderboard');
    serverReachable = res.ok;
  } catch {
    serverReachable = false;
  }
  if (!serverReachable) {
    t.skip('Local dev server on port 3000 is not running updated build yet.');
    return;
  }

  // 1. Trivia leaderboard is readable and unauthenticated trivia start is blocked
  const lbRes = await fetch('http://127.0.0.1:3000/api/bible/trivia/leaderboard');
  assert.equal(lbRes.status, 200);
  const lbJson = await lbRes.json();
  assert.ok(Array.isArray(lbJson.scores));

  const unauthTriviaStart = await fetch('http://127.0.0.1:3000/api/bible/trivia/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'All', difficulty: 'All' }),
  });
  assert.equal(unauthTriviaStart.status, 401);

  // 2. Cross-origin CSRF attempt is rejected cleanly with 403
  const csrfTrivia = await fetch('http://127.0.0.1:3000/api/bible/trivia/start', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://malicious-site.invalid',
    },
    body: JSON.stringify({ category: 'All' }),
  });
  assert.equal(csrfTrivia.status, 403);

  const csrfRoomCreate = await fetch('http://127.0.0.1:3000/api/rooms', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://malicious-site.invalid',
    },
    body: JSON.stringify({ name: 'Hijacked Room' }),
  });
  assert.equal(csrfRoomCreate.status, 403);

  // 3. Admin-only endpoints reject unauthenticated / non-admin requests
  const approveRes = await fetch('http://127.0.0.1:3000/api/ads/ad_test_1/approve', {
    method: 'POST',
  });
  assert.equal(approveRes.status, 403);

  const markPaidRes = await fetch('http://127.0.0.1:3000/api/ads-billing/orders/ord_1/mark-paid', {
    method: 'POST',
  });
  assert.equal(markPaidRes.status, 403);

  const migRes = await fetch('http://127.0.0.1:3000/api/admin/migration-plan');
  assert.equal(migRes.status, 403);

  // 4. Unauthenticated ad creation & room / room-message deletions are rejected
  const unauthAdCreate = await fetch('http://127.0.0.1:3000/api/ads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ headline: 'Test Unpaid Ad', body: 'Should require sign-in' }),
  });
  assert.equal(unauthAdCreate.status, 401);

  const delRoomRes = await fetch('http://127.0.0.1:3000/api/rooms/vroom_audit_test', {
    method: 'DELETE',
  });
  assert.equal(delRoomRes.status, 401);

  const delRoomMsgsRes = await fetch('http://127.0.0.1:3000/api/rooms/vroom_audit_test/messages', {
    method: 'DELETE',
  });
  assert.equal(delRoomMsgsRes.status, 401);

  // 5. PayFast ITN rejects unconfigured/forged webhook callbacks
  const pfRes = await fetch('http://127.0.0.1:3000/api/ads-billing/payfast-notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ m_payment_id: 'ad_fake', payment_status: 'COMPLETE', signature: 'deadbeef' }),
  });
  assert.ok(pfRes.status === 403 || pfRes.status === 410, `Expected 403/410, got ${pfRes.status}`);

  // 6. Sec-Fetch-Site: cross-site is blocked even when Origin and Referer are absent
  const secFetchCsrf = await fetch('http://127.0.0.1:3000/api/rooms', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'cross-site',
    },
    body: JSON.stringify({ name: 'Cross-Site Room' }),
  });
  assert.equal(secFetchCsrf.status, 403);

  // 7. Login returns identical error for unknown email (no account enumeration)
  const loginRes = await fetch('http://127.0.0.1:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'nonexistent-audit-user@example.invalid',
      password: 'WrongPassword123!',
    }),
  });
  assert.equal(loginRes.status, 401);
  const loginJson = await loginRes.json();
  assert.equal(
    loginJson.error,
    'Invalid email or password. Please check your details and try again.'
  );
});

test('Final Security & Scalability Regression Checks: 250-guest claims removed, auth enumeration prevented, CSRF/WS proxy hardened, launcher escaped', () => {
  const claimFiles = [
    'index.html',
    'vite.config.ts',
    'server.ts',
    'src/App.tsx',
    'src/lib/socialShare.ts',
    'src/data/starterData.ts',
    'src/components/AppCenterView.tsx',
    'src/components/BiblePlatformView.tsx',
    'src/components/FacebookAdKit.tsx',
    'src/components/FacebookFriendsAdsPanel.tsx',
    'src/components/FeedView.tsx',
    'src/components/LiveLoungeView.tsx',
    'src/components/MessagesHubView.tsx',
    'src/components/VibelifeWebsite.tsx',
    'src/components/WorkspaceChrome.tsx',
    'src/components/cloudflare/cloudflareSiteConfig.ts',
    'mobile/android/app/src/main/java/com/vibe/social/MainActivity.kt',
  ];
  for (const rel of claimFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.doesNotMatch(
      content,
      /250[- ]?guest|250\s+room|up to 250/i,
      `Found unsupported 250-guest claim in ${rel}`
    );
  }

  const serverText = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  assert.match(serverText, /DUMMY_SCRYPT_HASH/);
  assert.doesNotMatch(serverText, /No account found for this email/);
  assert.doesNotMatch(serverText, /Incorrect password for this email/);
  assert.match(serverText, /const isAllowedRequestHostMatch =/);
  assert.match(serverText, /secFetchSite === 'cross-site'/);
  assert.match(serverText, /allowedExactOrigins\.has\(`https:\/\/\$\{fwdHost\}`\)/);
  assert.match(serverText, /resolveSafeLauncherBaseUrl/);
  assert.match(serverText, /escapeHtmlAttr/);
  assert.match(serverText, /\\u003c/);
  assert.match(serverText, /httpServer\.on\('upgrade'[\s\S]*?isAllowedRequestHostMatch/);

  const appText = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
  assert.doesNotMatch(appText, /No account found with that email address/);
  assert.match(
    appText,
    /If an account exists for that email, a password reset link has been sent\./
  );

  const crosspostText = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/SocialCrosspostModal.tsx'),
    'utf8'
  );
  assert.match(crosspostText, /isSafeShareUrl\(cleanedFbUrl\)/);
  assert.match(crosspostText, /isSafeShareUrl\(fbProfileUrlInput\)/);
  assert.match(crosspostText, /log\.facebookPostUrl && isSafeShareUrl\(log\.facebookPostUrl\)/);

  const privacyModalText = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/PrivacyShieldModal.tsx'),
    'utf8'
  );
  assert.match(privacyModalText, /user && user\.emailVerified && !alert\.id\.startsWith\('local_'\)/);
  assert.match(privacyModalText, /clearPrivacyAlert\(user\.uid, alert\.id\)\.catch/);
});

