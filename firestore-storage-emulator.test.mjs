import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getBytes, ref as storageRef, uploadBytes } from 'firebase/storage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PROJECT_ID = 'vibelife-46522';
const ADMIN_EMAIL = 'sibusisozungou@gmail.com';

const ALICE_UID = 'user_alice_1';
const BOB_UID = 'user_bob_2';
const CHARLIE_UID = 'user_charlie_3';
const UNVERIFIED_UID = 'user_unverified_4';
const ADMIN_UID = 'user_admin_5';
const DOC_ADMIN_UID = 'user_doc_admin_6';
const CLAIM_ADMIN_UID = 'user_claim_admin_7';

function parseHostPort(envVal, fallbackHost, fallbackPort) {
  if (!envVal) return { host: fallbackHost, port: fallbackPort };
  const idx = envVal.lastIndexOf(':');
  if (idx <= 0) return { host: fallbackHost, port: fallbackPort };
  const port = Number(envVal.slice(idx + 1));
  return {
    host: envVal.slice(0, idx),
    port: Number.isFinite(port) && port > 0 ? port : fallbackPort,
  };
}

let testEnv;

const verifiedCtx = (uid, email = `${uid}@vibelife.test`, extraClaims = {}) =>
  testEnv.authenticatedContext(uid, { email, email_verified: true, ...extraClaims });

const unverifiedCtx = (uid = UNVERIFIED_UID, email = `${uid}@vibelife.test`, extraClaims = {}) =>
  testEnv.authenticatedContext(uid, { email, email_verified: false, ...extraClaims });

const adminCtx = () =>
  testEnv.authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true });

const docAdminCtx = () =>
  verifiedCtx(DOC_ADMIN_UID, 'docadmin@vibelife.test');

const claimAdminCtx = () =>
  verifiedCtx(CLAIM_ADMIN_UID, 'claimadmin@vibelife.test', { admin: true });

const anonCtx = () => testEnv.unauthenticatedContext();

before(async () => {
  const fsRules = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
  const stRules = fs.readFileSync(path.join(ROOT_DIR, 'storage.rules'), 'utf8');
  const fsAddr = parseHostPort(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1', 8080);
  const stAddr = parseHostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, '127.0.0.1', 9199);

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fsRules,
      host: fsAddr.host,
      port: fsAddr.port,
    },
    storage: {
      rules: stRules,
      host: stAddr.host,
      port: stAddr.port,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

// 1. Authentication & User Profiles
test('1. Auth and User Profiles: owner-only private PII, public profiles, and unverified write denial', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const unverifiedDb = unverifiedCtx().firestore();
  const anonDb = anonCtx().firestore();
  const adminDb = adminCtx().firestore();

  // Unauthenticated read/write rejected
  await assertFails(getDoc(doc(anonDb, 'public_profiles', ALICE_UID)));
  await assertFails(
    setDoc(doc(anonDb, 'users', ALICE_UID), {
      uid: ALICE_UID,
      displayName: 'Anon',
      email: 'a@b.com',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Unverified user cannot write private or public profiles
  await assertFails(
    setDoc(doc(unverifiedDb, 'users', UNVERIFIED_UID), {
      uid: UNVERIFIED_UID,
      displayName: 'Unverified',
      email: 'unverified@vibelife.test',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Verified owner creates own private user doc and public profile
  await assertSucceeds(
    setDoc(doc(aliceDb, 'users', ALICE_UID), {
      uid: ALICE_UID,
      displayName: 'Alice Grace',
      email: 'alice@vibelife.test',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(aliceDb, 'public_profiles', ALICE_UID), {
      uid: ALICE_UID,
      displayName: 'Alice Grace',
      handle: 'alicegrace',
      initials: 'AG',
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Bob can read Alice's public profile, NOT Alice's private user PII doc or list /users
  await assertSucceeds(getDoc(doc(bobDb, 'public_profiles', ALICE_UID)));
  await assertFails(getDoc(doc(bobDb, 'users', ALICE_UID)));
  await assertFails(getDocs(collection(bobDb, 'users')));

  // Non-admin cannot delete own /users or /public_profiles doc; admin can
  await assertFails(deleteDoc(doc(aliceDb, 'users', ALICE_UID)));
  await assertSucceeds(getDocs(collection(adminDb, 'users')));
});

// 2. Public and Scheduled/Private Posts
test('2. Public and Scheduled Posts: visibility isolation, verified badge lock, and atomic likesCount', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();

  const futureTs = Timestamp.fromMillis(Date.now() + 3600_000);

  // Regular user cannot spoof verified: true
  await assertFails(
    setDoc(doc(aliceDb, 'posts', 'post_spoof_verified'), {
      authorId: ALICE_UID,
      authorName: 'Alice',
      authorInitials: 'AG',
      verified: true,
      text: 'Spoofed badge',
      likesCount: 0,
      commentsCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Alice creates 1 public post and 1 scheduled post
  await assertSucceeds(
    setDoc(doc(aliceDb, 'posts', 'post_pub_1'), {
      authorId: ALICE_UID,
      authorName: 'Alice',
      authorInitials: 'AG',
      verified: false,
      text: 'Good morning church!',
      likesCount: 0,
      commentsCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  await assertSucceeds(
    setDoc(doc(aliceDb, 'posts', 'post_sched_1'), {
      authorId: ALICE_UID,
      authorName: 'Alice',
      authorInitials: 'AG',
      verified: false,
      text: 'Scheduled devotion',
      likesCount: 0,
      commentsCount: 0,
      scheduledAt: futureTs,
      visibility: 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Bob can read/list public posts, cannot read Alice's scheduled post
  await assertSucceeds(getDoc(doc(bobDb, 'posts', 'post_pub_1')));
  await assertFails(getDoc(doc(bobDb, 'posts', 'post_sched_1')));
  await assertSucceeds(
    getDocs(query(collection(bobDb, 'posts'), where('visibility', '==', 'public'), orderBy('createdAt', 'desc')))
  );

  // Bob cannot increment likesCount without atomic like marker doc
  await assertFails(
    updateDoc(doc(bobDb, 'posts', 'post_pub_1'), {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    })
  );

  // Atomic batch like + likesCount succeeds
  const likeBatch = writeBatch(bobDb);
  likeBatch.set(doc(bobDb, 'posts', 'post_pub_1', 'likes', BOB_UID), {
    userId: BOB_UID,
    createdAt: serverTimestamp(),
  });
  likeBatch.update(doc(bobDb, 'posts', 'post_pub_1'), {
    likesCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(likeBatch.commit());
});

// 3. Likes, Comments and Replies (+ reply notification verification)
test('3. Comments and Replies: atomic comment count and strict parentCommentId reply notification check', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const charlieDb = verifiedCtx(CHARLIE_UID).firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'public_profiles', ALICE_UID), {
      uid: ALICE_UID,
      displayName: 'Alice',
      handle: 'alice',
      initials: 'AL',
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'public_profiles', BOB_UID), {
      uid: BOB_UID,
      displayName: 'Bob',
      handle: 'bob',
      initials: 'BO',
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'public_profiles', CHARLIE_UID), {
      uid: CHARLIE_UID,
      displayName: 'Charlie',
      handle: 'charlie',
      initials: 'CH',
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'posts', 'post_1'), {
      authorId: ALICE_UID,
      authorName: 'Alice',
      authorInitials: 'AL',
      verified: false,
      text: 'Verse of the day',
      likesCount: 0,
      commentsCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Bob comments on Alice's post
  const c1Batch = writeBatch(bobDb);
  c1Batch.set(doc(bobDb, 'posts', 'post_1', 'comments', 'cmt_bob_1'), {
    postId: 'post_1',
    authorId: BOB_UID,
    authorName: 'Bob',
    text: 'Amen!',
    createdAt: serverTimestamp(),
  });
  c1Batch.update(doc(bobDb, 'posts', 'post_1'), {
    commentsCount: increment(1),
    lastCommentId: 'cmt_bob_1',
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(c1Batch.commit());

  // Charlie replies to Bob's comment
  const c2Batch = writeBatch(charlieDb);
  c2Batch.set(doc(charlieDb, 'posts', 'post_1', 'comments', 'cmt_charlie_2'), {
    postId: 'post_1',
    authorId: CHARLIE_UID,
    authorName: 'Charlie',
    text: 'Standing with you Bob!',
    parentCommentId: 'cmt_bob_1',
    replyToAuthorName: 'Bob',
    createdAt: serverTimestamp(),
  });
  c2Batch.update(doc(charlieDb, 'posts', 'post_1'), {
    commentsCount: increment(1),
    lastCommentId: 'cmt_charlie_2',
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(c2Batch.commit());

  // Spoofed reply notification targeting Alice (who did NOT author parent comment cmt_bob_1) MUST fail
  await assertFails(
    setDoc(doc(charlieDb, 'users', ALICE_UID, 'notifications', 'notif_spoof_reply'), {
      recipientId: ALICE_UID,
      actorId: CHARLIE_UID,
      actorName: 'Charlie',
      type: 'reply',
      targetCollection: 'posts',
      targetId: 'post_1',
      message: 'replied to your comment',
      read: false,
      createdAt: serverTimestamp(),
    })
  );

  // Legitimate reply notification targeting Bob MUST succeed
  await assertSucceeds(
    setDoc(doc(charlieDb, 'users', BOB_UID, 'notifications', 'notif_valid_reply'), {
      recipientId: BOB_UID,
      actorId: CHARLIE_UID,
      actorName: 'Charlie',
      type: 'reply',
      targetCollection: 'posts',
      targetId: 'post_1',
      message: 'replied to your comment',
      read: false,
      createdAt: serverTimestamp(),
    })
  );

  // Bob cannot delete Alice's or Charlie's comment
  await assertFails(deleteDoc(doc(bobDb, 'posts', 'post_1', 'comments', 'cmt_charlie_2')));
  // Post author Alice can moderate/delete comment
  await assertSucceeds(deleteDoc(doc(aliceDb, 'posts', 'post_1', 'comments', 'cmt_charlie_2')));
});

// 4. Friendships and Notifications
test('4. Friendships and Notifications: sender cannot self-accept; notifications require real context', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const charlieDb = verifiedCtx(CHARLIE_UID).firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, name] of [
      [ALICE_UID, 'Alice'],
      [BOB_UID, 'Bob'],
      [CHARLIE_UID, 'Charlie'],
    ]) {
      await setDoc(doc(db, 'public_profiles', uid), {
        uid,
        displayName: name,
        handle: name.toLowerCase(),
        initials: name.slice(0, 2).toUpperCase(),
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  });

  const pairId = `${ALICE_UID}__${BOB_UID}`;

  // Alice sends friend request
  await assertSucceeds(
    setDoc(doc(aliceDb, 'friendships', pairId), {
      userA: ALICE_UID,
      userB: BOB_UID,
      requestedBy: ALICE_UID,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Alice cannot self-accept her own request
  await assertFails(
    updateDoc(doc(aliceDb, 'friendships', pairId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    })
  );

  // Third party Charlie cannot read pending request or accept it
  await assertFails(getDoc(doc(charlieDb, 'friendships', pairId)));
  await assertFails(
    updateDoc(doc(charlieDb, 'friendships', pairId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    })
  );

  // Uncontextualized notification from Charlie to Bob fails
  await assertFails(
    setDoc(doc(charlieDb, 'users', BOB_UID, 'notifications', 'notif_fake'), {
      recipientId: BOB_UID,
      actorId: CHARLIE_UID,
      actorName: 'Charlie',
      type: 'friend_request',
      targetCollection: 'friendships',
      targetId: pairId,
      message: 'sent friend request',
      read: false,
      createdAt: serverTimestamp(),
    })
  );

  // Bob accepts friend request and notifies Alice
  await assertSucceeds(
    updateDoc(doc(bobDb, 'friendships', pairId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(bobDb, 'users', ALICE_UID, 'notifications', 'notif_accept'), {
      recipientId: ALICE_UID,
      actorId: BOB_UID,
      actorName: 'Bob',
      type: 'friend_accept',
      targetCollection: 'friendships',
      targetId: pairId,
      message: 'accepted your friend request',
      read: false,
      createdAt: serverTimestamp(),
    })
  );
});

// 5. Direct Messages Between Participants
test('5. Direct Messages: strict participant isolation, no third-party/admin read, parent thread verification', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const charlieDb = verifiedCtx(CHARLIE_UID).firestore();
  const adminDb = adminCtx().firestore();

  // Reject invalid 1-on-1 DM with self or >2 participants when isGroup == false
  await assertFails(
    setDoc(doc(aliceDb, 'dm_threads', 'dm_invalid_self'), {
      title: 'Self',
      isGroup: false,
      createdBy: ALICE_UID,
      participantIds: [ALICE_UID, ALICE_UID],
      participantNames: ['Alice', 'Alice'],
      lastMessageText: 'hi',
      lastMessageAtMs: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    setDoc(doc(aliceDb, 'dm_threads', 'dm_invalid_non_group'), {
      title: 'NotGroup',
      isGroup: false,
      createdBy: ALICE_UID,
      participantIds: [ALICE_UID, BOB_UID, CHARLIE_UID],
      participantNames: ['Alice', 'Bob', 'Charlie'],
      lastMessageText: 'hi',
      lastMessageAtMs: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Valid DM thread Alice <-> Bob
  await assertSucceeds(
    setDoc(doc(aliceDb, 'dm_threads', 'dm_alice_bob'), {
      title: 'Bob',
      isGroup: false,
      createdBy: ALICE_UID,
      participantIds: [ALICE_UID, BOB_UID],
      participantNames: ['Alice', 'Bob'],
      lastMessageText: 'Conversation started',
      lastMessageAtMs: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Alice sends DM message atomically
  const dmBatch = writeBatch(aliceDb);
  dmBatch.set(doc(aliceDb, 'dm_threads', 'dm_alice_bob', 'messages', 'dmsg_1'), {
    threadId: 'dm_alice_bob',
    senderId: ALICE_UID,
    senderName: 'Alice',
    participantIds: [ALICE_UID, BOB_UID],
    text: 'Private prayer note',
    createdAt: serverTimestamp(),
  });
  dmBatch.update(doc(aliceDb, 'dm_threads', 'dm_alice_bob'), {
    lastMessageText: 'Private prayer note',
    lastMessageAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(dmBatch.commit());

  // Bob can read and list messages
  await assertSucceeds(getDoc(doc(bobDb, 'dm_threads', 'dm_alice_bob', 'messages', 'dmsg_1')));
  await assertSucceeds(
    getDocs(
      query(
        collection(bobDb, 'dm_threads', 'dm_alice_bob', 'messages'),
        where('threadId', '==', 'dm_alice_bob'),
        where('participantIds', 'array-contains', BOB_UID),
        orderBy('createdAt', 'asc')
      )
    )
  );

  // Charlie and non-participant Admin CANNOT read/list private DM thread or messages
  await assertFails(getDoc(doc(charlieDb, 'dm_threads', 'dm_alice_bob')));
  await assertFails(getDoc(doc(charlieDb, 'dm_threads', 'dm_alice_bob', 'messages', 'dmsg_1')));
  await assertFails(getDoc(doc(adminDb, 'dm_threads', 'dm_alice_bob')));
  await assertFails(getDoc(doc(adminDb, 'dm_threads', 'dm_alice_bob', 'messages', 'dmsg_1')));

  // Orphaned message without parent dm_threads doc cannot be listed even if participantIds matches
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'dm_threads', 'dm_deleted_parent', 'messages', 'dmsg_orphan'), {
      threadId: 'dm_deleted_parent',
      senderId: ALICE_UID,
      senderName: 'Alice',
      participantIds: [ALICE_UID, BOB_UID],
      text: 'Orphaned',
      createdAt: serverTimestamp(),
    });
  });
  await assertFails(
    getDocs(
      query(
        collection(bobDb, 'dm_threads', 'dm_deleted_parent', 'messages'),
        where('threadId', '==', 'dm_deleted_parent'),
        where('participantIds', 'array-contains', BOB_UID)
      )
    )
  );
});

// 6. Homecell Membership, Staff Roles, MemberCount Sync, CollectionGroup & Prayers
test('6. Homecells: batch create/delete, atomic memberCount sync, roles, collectionGroup, and private prayers', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const charlieDb = verifiedCtx(CHARLIE_UID).firestore();

  // Alice creates Homecell room + owner member + initial meeting in one batch
  const createBatch = writeBatch(aliceDb);
  createBatch.set(doc(aliceDb, 'homecells', 'hc_1'), {
    name: 'Grace Homecell',
    description: 'Weekly scripture and prayer fellowship.',
    studyTopic: 'Romans 8',
    leaderId: ALICE_UID,
    leaderName: 'Alice',
    ownerId: ALICE_UID,
    ownerName: 'Alice',
    visibility: 'public',
    maxParticipants: 25,
    nextMeetingAtMs: Date.now() + 86_400_000,
    nextMeetingTitle: 'Romans 8 Study',
    memberCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  createBatch.set(doc(aliceDb, 'homecells', 'hc_1', 'members', ALICE_UID), {
    homecellId: 'hc_1',
    userId: ALICE_UID,
    displayName: 'Alice',
    initials: 'AL',
    role: 'owner',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  createBatch.set(doc(aliceDb, 'homecells', 'hc_1', 'meetings', 'hcmt_1'), {
    homecellId: 'hc_1',
    title: 'Romans 8 Study',
    topic: 'Romans 8',
    scheduledAtMs: Date.now() + 86_400_000,
    meetingMode: 'group_video',
    createdBy: ALICE_UID,
    createdByName: 'Alice',
    status: 'scheduled',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(createBatch.commit());

  // Bob cannot join without incrementing memberCount atomically
  await assertFails(
    setDoc(doc(bobDb, 'homecells', 'hc_1', 'members', BOB_UID), {
      homecellId: 'hc_1',
      userId: BOB_UID,
      displayName: 'Bob',
      initials: 'BO',
      role: 'member',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Bob self-joins atomically
  const joinBatch = writeBatch(bobDb);
  joinBatch.set(doc(bobDb, 'homecells', 'hc_1', 'members', BOB_UID), {
    homecellId: 'hc_1',
    userId: BOB_UID,
    displayName: 'Bob',
    initials: 'BO',
    role: 'member',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  joinBatch.update(doc(bobDb, 'homecells', 'hc_1'), {
    memberCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(joinBatch.commit());

  // Bob cannot self-promote to leader
  await assertFails(
    updateDoc(doc(bobDb, 'homecells', 'hc_1', 'members', BOB_UID), {
      role: 'leader',
      updatedAt: serverTimestamp(),
    })
  );

  // CollectionGroup members list works only for caller's own userId
  await assertSucceeds(
    getDocs(
      query(collectionGroup(bobDb, 'members'), where('userId', '==', BOB_UID), orderBy('joinedAt', 'desc'))
    )
  );
  await assertFails(
    getDocs(
      query(collectionGroup(bobDb, 'members'), where('userId', '==', ALICE_UID), orderBy('joinedAt', 'desc'))
    )
  );

  // Bob creates private prayer; Charlie joins room and cannot read Bob's private prayer, whereas Owner Alice can
  await assertSucceeds(
    setDoc(doc(bobDb, 'homecells', 'hc_1', 'prayers', 'hpray_priv'), {
      homecellId: 'hc_1',
      authorId: BOB_UID,
      authorName: 'Bob',
      authorInitials: 'BO',
      category: 'prayer_request',
      title: 'Family Strength',
      text: 'Please pray privately for my family.',
      isPrivate: true,
      isAnswered: false,
      supportCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  const charlieJoin = writeBatch(charlieDb);
  charlieJoin.set(doc(charlieDb, 'homecells', 'hc_1', 'members', CHARLIE_UID), {
    homecellId: 'hc_1',
    userId: CHARLIE_UID,
    displayName: 'Charlie',
    initials: 'CH',
    role: 'member',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  charlieJoin.update(doc(charlieDb, 'homecells', 'hc_1'), {
    memberCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(charlieJoin.commit());

  await assertFails(getDoc(doc(charlieDb, 'homecells', 'hc_1', 'prayers', 'hpray_priv')));
  await assertSucceeds(getDoc(doc(aliceDb, 'homecells', 'hc_1', 'prayers', 'hpray_priv')));

  // Alice removes Charlie atomically with lastModeratedUid
  const kickBatch = writeBatch(aliceDb);
  kickBatch.delete(doc(aliceDb, 'homecells', 'hc_1', 'members', CHARLIE_UID));
  kickBatch.update(doc(aliceDb, 'homecells', 'hc_1'), {
    memberCount: increment(-1),
    lastModeratedUid: CHARLIE_UID,
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(kickBatch.commit());

  // Alice cannot delete her owner member doc while keeping the room alive
  await assertFails(deleteDoc(doc(aliceDb, 'homecells', 'hc_1', 'members', ALICE_UID)));

  // Alice deletes subcollections and then deletes remaining members + room atomically
  await assertSucceeds(deleteDoc(doc(aliceDb, 'homecells', 'hc_1', 'prayers', 'hpray_priv')));
  await assertSucceeds(deleteDoc(doc(aliceDb, 'homecells', 'hc_1', 'meetings', 'hcmt_1')));
  const delRoomBatch = writeBatch(aliceDb);
  delRoomBatch.delete(doc(aliceDb, 'homecells', 'hc_1', 'members', ALICE_UID));
  delRoomBatch.delete(doc(aliceDb, 'homecells', 'hc_1', 'members', BOB_UID));
  delRoomBatch.delete(doc(aliceDb, 'homecells', 'hc_1'));
  await assertSucceeds(delRoomBatch.commit());
});

// 7. Live Sessions and Video Rooms (+ Direct Call Privacy)
test('7. Live Sessions and Video Rooms: host batch create, spectator lock, and direct-call privacy', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const charlieDb = verifiedCtx(CHARLIE_UID).firestore();
  const adminDb = adminCtx().firestore();

  // Host starts live session + participant in one batch
  const liveBatch = writeBatch(aliceDb);
  liveBatch.set(doc(aliceDb, 'live_sessions', 'live_1'), {
    title: 'Evening Worship',
    hostId: ALICE_UID,
    hostName: 'Alice',
    hostInitials: 'AL',
    status: 'live',
    spectatorCount: 0,
    participantCount: 1,
    visibility: 'public',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  liveBatch.set(doc(aliceDb, 'live_sessions', 'live_1', 'participants', ALICE_UID), {
    sessionId: 'live_1',
    userId: ALICE_UID,
    displayName: 'Alice',
    initials: 'AL',
    role: 'host',
    camOn: true,
    micOn: true,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(liveBatch.commit());

  // Bob joins as spectator atomically
  const specBatch = writeBatch(bobDb);
  specBatch.set(doc(bobDb, 'live_sessions', 'live_1', 'participants', BOB_UID), {
    sessionId: 'live_1',
    userId: BOB_UID,
    displayName: 'Bob',
    initials: 'BO',
    role: 'spectator',
    camOn: false,
    micOn: false,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  specBatch.update(doc(bobDb, 'live_sessions', 'live_1'), {
    spectatorCount: increment(1),
    participantCount: 1,
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(specBatch.commit());

  // Spectator Bob CANNOT enable micOn/camOn or self-promote to participant
  await assertFails(
    updateDoc(doc(bobDb, 'live_sessions', 'live_1', 'participants', BOB_UID), {
      micOn: true,
      updatedAt: serverTimestamp(),
    })
  );
  await assertFails(
    updateDoc(doc(bobDb, 'live_sessions', 'live_1', 'participants', BOB_UID), {
      role: 'participant',
      updatedAt: serverTimestamp(),
    })
  );

  // Private direct call between Alice and Bob
  const callBatch = writeBatch(aliceDb);
  callBatch.set(doc(aliceDb, 'video_rooms', 'vcall_ab'), {
    name: 'Alice & Bob Call',
    roomType: 'direct_call',
    hostId: ALICE_UID,
    hostName: 'Alice',
    calleeId: BOB_UID,
    calleeName: 'Bob',
    status: 'active',
    participantCount: 1,
    visibility: 'private',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  callBatch.set(doc(aliceDb, 'video_rooms', 'vcall_ab', 'participants', ALICE_UID), {
    roomId: 'vcall_ab',
    userId: ALICE_UID,
    displayName: 'Alice',
    initials: 'AL',
    camOn: true,
    micOn: true,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(callBatch.commit());

  // Bob can read/join; Charlie AND Admin CANNOT read private direct call
  await assertSucceeds(getDoc(doc(bobDb, 'video_rooms', 'vcall_ab')));
  await assertFails(getDoc(doc(charlieDb, 'video_rooms', 'vcall_ab')));
  await assertFails(getDoc(doc(adminDb, 'video_rooms', 'vcall_ab')));
});

// 8. Paid and Unpaid Advertisements
test('8. Advertisements: unpaid ads cannot be published/listed/clicked; paid ads enforce atomic clicks', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const adminDb = adminCtx().firestore();

  // Client cannot create an immediately public or paid ad
  await assertFails(
    setDoc(doc(aliceDb, 'ads', 'ad_forged_pub'), {
      ownerId: ALICE_UID,
      ownerName: 'Alice',
      ownerInitials: 'AL',
      brandName: 'Grace Shop',
      headline: 'Free Public Spoof',
      body: 'Bypassing billing check',
      ctaLabel: 'Open',
      targetUrl: '/today',
      category: 'Event',
      format: 'square_1_1',
      theme: 'obsidian_cyan',
      planId: '1_week',
      durationWeeks: 1,
      priceZar: 150,
      billingStatus: 'paid',
      visibility: 'public',
      clicksCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Alice creates valid pending/unpaid ad
  await assertSucceeds(
    setDoc(doc(aliceDb, 'ads', 'ad_unpaid_1'), {
      ownerId: ALICE_UID,
      ownerName: 'Alice',
      ownerInitials: 'AL',
      brandName: 'Grace Shop',
      headline: 'Pending Campaign',
      body: 'Awaiting payment confirmation',
      ctaLabel: 'Open',
      targetUrl: '/today',
      category: 'Event',
      format: 'square_1_1',
      theme: 'obsidian_cyan',
      planId: '1_week',
      durationWeeks: 1,
      priceZar: 150,
      billingStatus: 'pending_payment',
      visibility: 'pending',
      clicksCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Alice cannot self-promote her pending ad to paid/public
  await assertFails(
    updateDoc(doc(aliceDb, 'ads', 'ad_unpaid_1'), {
      billingStatus: 'paid',
      visibility: 'public',
      updatedAt: serverTimestamp(),
    })
  );

  // Bob cannot read or click unpaid ad
  await assertFails(getDoc(doc(bobDb, 'ads', 'ad_unpaid_1')));
  await assertFails(
    setDoc(doc(bobDb, 'ads', 'ad_unpaid_1', 'clicks', BOB_UID), {
      userId: BOB_UID,
      createdAt: serverTimestamp(),
    })
  );

  // Unconstrained list without billingStatus == 'paid' is rejected by rules
  await assertFails(
    getDocs(query(collection(bobDb, 'ads'), where('visibility', '==', 'public'), orderBy('createdAt', 'desc')))
  );

  // Admin approves/marks ad paid
  await assertSucceeds(
    updateDoc(doc(adminDb, 'ads', 'ad_unpaid_1'), {
      billingStatus: 'paid',
      visibility: 'public',
      updatedAt: serverTimestamp(),
    })
  );

  // Bob lists paid public ads and clicks atomically
  await assertSucceeds(
    getDocs(
      query(
        collection(bobDb, 'ads'),
        where('visibility', '==', 'public'),
        where('billingStatus', '==', 'paid'),
        orderBy('createdAt', 'desc')
      )
    )
  );
  const clickBatch = writeBatch(bobDb);
  clickBatch.set(doc(bobDb, 'ads', 'ad_unpaid_1', 'clicks', BOB_UID), {
    userId: BOB_UID,
    createdAt: serverTimestamp(),
  });
  clickBatch.update(doc(bobDb, 'ads', 'ad_unpaid_1'), {
    clicksCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await assertSucceeds(clickBatch.commit());
});

// 9. Bible Studies and Trivia
test('9. Bible Studies and Trivia: author edit controls and client trivia score forgery prevention', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const adminDb = adminCtx().firestore();

  await assertSucceeds(
    setDoc(doc(aliceDb, 'bible_studies', 'study_1'), {
      authorId: ALICE_UID,
      authorName: 'Alice',
      authorInitials: 'AL',
      title: 'Psalm 23 Shepherd',
      passageRef: 'Psalms 23:1-6',
      book: 'Psalms',
      chapter: 23,
      category: 'Faith & Prayer',
      summary: 'Walking peacefully with the Good Shepherd.',
      questions: ['What brings you peace in Psalm 23?'],
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Bob cannot modify Alice's Bible study, but can post a discussion
  await assertFails(
    updateDoc(doc(bobDb, 'bible_studies', 'study_1'), {
      title: 'Hijacked',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(bobDb, 'bible_studies', 'study_1', 'discussions', 'disc_1'), {
      studyId: 'study_1',
      authorId: BOB_UID,
      authorName: 'Bob',
      authorInitials: 'BO',
      text: 'Verse 1 encourages me daily.',
      createdAt: serverTimestamp(),
    })
  );

  // Regular verified user CANNOT write to bible_trivia_scores (prevents score spoofing)
  await assertFails(
    setDoc(doc(bobDb, 'bible_trivia_scores', 'score_forged'), {
      userId: BOB_UID,
      userName: 'Bob',
      userInitials: 'BO',
      category: 'All',
      difficulty: 'Hard',
      score: 10,
      totalQuestions: 10,
      streakBest: 10,
      visibility: 'public',
      createdAt: serverTimestamp(),
    })
  );

  // Trusted admin write succeeds and Bob can read leaderboard
  await assertSucceeds(
    setDoc(doc(adminDb, 'bible_trivia_scores', 'score_verified_1'), {
      userId: BOB_UID,
      userName: 'Bob',
      userInitials: 'BO',
      category: 'All',
      difficulty: 'Hard',
      score: 8,
      totalQuestions: 10,
      streakBest: 5,
      visibility: 'public',
      createdAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    getDocs(
      query(
        collection(bobDb, 'bible_trivia_scores'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc')
      )
    )
  );
});

// 10. Storage Uploads and Restrictions
test('10. Storage Rules: enforces real paths only, DM participant & Homecell membership checks, MIME & size limits', async () => {
  const aliceStorage = verifiedCtx(ALICE_UID).storage();
  const bobStorage = verifiedCtx(BOB_UID).storage();
  const charlieStorage = verifiedCtx(CHARLIE_UID).storage();
  const unverifiedStorage = unverifiedCtx().storage();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'dm_threads', 'dm_ab'), {
      title: 'Bob',
      isGroup: false,
      createdBy: ALICE_UID,
      participantIds: [ALICE_UID, BOB_UID],
      participantNames: ['Alice', 'Bob'],
      lastMessageText: 'hi',
      lastMessageAtMs: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'homecells', 'hc_priv'), {
      name: 'Private Study',
      description: 'Private group fellowship.',
      studyTopic: 'John 1',
      leaderId: ALICE_UID,
      leaderName: 'Alice',
      ownerId: ALICE_UID,
      ownerName: 'Alice',
      visibility: 'private',
      maxParticipants: 20,
      nextMeetingAtMs: 0,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'homecells', 'hc_priv', 'members', ALICE_UID), {
      homecellId: 'hc_priv',
      userId: ALICE_UID,
      displayName: 'Alice',
      initials: 'AL',
      role: 'owner',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const tinyPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  // Unused /users and /vibes paths must be denied by default-deny
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `users/${ALICE_UID}/avatars/pic.png`), tinyPng, {
      contentType: 'image/png',
    })
  );
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `vibes/${ALICE_UID}/clip.mp4`), tinyPng, {
      contentType: 'video/mp4',
    })
  );

  // Unverified user denied on Homecell cover upload
  await assertFails(
    uploadBytes(storageRef(unverifiedStorage, `homecells/${UNVERIFIED_UID}/cover_1.png`), tinyPng, {
      contentType: 'image/png',
    })
  );

  // Homecell cover allows valid cover_*.png <= 5MB, blocks disallowed SVG/HTML MIME
  await assertSucceeds(
    uploadBytes(storageRef(aliceStorage, `homecells/${ALICE_UID}/cover_170000.png`), tinyPng, {
      contentType: 'image/png',
    })
  );
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `homecells/${ALICE_UID}/cover_170001.svg`), tinyPng, {
      contentType: 'image/svg+xml',
    })
  );

  // DM attachment allowed for participant Alice, readable by Bob, blocked for non-participant Charlie
  const dmPath = `dm_attachments/dm_ab/${ALICE_UID}/dmatt_170000_ab.png`;
  await assertSucceeds(
    uploadBytes(storageRef(aliceStorage, dmPath), tinyPng, { contentType: 'image/png' })
  );
  await assertSucceeds(getBytes(storageRef(bobStorage, dmPath)));
  await assertFails(getBytes(storageRef(charlieStorage, dmPath)));
  await assertFails(
    uploadBytes(
      storageRef(charlieStorage, `dm_attachments/dm_ab/${CHARLIE_UID}/dmatt_170001_cd.png`),
      tinyPng,
      { contentType: 'image/png' }
    )
  );
  // Disallow video/executable MIME in dm_attachments
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `dm_attachments/dm_ab/${ALICE_UID}/dmatt_bad.mp4`), tinyPng, {
      contentType: 'video/mp4',
    })
  );

  // Private Homecell media allowed for member Alice, blocked for non-member Charlie (both read and write)
  const hcMediaPath = `homecell_media/hc_priv/${ALICE_UID}/hcmedia_170000_a1.mp4`;
  await assertSucceeds(
    uploadBytes(storageRef(aliceStorage, hcMediaPath), tinyPng, { contentType: 'video/mp4' })
  );
  await assertSucceeds(getBytes(storageRef(aliceStorage, hcMediaPath)));
  await assertFails(getBytes(storageRef(charlieStorage, hcMediaPath)));
  await assertFails(
    uploadBytes(
      storageRef(charlieStorage, `homecell_media/hc_priv/${CHARLIE_UID}/hcmedia_bad.png`),
      tinyPng,
      { contentType: 'image/png' }
    )
  );
  await assertSucceeds(deleteObject(storageRef(aliceStorage, hcMediaPath)));
});

// 11. Admin Authorization Matrix: /admins/{uid}, admin custom claim, and Founder email fallback
test('11. Admin Authorization: /admins/{uid} doc, token.admin claim, and verified Founder email fallback', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const docAdminDb = docAdminCtx().firestore();
  const claimAdminDb = claimAdminCtx().firestore();
  const founderDb = adminCtx().firestore();
  const unverifiedDocAdminDb = unverifiedCtx(DOC_ADMIN_UID, 'docadmin@vibelife.test').firestore();
  const unverifiedClaimAdminDb = unverifiedCtx(CLAIM_ADMIN_UID, 'claimadmin@vibelife.test', {
    admin: true,
  }).firestore();
  const unverifiedFounderDb = unverifiedCtx(ADMIN_UID, ADMIN_EMAIL).firestore();

  // Seed synthetic /admins/{DOC_ADMIN_UID}, target user doc, and unpaid ad (rules bypassed)
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', DOC_ADMIN_UID), {
      role: 'admin',
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'users', ALICE_UID), {
      uid: ALICE_UID,
      displayName: 'Alice Grace',
      email: 'alice@vibelife.test',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'ads', 'ad_admin_matrix'), {
      ownerId: ALICE_UID,
      ownerName: 'Alice Grace',
      ownerInitials: 'AG',
      brandName: 'Grace Shop',
      headline: 'Pending Ad',
      body: 'Awaiting admin approval',
      ctaLabel: 'Open',
      targetUrl: '/today',
      category: 'Event',
      format: 'square_1_1',
      theme: 'obsidian_cyan',
      planId: '1_week',
      durationWeeks: 1,
      priceZar: 150,
      billingStatus: 'pending_payment',
      visibility: 'pending',
      clicksCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // 11a. Verified admin via /admins/{uid} document succeeds
  await assertSucceeds(getDoc(doc(docAdminDb, 'admins', DOC_ADMIN_UID)));
  await assertSucceeds(getDocs(collection(docAdminDb, 'users')));
  await assertSucceeds(
    updateDoc(doc(docAdminDb, 'ads', 'ad_admin_matrix'), {
      billingStatus: 'paid',
      visibility: 'public',
      updatedAt: serverTimestamp(),
    })
  );
  await assertSucceeds(
    setDoc(doc(docAdminDb, 'bible_trivia_scores', 'score_doc_admin'), {
      userId: ALICE_UID,
      userName: 'Alice Grace',
      userInitials: 'AG',
      category: 'All',
      difficulty: 'Hard',
      score: 9,
      totalQuestions: 10,
      streakBest: 6,
      visibility: 'public',
      createdAt: serverTimestamp(),
    })
  );

  // 11b. Verified admin via request.auth.token.admin == true succeeds
  await assertSucceeds(getDocs(collection(claimAdminDb, 'users')));
  await assertSucceeds(getDoc(doc(claimAdminDb, 'users', ALICE_UID)));
  await assertSucceeds(
    setDoc(doc(claimAdminDb, 'bible_trivia_scores', 'score_claim_admin'), {
      userId: ALICE_UID,
      userName: 'Alice Grace',
      userInitials: 'AG',
      category: 'All',
      difficulty: 'Medium',
      score: 7,
      totalQuestions: 10,
      streakBest: 4,
      visibility: 'public',
      createdAt: serverTimestamp(),
    })
  );

  // 11c. Verified Founder email fallback succeeds
  await assertSucceeds(getDocs(collection(founderDb, 'users')));
  await assertSucceeds(getDoc(doc(founderDb, 'users', ALICE_UID)));

  // 11d. Unverified accounts CANNOT gain admin access via ANY mechanism
  await assertFails(getDocs(collection(unverifiedDocAdminDb, 'users')));
  await assertFails(getDocs(collection(unverifiedClaimAdminDb, 'users')));
  await assertFails(getDocs(collection(unverifiedFounderDb, 'users')));
  await assertFails(
    setDoc(doc(unverifiedFounderDb, 'bible_trivia_scores', 'score_unverified_founder'), {
      userId: ALICE_UID,
      userName: 'Alice Grace',
      userInitials: 'AG',
      category: 'All',
      difficulty: 'Easy',
      score: 10,
      totalQuestions: 10,
      streakBest: 10,
      visibility: 'public',
      createdAt: serverTimestamp(),
    })
  );

  // 11e. Normal verified user is denied all admin privileges
  await assertFails(getDocs(collection(aliceDb, 'users')));
  await assertFails(deleteDoc(doc(aliceDb, 'users', ALICE_UID)));
  await assertFails(
    setDoc(doc(aliceDb, 'bible_trivia_scores', 'score_normal_user'), {
      userId: ALICE_UID,
      userName: 'Alice Grace',
      userInitials: 'AG',
      category: 'All',
      difficulty: 'Hard',
      score: 10,
      totalQuestions: 10,
      streakBest: 10,
      visibility: 'public',
      createdAt: serverTimestamp(),
    })
  );
});

// 12. /admins/{uid} Collection Isolation & Immutability
test('12. /admins/{uid} isolation: no cross-user read, no list, and no client create/update/delete', async () => {
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const bobDb = verifiedCtx(BOB_UID).firestore();
  const docAdminDb = docAdminCtx().firestore();
  const claimAdminDb = claimAdminCtx().firestore();
  const founderDb = adminCtx().firestore();
  const anonDb = anonCtx().firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'admins', DOC_ADMIN_UID), {
      role: 'admin',
      createdAt: serverTimestamp(),
    });
  });

  // Unauthenticated cannot read, list, or write /admins
  await assertFails(getDoc(doc(anonDb, 'admins', DOC_ADMIN_UID)));
  await assertFails(getDocs(collection(anonDb, 'admins')));
  await assertFails(setDoc(doc(anonDb, 'admins', 'anon_admin'), { role: 'admin' }));

  // Normal user cannot read another user's admin document (even if it exists)
  await assertFails(getDoc(doc(aliceDb, 'admins', DOC_ADMIN_UID)));
  await assertFails(getDoc(doc(bobDb, 'admins', DOC_ADMIN_UID)));

  // Even verified admins cannot read ANOTHER user's /admins/{uid} doc (strict self-get only)
  await assertFails(getDoc(doc(claimAdminDb, 'admins', DOC_ADMIN_UID)));
  await assertFails(getDoc(doc(founderDb, 'admins', DOC_ADMIN_UID)));

  // Normal user and admins CANNOT list /admins
  await assertFails(getDocs(collection(aliceDb, 'admins')));
  await assertFails(getDocs(collection(docAdminDb, 'admins')));
  await assertFails(getDocs(collection(claimAdminDb, 'admins')));
  await assertFails(getDocs(collection(founderDb, 'admins')));

  // Normal user and admins CANNOT create, update, or delete /admins docs (no self-escalation)
  await assertFails(setDoc(doc(aliceDb, 'admins', ALICE_UID), { role: 'admin' }));
  await assertFails(updateDoc(doc(docAdminDb, 'admins', DOC_ADMIN_UID), { role: 'superadmin' }));
  await assertFails(deleteDoc(doc(docAdminDb, 'admins', DOC_ADMIN_UID)));
  await assertFails(setDoc(doc(claimAdminDb, 'admins', BOB_UID), { role: 'admin' }));
  await assertFails(deleteDoc(doc(founderDb, 'admins', DOC_ADMIN_UID)));
});

// 13. Firestore Default-Deny & Unauthenticated Access Denial
test('13. Default-Deny & Unauthenticated Denial: unknown Firestore paths and private collections blocked', async () => {
  const anonDb = anonCtx().firestore();
  const aliceDb = verifiedCtx(ALICE_UID).firestore();
  const founderDb = adminCtx().firestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'unknown_collection', 'doc_1'), { secret: 'hidden' });
    await setDoc(doc(db, 'posts', 'post_pub_anon', 'unknown_sub', 'sub_1'), { secret: 'hidden' });
    await setDoc(doc(db, 'posts', 'post_pub_anon'), {
      authorId: ALICE_UID,
      authorName: 'Alice',
      authorInitials: 'AL',
      verified: false,
      text: 'Hello',
      likesCount: 0,
      commentsCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Unknown top-level and nested paths denied for anon, normal user, AND admin
  for (const db of [anonDb, aliceDb, founderDb]) {
    await assertFails(getDoc(doc(db, 'unknown_collection', 'doc_1')));
    await assertFails(getDocs(collection(db, 'unknown_collection')));
    await assertFails(setDoc(doc(db, 'unknown_collection', 'doc_new'), { test: true }));
    await assertFails(updateDoc(doc(db, 'unknown_collection', 'doc_1'), { secret: 'changed' }));
    await assertFails(deleteDoc(doc(db, 'unknown_collection', 'doc_1')));
    await assertFails(getDoc(doc(db, 'posts', 'post_pub_anon', 'unknown_sub', 'sub_1')));
    await assertFails(setDoc(doc(db, 'posts', 'post_pub_anon', 'unknown_sub', 'sub_2'), { x: 1 }));
  }

  // Unauthenticated access denied across core Firestore collections
  await assertFails(getDoc(doc(anonDb, 'users', ALICE_UID)));
  await assertFails(getDocs(collection(anonDb, 'users')));
  await assertFails(getDoc(doc(anonDb, 'public_profiles', ALICE_UID)));
  await assertFails(getDoc(doc(anonDb, 'posts', 'post_pub_anon')));
  await assertFails(getDocs(collection(anonDb, 'posts')));
  await assertFails(getDocs(collection(anonDb, 'ads')));
  await assertFails(getDocs(collection(anonDb, 'dm_threads')));
  await assertFails(getDocs(collection(anonDb, 'homecells')));
  await assertFails(getDocs(collection(anonDb, 'bible_trivia_scores')));
  await assertFails(
    setDoc(doc(anonDb, 'posts', 'post_anon_write'), {
      authorId: 'anon',
      authorName: 'Anon',
      authorInitials: 'AN',
      verified: false,
      text: 'Blocked',
      likesCount: 0,
      commentsCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

// 14. Storage Admin Authorization, Unauthenticated Denial, Size/Traversal & Default-Deny
test('14. Storage Authorization Matrix: admin doc/claim, unauthenticated denial, size caps, and path hardening', async () => {
  const anonStorage = anonCtx().storage();
  const aliceStorage = verifiedCtx(ALICE_UID).storage();
  const bobStorage = verifiedCtx(BOB_UID).storage();
  const docAdminStorage = docAdminCtx().storage();
  const claimAdminStorage = claimAdminCtx().storage();
  const founderStorage = adminCtx().storage();
  const unverifiedDocAdminStorage = unverifiedCtx(DOC_ADMIN_UID, 'docadmin@vibelife.test').storage();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins', DOC_ADMIN_UID), {
      role: 'admin',
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'homecells', 'hc_admin_test'), {
      name: 'Admin Check Study',
      description: 'Private study for Storage admin rule tests.',
      studyTopic: 'Psalms 1',
      leaderId: ALICE_UID,
      leaderName: 'Alice',
      ownerId: ALICE_UID,
      ownerName: 'Alice',
      visibility: 'private',
      maxParticipants: 15,
      nextMeetingAtMs: 0,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'homecells', 'hc_admin_test', 'members', ALICE_UID), {
      homecellId: 'hc_admin_test',
      userId: ALICE_UID,
      displayName: 'Alice',
      initials: 'AL',
      role: 'owner',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'dm_threads', 'dm_storage_priv'), {
      title: 'Bob',
      isGroup: false,
      createdBy: ALICE_UID,
      participantIds: [ALICE_UID, BOB_UID],
      participantNames: ['Alice', 'Bob'],
      lastMessageText: 'hi',
      lastMessageAtMs: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const tinyPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const coverPath = `homecells/${ALICE_UID}/cover_admin_1.png`;
  const hcMediaPath = `homecell_media/hc_admin_test/${ALICE_UID}/hcmedia_admin_1.png`;
  const dmPath = `dm_attachments/dm_storage_priv/${ALICE_UID}/dmatt_admin_1.png`;

  await assertSucceeds(
    uploadBytes(storageRef(aliceStorage, coverPath), tinyPng, { contentType: 'image/png' })
  );
  await assertSucceeds(
    uploadBytes(storageRef(aliceStorage, hcMediaPath), tinyPng, { contentType: 'image/png' })
  );
  await assertSucceeds(
    uploadBytes(storageRef(aliceStorage, dmPath), tinyPng, { contentType: 'image/png' })
  );

  // Unauthenticated denied on read/write/delete and unknown paths
  await assertFails(getBytes(storageRef(anonStorage, coverPath)));
  await assertFails(getBytes(storageRef(anonStorage, hcMediaPath)));
  await assertFails(getBytes(storageRef(anonStorage, dmPath)));
  await assertFails(
    uploadBytes(storageRef(anonStorage, `homecells/anon/cover_1.png`), tinyPng, {
      contentType: 'image/png',
    })
  );
  await assertFails(deleteObject(storageRef(anonStorage, coverPath)));
  await assertFails(
    uploadBytes(storageRef(anonStorage, 'unknown_root/file.png'), tinyPng, {
      contentType: 'image/png',
    })
  );

  // Default-deny unknown Storage path for normal user and admin too
  await assertFails(
    uploadBytes(storageRef(aliceStorage, 'unknown_root/file.png'), tinyPng, {
      contentType: 'image/png',
    })
  );
  await assertFails(
    uploadBytes(storageRef(founderStorage, 'unknown_root/file.png'), tinyPng, {
      contentType: 'image/png',
    })
  );

  // Normal non-owner user cannot read or delete Alice's cover or private Homecell media
  await assertFails(getBytes(storageRef(bobStorage, coverPath)));
  await assertFails(deleteObject(storageRef(bobStorage, coverPath)));
  await assertFails(getBytes(storageRef(bobStorage, hcMediaPath)));
  await assertFails(deleteObject(storageRef(bobStorage, hcMediaPath)));

  // Unverified admin doc holder denied
  await assertFails(getBytes(storageRef(unverifiedDocAdminStorage, coverPath)));

  // Admin via /admins/{uid}, admin custom claim, and Founder fallback can read private cover & Homecell media
  await assertSucceeds(getBytes(storageRef(docAdminStorage, coverPath)));
  await assertSucceeds(getBytes(storageRef(claimAdminStorage, coverPath)));
  await assertSucceeds(getBytes(storageRef(founderStorage, coverPath)));
  await assertSucceeds(getBytes(storageRef(docAdminStorage, hcMediaPath)));
  await assertSucceeds(getBytes(storageRef(claimAdminStorage, hcMediaPath)));

  // Even non-participant admins CANNOT read private DM attachments
  await assertFails(getBytes(storageRef(docAdminStorage, dmPath)));
  await assertFails(getBytes(storageRef(claimAdminStorage, dmPath)));
  await assertFails(getBytes(storageRef(founderStorage, dmPath)));

  // Filename prefix, traversal, and size limits (>5 MiB image) enforced
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `homecells/${ALICE_UID}/wrongprefix_1.png`), tinyPng, {
      contentType: 'image/png',
    })
  );
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `homecells/${ALICE_UID}/cover_a..b.png`), tinyPng, {
      contentType: 'image/png',
    })
  );
  const oversizedImage = new Uint8Array(5 * 1024 * 1024 + 1);
  await assertFails(
    uploadBytes(storageRef(aliceStorage, `homecells/${ALICE_UID}/cover_big.png`), oversizedImage, {
      contentType: 'image/png',
    })
  );

  // Admin via /admins/{uid} can delete cover; admin via custom claim can delete Homecell media
  await assertSucceeds(deleteObject(storageRef(docAdminStorage, coverPath)));
  await assertSucceeds(deleteObject(storageRef(claimAdminStorage, hcMediaPath)));
});
