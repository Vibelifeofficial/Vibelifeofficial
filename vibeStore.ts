import { updateProfile, type User } from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineOrUnavailableError,
  isVerifiedFirebaseUser,
  OperationType,
  storage,
} from './firebase';
import { apiUrl } from './apiBase';
import {
  getInitials,
  makeFriendshipId,
  makeSafeId,
  REACTION_OPTIONS,
  VIBE_LIMITS,
  type FriendshipStatus,
  type LiveParticipantRole,
  type ReactionSummary,
  type ReactionType,
  type VibeAd,
  type VibeAdBillingStatus,
  type VibeAdFormat,
  type VibeAdPlanId,
  type VibeAdTheme,
  type VibeChatMessage,
  type VibeComment,
  type VibeDirectMessage,
  type VibeDirectMessageThread,
  type VibeFriendship,
  type VibeLiveMessage,
  type VibeLiveParticipant,
  type VibeLiveSession,
  type VibeNotification,
  type VibeNotificationTarget,
  type VibeNotificationType,
  type VibePage,
  type VibePost,
  type VibePublicProfile,
  type VibeStatus,
  type VibeVideoRoom,
  type VibeVideoRoomMessage,
  type VibeVideoRoomParticipant,
  type BibleCommunityStudy,
  type BibleHighlightColor,
  type BibleNoteRecord,
  type BibleProgressRecord,
  type BibleStudyDiscussionComment,
  type BibleTriviaCategory,
  type BibleTriviaDifficulty,
  type BibleTriviaQuestion,
  type BibleTriviaScoreRecord,
  type HomecellDiscussionCategory,
  type HomecellDiscussionPost,
  type HomecellJoinRequest,
  type HomecellMeeting,
  type HomecellMeetingMode,
  type HomecellMember,
  type HomecellPrayerCategory,
  type HomecellPrayerComment,
  type HomecellPrayerRequest,
  type HomecellRole,
  type HomecellRoom,
  type HomecellVisibility,
} from '../types/vibe';

export interface PrivacyAlertRecord {
  id: string;
  userId: string;
  surface: 'post' | 'status' | 'comment' | 'chat' | 'page' | 'live' | 'audit';
  categories: string;
  actionTaken: 'blocked' | 'redacted' | 'flagged';
  summary: string;
  createdAtMs: number;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function handleSnapshotError(
  error: unknown,
  operationType: OperationType,
  path: string
): void {
  if (isFirestoreOfflineOrUnavailableError(error)) {
    return;
  }
  handleFirestoreError(error, operationType, path);
}

function isMissingIndexError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code =
    'code' in error ? String((error as { code?: unknown }).code || '').toLowerCase() : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message || '').toLowerCase() : '';
  return (
    code === 'failed-precondition' ||
    code === 'firestore/failed-precondition' ||
    message.includes('requires an index')
  );
}

const warnedMissingIndexPaths = new Set<string>();

function warnMissingIndexOnce(path: string, detail?: string): void {
  const key = detail ? `${path}:${detail}` : path;
  if (warnedMissingIndexPaths.has(key)) return;
  warnedMissingIndexPaths.add(key);
  console.warn(
    `[Firestore] Composite index missing for "${path}"${detail ? ` (${detail})` : ''}. ` +
      'Using fallback behavior. Deploy indexes with: firebase deploy --only firestore:indexes'
  );
}

function subscribeWithIndexFallback(
  primaryQuery: Query<DocumentData>,
  fallbackQuery: Query<DocumentData> | null,
  onSnapshotData: (snapshot: QuerySnapshot<DocumentData>) => void,
  path: string,
  detail?: string,
  onMissingIndexNoFallback?: () => void
): () => void {
  let active = true;
  let activeUnsub: (() => void) | null = null;

  const startFallback = () => {
    if (!active) return;
    warnMissingIndexOnce(path, detail);
    if (!fallbackQuery) {
      onMissingIndexNoFallback?.();
      return;
    }
    activeUnsub = onSnapshot(
      fallbackQuery,
      (snapshot) => {
        if (active) onSnapshotData(snapshot);
      },
      (error) => {
        if (isMissingIndexError(error)) {
          onMissingIndexNoFallback?.();
          return;
        }
        handleSnapshotError(error, OperationType.LIST, path);
      }
    );
  };

  activeUnsub = onSnapshot(
    primaryQuery,
    (snapshot) => {
      if (active) onSnapshotData(snapshot);
    },
    (error) => {
      if (isMissingIndexError(error)) {
        activeUnsub?.();
        activeUnsub = null;
        startFallback();
        return;
      }
      handleSnapshotError(error, OperationType.LIST, path);
    }
  );

  return () => {
    active = false;
    activeUnsub?.();
    activeUnsub = null;
  };
}

export async function syncPrivateUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Vibe Member').slice(0, 80);
    const email = (user.email || '').slice(0, 160);
    const photoURL = (user.photoURL || '').slice(0, 500);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          uid: user.uid,
          displayName,
          email,
          ...(photoURL ? { photoURL } : {}),
          createdAt: snap.data().createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function makeDefaultHandle(displayName: string, uid: string): string {
  const base = displayName
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
  return (base || `vibe_${uid.slice(0, 6)}`).slice(0, VIBE_LIMITS.PUBLIC_HANDLE_MAX);
}

export async function syncPublicProfile(user: User): Promise<void> {
  const path = `public_profiles/${user.uid}`;
  try {
    const ref = doc(db, 'public_profiles', user.uid);
    const snap = await getDoc(ref);
    const rawName = (user.displayName || '').trim() || 'Vibe Member';
    const displayName = rawName.slice(0, VIBE_LIMITS.PUBLIC_DISPLAY_NAME_MAX);
    const initials = (getInitials(displayName) || 'VB').slice(0, VIBE_LIMITS.INITIALS_MAX);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        handle: makeDefaultHandle(displayName, user.uid),
        initials,
        visibility: 'public',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      const nextDisplayName = (String(existing.displayName || '').trim() || displayName).slice(
        0,
        VIBE_LIMITS.PUBLIC_DISPLAY_NAME_MAX
      );
      const nextHandle = (String(existing.handle || '').trim() || makeDefaultHandle(nextDisplayName, user.uid)).slice(
        0,
        VIBE_LIMITS.PUBLIC_HANDLE_MAX
      );
      await updateDoc(ref, {
        displayName: nextDisplayName,
        handle: nextHandle,
        initials: (getInitials(nextDisplayName) || initials).slice(0, VIBE_LIMITS.INITIALS_MAX),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMyPublicProfile(
  userId: string,
  input: { displayName: string; handle: string; city?: string; bio?: string },
  authUser?: User | null
): Promise<void> {
  const path = `public_profiles/${userId}`;
  const displayName = (input.displayName.trim() || 'Vibe Member').slice(
    0,
    VIBE_LIMITS.PUBLIC_DISPLAY_NAME_MAX
  );
  const cleanHandle = input.handle
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, VIBE_LIMITS.PUBLIC_HANDLE_MAX);
  const handle = cleanHandle || makeDefaultHandle(displayName, userId);
  const city = (input.city || '').trim().slice(0, VIBE_LIMITS.PUBLIC_CITY_MAX);
  const bio = (input.bio || '').trim().slice(0, VIBE_LIMITS.PUBLIC_BIO_MAX);
  const initials = getInitials(displayName).slice(0, VIBE_LIMITS.INITIALS_MAX);

  try {
    await updateDoc(doc(db, 'public_profiles', userId), {
      displayName,
      handle,
      initials,
      city,
      bio,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const targetAuthUser =
    authUser ?? (auth.currentUser && auth.currentUser.uid === userId ? auth.currentUser : null);

  if (targetAuthUser) {
    try {
      await updateProfile(targetAuthUser, { displayName });
    } catch {
      // Non-fatal if Firebase Auth token refresh is pending
    }
  }

  try {
    const privateRef = doc(db, 'users', userId);
    const privateSnap = await getDoc(privateRef);
    if (privateSnap.exists()) {
      await updateDoc(privateRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    } else if (targetAuthUser) {
      await syncPrivateUserProfile(targetAuthUser);
    }
  } catch {
    // Non-fatal if private user profile sync is unavailable offline
  }
}

export function subscribePublicProfiles(
  onData: (items: VibePublicProfile[]) => void
): () => void {
  const path = 'public_profiles';
  const q = query(collection(db, path), where('visibility', '==', 'public'), limit(120));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: VibePublicProfile[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            displayName: String(data.displayName || 'Vibe Member'),
            handle: String(data.handle || d.id.slice(0, 10)),
            initials: String(data.initials || 'VB'),
            city: typeof data.city === 'string' && data.city ? data.city : undefined,
            bio: typeof data.bio === 'string' && data.bio ? data.bio : undefined,
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      onData(items);
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );
}

export function subscribeAcceptedFriendships(
  userId: string,
  onData: (items: VibeFriendship[]) => void
): () => void {
  const path = 'friendships';
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  const mapA = new Map<string, VibeFriendship>();
  const mapB = new Map<string, VibeFriendship>();

  const mapDoc = (d: { id: string; data: () => Record<string, unknown> }): VibeFriendship => {
    const data = d.data();
    return {
      id: d.id,
      userA: String(data.userA || ''),
      userB: String(data.userB || ''),
      requestedBy: String(data.requestedBy || ''),
      status: (data.status as FriendshipStatus) || 'accepted',
      createdAtMs: toMillis(data.createdAt),
    };
  };

  const emit = () => {
    const merged = new Map<string, VibeFriendship>();
    mapA.forEach((v, k) => merged.set(k, v));
    mapB.forEach((v, k) => merged.set(k, v));
    onData(Array.from(merged.values()));
  };

  const unsubA = onSnapshot(
    query(
      collection(db, path),
      where('userA', '==', cleanUid),
      where('status', '==', 'accepted'),
      limit(120)
    ),
    (snapshot) => {
      mapA.clear();
      for (const d of snapshot.docs) {
        mapA.set(d.id, mapDoc(d));
      }
      emit();
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );

  const unsubB = onSnapshot(
    query(
      collection(db, path),
      where('userB', '==', cleanUid),
      where('status', '==', 'accepted'),
      limit(120)
    ),
    (snapshot) => {
      mapB.clear();
      for (const d of snapshot.docs) {
        mapB.set(d.id, mapDoc(d));
      }
      emit();
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );

  return () => {
    unsubA();
    unsubB();
  };
}

export function subscribeMyFriendships(
  userId: string,
  onData: (items: VibeFriendship[]) => void
): () => void {
  const path = 'friendships';
  const mapA = new Map<string, VibeFriendship>();
  const mapB = new Map<string, VibeFriendship>();

  const emit = () => {
    const merged = new Map<string, VibeFriendship>();
    mapA.forEach((v, k) => merged.set(k, v));
    mapB.forEach((v, k) => merged.set(k, v));
    onData(Array.from(merged.values()));
  };

  const unsubA = onSnapshot(
    query(collection(db, path), where('userA', '==', userId), limit(120)),
    (snapshot) => {
      mapA.clear();
      for (const d of snapshot.docs) {
        const data = d.data();
        mapA.set(d.id, {
          id: d.id,
          userA: String(data.userA || ''),
          userB: String(data.userB || ''),
          requestedBy: String(data.requestedBy || ''),
          status: (data.status as FriendshipStatus) || 'pending',
          createdAtMs: toMillis(data.createdAt),
        });
      }
      emit();
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );

  const unsubB = onSnapshot(
    query(collection(db, path), where('userB', '==', userId), limit(120)),
    (snapshot) => {
      mapB.clear();
      for (const d of snapshot.docs) {
        const data = d.data();
        mapB.set(d.id, {
          id: d.id,
          userA: String(data.userA || ''),
          userB: String(data.userB || ''),
          requestedBy: String(data.requestedBy || ''),
          status: (data.status as FriendshipStatus) || 'pending',
          createdAtMs: toMillis(data.createdAt),
        });
      }
      emit();
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );

  return () => {
    unsubA();
    unsubB();
  };
}

export async function sendFriendRequest(
  fromUid: string,
  toUid: string,
  fromActor?: User
): Promise<void> {
  if (!fromUid || !toUid || fromUid === toUid) return;
  const pairId = makeFriendshipId(fromUid, toUid);
  const [userA, userB] = fromUid < toUid ? [fromUid, toUid] : [toUid, fromUid];
  const path = `friendships/${pairId}`;
  try {
    await setDoc(doc(db, 'friendships', pairId), {
      userA,
      userB,
      requestedBy: fromUid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (fromActor) {
      await createUserNotification(toUid, fromActor, {
        type: 'friend_request',
        targetCollection: 'friendships',
        targetId: pairId,
        message: 'sent you a friend request.',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function acceptFriendRequest(
  pairId: string,
  meta?: { acceptorUser: User; requesterUid: string }
): Promise<void> {
  const path = `friendships/${pairId}`;
  try {
    await updateDoc(doc(db, 'friendships', pairId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    if (meta) {
      await createUserNotification(meta.requesterUid, meta.acceptorUser, {
        type: 'friend_accept',
        targetCollection: 'friendships',
        targetId: pairId,
        message: 'accepted your friend request.',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeFriendship(pairId: string): Promise<void> {
  const path = `friendships/${pairId}`;
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserNotifications(
  userId: string,
  onData: (items: VibeNotification[]) => void
): () => void {
  const path = `users/${userId}/notifications`;
  const primaryQuery = query(
    collection(db, 'users', userId, 'notifications'),
    where('recipientId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  const fallbackQuery = query(
    collection(db, 'users', userId, 'notifications'),
    where('recipientId', '==', userId),
    limit(100)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeNotification[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            recipientId: String(data.recipientId || userId),
            actorId: String(data.actorId || ''),
            actorName: String(data.actorName || 'Member'),
            type: (data.type as VibeNotificationType) || 'reaction',
            reactionEmoji:
              typeof data.reactionEmoji === 'string' && data.reactionEmoji
                ? data.reactionEmoji
                : undefined,
            targetCollection:
              (data.targetCollection as VibeNotificationTarget) || 'posts',
            targetId: String(data.targetId || ''),
            message: String(data.message || ''),
            read: Boolean(data.read),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'recipientId+createdAt'
  );
}

export async function createUserNotification(
  recipientId: string,
  actorUser: User,
  input: {
    type: Exclude<VibeNotificationType, 'new_post'>;
    reactionEmoji?: string;
    targetCollection: VibeNotificationTarget;
    targetId: string;
    message: string;
  }
): Promise<void> {
  if (
    !recipientId ||
    recipientId === actorUser.uid ||
    recipientId.startsWith('starter_') ||
    !VIBE_LIMITS.ID_PATTERN.test(recipientId) ||
    !VIBE_LIMITS.ID_PATTERN.test(input.targetId)
  ) {
    return;
  }
  const notificationId = makeSafeId('notif');
  const actorName = (
    (actorUser.displayName || '').trim() ||
    actorUser.email?.split('@')[0] ||
    'Vibe Member'
  ).slice(0, VIBE_LIMITS.NOTIF_ACTOR_NAME_MAX);
  const message = input.message.trim().slice(0, VIBE_LIMITS.NOTIF_MSG_MAX);
  if (!message) return;

  try {
    await setDoc(doc(db, 'users', recipientId, 'notifications', notificationId), {
      recipientId,
      actorId: actorUser.uid,
      actorName,
      type: input.type,
      ...(input.reactionEmoji
        ? { reactionEmoji: input.reactionEmoji.slice(0, VIBE_LIMITS.NOTIF_EMOJI_MAX) }
        : {}),
      targetCollection: input.targetCollection,
      targetId: input.targetId,
      message,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Do not block primary social action if recipient hasn't initialized their profile vault yet
    console.warn('Notification delivery skipped:', err);
  }
}

export async function markNotificationRead(
  userId: string,
  notificationId: string
): Promise<void> {
  const path = `users/${userId}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'notifications', notificationId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(
  userId: string,
  unreadIds: string[]
): Promise<void> {
  if (unreadIds.length === 0) return;
  const path = `users/${userId}/notifications`;
  try {
    const batch = writeBatch(db);
    for (const id of unreadIds.slice(0, 100)) {
      batch.update(doc(db, 'users', userId, 'notifications', id), { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserNotification(
  userId: string,
  notificationId: string
): Promise<void> {
  const path = `users/${userId}/notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePublicStatuses(onData: (items: VibeStatus[]) => void): () => void {
  const path = 'statuses';
  const q = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    where('expiresAt', '>', Timestamp.fromMillis(Date.now() + 60_000)),
    orderBy('expiresAt', 'desc'),
    limit(80)
  );
  // Firestore rules require both visibility == 'public' and expiresAt > request.time,
  // so no single-field fallback query is permitted; surface an empty list until the
  // composite index (visibility ASC, expiresAt DESC) is deployed.
  return subscribeWithIndexFallback(
    q,
    null,
    (snapshot) => {
      const now = Date.now();
      const items: VibeStatus[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            text: String(data.text || ''),
            mediaUrl: typeof data.mediaUrl === 'string' && data.mediaUrl ? data.mediaUrl : undefined,
            mediaType:
              data.mediaType === 'image' || data.mediaType === 'video' ? data.mediaType : undefined,
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
            expiresAtMs: toMillis(data.expiresAt),
          };
        })
        .filter((s) => s.expiresAtMs > now)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'visibility+expiresAt',
    () => onData([])
  );
}

export function subscribePublicPosts(
  onData: (items: VibePost[]) => void,
  maxPosts = 50
): () => void {
  const path = 'posts';
  const boundedLimit = Math.max(10, Math.min(maxPosts, 300));
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(boundedLimit)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(Math.min(Math.max(boundedLimit * 2, 100), 300))
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibePost[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const scheduledAtMs = data.scheduledAt ? toMillis(data.scheduledAt) : undefined;
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            verified: Boolean(data.verified),
            text: String(data.text || ''),
            imageData: typeof data.imageData === 'string' && data.imageData ? data.imageData : undefined,
            likesCount: Number(data.likesCount || 0),
            commentsCount: Number(data.commentsCount || 0),
            visibility: 'public' as const,
            scheduledAtMs,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort(
          (a, b) =>
            Math.max(b.scheduledAtMs || 0, b.createdAtMs) -
            Math.max(a.scheduledAtMs || 0, a.createdAtMs)
        )
        .slice(0, boundedLimit);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export function subscribeUserScheduledPosts(
  userId: string,
  onData: (items: VibePost[]) => void
): () => void {
  const path = 'posts';
  const primaryQuery = query(
    collection(db, path),
    where('authorId', '==', userId),
    where('visibility', '==', 'scheduled'),
    orderBy('scheduledAt', 'asc'),
    limit(60)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('authorId', '==', userId),
    limit(120)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibePost[] = snapshot.docs
        .filter((d) => d.data().visibility === 'scheduled')
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            authorId: String(data.authorId || userId),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            verified: Boolean(data.verified),
            text: String(data.text || ''),
            imageData: typeof data.imageData === 'string' && data.imageData ? data.imageData : undefined,
            likesCount: Number(data.likesCount || 0),
            commentsCount: Number(data.commentsCount || 0),
            visibility: 'scheduled' as const,
            scheduledAtMs: data.scheduledAt ? toMillis(data.scheduledAt) : toMillis(data.createdAt),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => (a.scheduledAtMs || 0) - (b.scheduledAtMs || 0));
      onData(items);
    },
    path,
    'authorId+visibility+scheduledAt',
    () => onData([])
  );
}

export function subscribeLiveSessions(
  onData: (items: VibeLiveSession[]) => void
): () => void {
  const path = 'live_sessions';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(60)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeLiveSession[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Live Broadcast'),
            topic: typeof data.topic === 'string' && data.topic ? data.topic : undefined,
            hostId: String(data.hostId || ''),
            hostName: String(data.hostName || 'Host'),
            hostInitials: String(data.hostInitials || 'VB'),
            status: (data.status as 'live' | 'ended') || 'live',
            spectatorCount: Number(data.spectatorCount || 0),
            participantCount: Number(data.participantCount || 1),
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .filter((s) => s.status === 'live')
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export function subscribeLiveSessionParticipants(
  sessionId: string,
  onData: (items: VibeLiveParticipant[]) => void
): () => void {
  const path = `live_sessions/${sessionId}/participants`;
  const primaryQuery = query(
    collection(db, 'live_sessions', sessionId, 'participants'),
    where('sessionId', '==', sessionId),
    orderBy('joinedAt', 'asc'),
    limit(150)
  );
  const fallbackQuery = query(
    collection(db, 'live_sessions', sessionId, 'participants'),
    where('sessionId', '==', sessionId),
    limit(150)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeLiveParticipant[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            sessionId: String(data.sessionId || sessionId),
            userId: String(data.userId || d.id),
            displayName: String(data.displayName || 'Member'),
            initials: String(data.initials || 'VB'),
            role: (data.role as LiveParticipantRole) || 'spectator',
            camOn: Boolean(data.camOn),
            micOn: Boolean(data.micOn),
            joinedAtMs: toMillis(data.joinedAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => a.joinedAtMs - b.joinedAtMs);
      onData(items);
    },
    path,
    'sessionId+joinedAt'
  );
}

export function subscribeLiveSessionMessages(
  sessionId: string,
  onData: (items: VibeLiveMessage[]) => void
): () => void {
  const path = `live_sessions/${sessionId}/messages`;
  const primaryQuery = query(
    collection(db, 'live_sessions', sessionId, 'messages'),
    where('sessionId', '==', sessionId),
    orderBy('createdAt', 'asc'),
    limit(150)
  );
  const fallbackQuery = query(
    collection(db, 'live_sessions', sessionId, 'messages'),
    where('sessionId', '==', sessionId),
    limit(150)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeLiveMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const rawRole = String(data.senderRole || 'spectator');
          const senderRole: VibeLiveMessage['senderRole'] =
            rawRole === 'host' || rawRole === 'participant' ? rawRole : 'spectator';
          return {
            id: d.id,
            sessionId: String(data.sessionId || sessionId),
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            senderRole,
            text: String(data.text || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'sessionId+createdAt'
  );
}

export function subscribePublicVideoRooms(
  onData: (items: VibeVideoRoom[]) => void
): () => void {
  const path = 'video_rooms';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(80)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(80)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeVideoRoom[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || 'Video Room'),
            roomType: (data.roomType as 'group' | 'direct_call') || 'group',
            hostId: String(data.hostId || ''),
            hostName: String(data.hostName || 'Host'),
            calleeId: typeof data.calleeId === 'string' && data.calleeId ? data.calleeId : undefined,
            calleeName:
              typeof data.calleeName === 'string' && data.calleeName
                ? data.calleeName
                : undefined,
            status: (data.status as 'active' | 'ended') || 'active',
            participantCount: Number(data.participantCount || 1),
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .filter((r) => r.status === 'active')
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export async function fetchVideoRoomById(roomId: string): Promise<VibeVideoRoom | null> {
  const cleanId = roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, VIBE_LIMITS.ID_MAX);
  if (!cleanId) return null;
  const ref = doc(db, 'video_rooms', cleanId);
  try {
    let snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      name: String(data.name || 'Video Room'),
      roomType: (data.roomType as 'group' | 'direct_call') || 'group',
      hostId: String(data.hostId || ''),
      hostName: String(data.hostName || 'Host'),
      calleeId: typeof data.calleeId === 'string' && data.calleeId ? data.calleeId : undefined,
      calleeName:
        typeof data.calleeName === 'string' && data.calleeName ? data.calleeName : undefined,
      status: (data.status as 'active' | 'ended') || 'active',
      participantCount: Number(data.participantCount || 1),
      visibility: (data.visibility as 'public' | 'private') || 'public',
      createdAtMs: toMillis(data.createdAt),
    };
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) {
      try {
        const cached = await getDocFromCache(ref);
        if (!cached.exists()) return null;
        const data = cached.data();
        return {
          id: cached.id,
          name: String(data.name || 'Video Room'),
          roomType: (data.roomType as 'group' | 'direct_call') || 'group',
          hostId: String(data.hostId || ''),
          hostName: String(data.hostName || 'Host'),
          calleeId: typeof data.calleeId === 'string' && data.calleeId ? data.calleeId : undefined,
          calleeName:
            typeof data.calleeName === 'string' && data.calleeName ? data.calleeName : undefined,
          status: (data.status as 'active' | 'ended') || 'active',
          participantCount: Number(data.participantCount || 1),
          visibility: (data.visibility as 'public' | 'private') || 'public',
          createdAtMs: toMillis(data.createdAt),
        };
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function fetchLiveSessionById(sessionId: string): Promise<VibeLiveSession | null> {
  const cleanId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, VIBE_LIMITS.ID_MAX);
  if (!cleanId) return null;
  const ref = doc(db, 'live_sessions', cleanId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      title: String(data.title || 'Live Broadcast'),
      topic: typeof data.topic === 'string' && data.topic ? data.topic : undefined,
      hostId: String(data.hostId || ''),
      hostName: String(data.hostName || 'Host'),
      hostInitials: String(data.hostInitials || 'VB'),
      status: (data.status as 'live' | 'ended') || 'live',
      spectatorCount: Number(data.spectatorCount || 0),
      participantCount: Number(data.participantCount || 1),
      visibility: 'public' as const,
      createdAtMs: toMillis(data.createdAt),
    };
  } catch {
    return null;
  }
}

export function subscribeMyDirectVideoCalls(
  userId: string,
  onData: (items: VibeVideoRoom[]) => void
): () => void {
  const path = 'video_rooms';
  const asHost = new Map<string, VibeVideoRoom>();
  const asCallee = new Map<string, VibeVideoRoom>();

  const parseRoom = (d: { id: string; data: () => Record<string, unknown> }): VibeVideoRoom => {
    const data = d.data();
    return {
      id: d.id,
      name: String(data.name || 'Video Call'),
      roomType: (data.roomType as 'group' | 'direct_call') || 'direct_call',
      hostId: String(data.hostId || ''),
      hostName: String(data.hostName || 'Caller'),
      calleeId: typeof data.calleeId === 'string' && data.calleeId ? data.calleeId : undefined,
      calleeName:
        typeof data.calleeName === 'string' && data.calleeName ? data.calleeName : undefined,
      status: (data.status as 'active' | 'ended') || 'active',
      participantCount: Number(data.participantCount || 1),
      visibility: (data.visibility as 'public' | 'private') || 'private',
      createdAtMs: toMillis(data.createdAt),
    };
  };

  const emit = () => {
    const merged = new Map<string, VibeVideoRoom>();
    asHost.forEach((v, k) => merged.set(k, v));
    asCallee.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values())
      .filter((r) => r.roomType === 'direct_call' && r.status === 'active')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    onData(list);
  };

  const unsubHost = subscribeWithIndexFallback(
    query(collection(db, path), where('hostId', '==', userId), orderBy('createdAt', 'desc'), limit(60)),
    query(collection(db, path), where('hostId', '==', userId), limit(60)),
    (snapshot) => {
      asHost.clear();
      for (const d of snapshot.docs) {
        asHost.set(d.id, parseRoom(d));
      }
      emit();
    },
    path,
    'hostId+createdAt'
  );

  const unsubCallee = subscribeWithIndexFallback(
    query(collection(db, path), where('calleeId', '==', userId), orderBy('createdAt', 'desc'), limit(60)),
    query(collection(db, path), where('calleeId', '==', userId), limit(60)),
    (snapshot) => {
      asCallee.clear();
      for (const d of snapshot.docs) {
        asCallee.set(d.id, parseRoom(d));
      }
      emit();
    },
    path,
    'calleeId+createdAt'
  );

  return () => {
    unsubHost();
    unsubCallee();
  };
}

export function subscribeEndedPublicVideoRooms(
  onData: (items: VibeVideoRoom[]) => void
): () => void {
  const path = 'video_rooms';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(60)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeVideoRoom[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || 'Video Room'),
            roomType: (data.roomType as 'group' | 'direct_call') || 'group',
            hostId: String(data.hostId || ''),
            hostName: String(data.hostName || 'Host'),
            calleeId: typeof data.calleeId === 'string' && data.calleeId ? data.calleeId : undefined,
            calleeName:
              typeof data.calleeName === 'string' && data.calleeName ? data.calleeName : undefined,
            status: (data.status as 'active' | 'ended') || 'active',
            participantCount: Number(data.participantCount || 1),
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .filter((r) => r.status === 'ended')
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export function subscribeMyVideoRoomHistory(
  userId: string,
  onData: (items: VibeVideoRoom[]) => void
): () => void {
  const path = 'video_rooms';
  const asHost = new Map<string, VibeVideoRoom>();
  const asCallee = new Map<string, VibeVideoRoom>();

  const parseRoom = (d: { id: string; data: () => Record<string, unknown> }): VibeVideoRoom => {
    const data = d.data();
    return {
      id: d.id,
      name: String(data.name || 'Video Room'),
      roomType: (data.roomType as 'group' | 'direct_call') || 'group',
      hostId: String(data.hostId || ''),
      hostName: String(data.hostName || 'Host'),
      calleeId: typeof data.calleeId === 'string' && data.calleeId ? data.calleeId : undefined,
      calleeName:
        typeof data.calleeName === 'string' && data.calleeName ? data.calleeName : undefined,
      status: (data.status as 'active' | 'ended') || 'active',
      participantCount: Number(data.participantCount || 1),
      visibility: (data.visibility as 'public' | 'private') || 'public',
      createdAtMs: toMillis(data.createdAt),
    };
  };

  const emit = () => {
    const merged = new Map<string, VibeVideoRoom>();
    asHost.forEach((v, k) => merged.set(k, v));
    asCallee.forEach((v, k) => merged.set(k, v));
    const list = Array.from(merged.values())
      .filter((r) => r.status === 'ended')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    onData(list);
  };

  const unsubHost = subscribeWithIndexFallback(
    query(collection(db, path), where('hostId', '==', userId), orderBy('createdAt', 'desc'), limit(60)),
    query(collection(db, path), where('hostId', '==', userId), limit(60)),
    (snapshot) => {
      asHost.clear();
      for (const d of snapshot.docs) {
        asHost.set(d.id, parseRoom(d));
      }
      emit();
    },
    path,
    'hostId+createdAt'
  );

  const unsubCallee = subscribeWithIndexFallback(
    query(collection(db, path), where('calleeId', '==', userId), orderBy('createdAt', 'desc'), limit(60)),
    query(collection(db, path), where('calleeId', '==', userId), limit(60)),
    (snapshot) => {
      asCallee.clear();
      for (const d of snapshot.docs) {
        asCallee.set(d.id, parseRoom(d));
      }
      emit();
    },
    path,
    'calleeId+createdAt'
  );

  return () => {
    unsubHost();
    unsubCallee();
  };
}

export function subscribeVideoRoomParticipants(
  roomId: string,
  onData: (items: VibeVideoRoomParticipant[]) => void
): () => void {
  const path = `video_rooms/${roomId}/participants`;
  const primaryQuery = query(
    collection(db, 'video_rooms', roomId, 'participants'),
    where('roomId', '==', roomId),
    orderBy('joinedAt', 'asc'),
    limit(150)
  );
  const fallbackQuery = query(
    collection(db, 'video_rooms', roomId, 'participants'),
    where('roomId', '==', roomId),
    limit(150)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeVideoRoomParticipant[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            roomId: String(data.roomId || roomId),
            userId: String(data.userId || d.id),
            displayName: String(data.displayName || 'Member'),
            initials: String(data.initials || 'VB'),
            camOn: Boolean(data.camOn),
            micOn: Boolean(data.micOn),
            joinedAtMs: toMillis(data.joinedAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => a.joinedAtMs - b.joinedAtMs);
      onData(items);
    },
    path,
    'roomId+joinedAt'
  );
}

export function subscribeVideoRoomMessages(
  roomId: string,
  onData: (items: VibeVideoRoomMessage[]) => void
): () => void {
  const path = `video_rooms/${roomId}/messages`;
  const primaryQuery = query(
    collection(db, 'video_rooms', roomId, 'messages'),
    where('roomId', '==', roomId),
    orderBy('createdAt', 'asc'),
    limit(150)
  );
  const fallbackQuery = query(
    collection(db, 'video_rooms', roomId, 'messages'),
    where('roomId', '==', roomId),
    limit(150)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeVideoRoomMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            roomId: String(data.roomId || roomId),
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            text: String(data.text || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'roomId+createdAt'
  );
}

export function subscribePublicPages(onData: (items: VibePage[]) => void): () => void {
  const path = 'pages';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(80)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(80)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibePage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || 'Untitled Page'),
            category: String(data.category || 'Creator'),
            description: typeof data.description === 'string' && data.description ? data.description : undefined,
            ownerId: String(data.ownerId || ''),
            ownerName: String(data.ownerName || 'Creator'),
            followersCount: Number(data.followersCount || 0),
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export function subscribePublicChatMessages(onData: (items: VibeChatMessage[]) => void): () => void {
  const path = 'chat_messages';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(100)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeChatMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            senderId: String(data.senderId || ''),
            senderName: String(data.senderName || 'Member'),
            text: String(data.text || ''),
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export async function createStatus(
  user: User,
  rawText: string,
  media?: { url: string; type: 'image' | 'video' }
): Promise<void> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.STATUS_TEXT_MAX);
  if (!text) return;
  const id = makeSafeId('status');
  const path = `statuses/${id}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX);
  const safeMediaUrl =
    media?.url && media.url.length <= VIBE_LIMITS.POST_IMAGE_MAX ? media.url : undefined;
  try {
    await setDoc(doc(db, 'statuses', id), {
      authorId: user.uid,
      authorName,
      authorInitials: getInitials(authorName).slice(0, VIBE_LIMITS.INITIALS_MAX),
      text,
      ...(safeMediaUrl && media ? { mediaUrl: safeMediaUrl, mediaType: media.type } : {}),
      visibility: 'public',
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createPost(
  user: User,
  rawText: string,
  imageData?: string,
  scheduledAtMs?: number
): Promise<string | null> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.POST_TEXT_MAX);
  const safeImg = imageData && imageData.length <= VIBE_LIMITS.POST_IMAGE_MAX ? imageData : undefined;
  if (!text && !safeImg) return null;
  const id = makeSafeId('post');
  const path = `posts/${id}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX);
  const isVerifiedAdmin = user.email === ADMIN_EMAIL && user.emailVerified;
  const isScheduled = typeof scheduledAtMs === 'number' && scheduledAtMs > Date.now();

  try {
    await setDoc(doc(db, 'posts', id), {
      authorId: user.uid,
      authorName,
      authorInitials: getInitials(authorName).slice(0, VIBE_LIMITS.INITIALS_MAX),
      verified: isVerifiedAdmin,
      text,
      ...(safeImg ? { imageData: safeImg } : {}),
      likesCount: 0,
      commentsCount: 0,
      ...(isScheduled ? { scheduledAt: Timestamp.fromMillis(scheduledAtMs) } : {}),
      visibility: isScheduled ? 'scheduled' : 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function publishScheduledPost(postId: string): Promise<void> {
  const path = `posts/${postId}`;
  try {
    await updateDoc(doc(db, 'posts', postId), {
      visibility: 'public',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePost(
  postId: string,
  input: { text: string; imageData?: string | null }
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(postId)) return;
  const text = input.text.trim().slice(0, VIBE_LIMITS.POST_TEXT_MAX);
  if (!text && input.imageData === null) {
    throw new Error('Post text cannot be empty without an image.');
  }
  const path = `posts/${postId}`;
  const payload: Record<string, unknown> = {
    text,
    updatedAt: serverTimestamp(),
  };
  if (input.imageData === null) {
    payload.imageData = deleteField();
  } else if (typeof input.imageData === 'string' && input.imageData.trim()) {
    payload.imageData = input.imageData.slice(0, 450_000);
  }
  try {
    await updateDoc(doc(db, 'posts', postId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePost(postId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(postId)) return;
  const path = `posts/${postId}`;
  try {
    // Delete post subcollections in safe paginated batches BEFORE deleting the parent post doc
    await Promise.all([
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'posts', postId, 'comments'), where('postId', '==', postId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'posts', postId, 'likes'), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'posts', postId, 'reactions'), where('targetId', '==', postId), limit(pageSize))
      ),
    ]);
    await deleteDoc(doc(db, 'posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchLikedPostIds(postIds: string[], userId: string): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  if (postIds.length === 0) return result;
  await Promise.all(
    postIds.map(async (postId) => {
      const path = `posts/${postId}/likes/${userId}`;
      const ref = doc(db, 'posts', postId, 'likes', userId);
      try {
        const snap = await getDoc(ref);
        result[postId] = snap.exists();
      } catch (error) {
        if (isFirestoreOfflineOrUnavailableError(error)) {
          try {
            const cachedSnap = await getDocFromCache(ref);
            result[postId] = cachedSnap.exists();
          } catch {
            result[postId] = false;
          }
          return;
        }
        handleFirestoreError(error, OperationType.GET, path);
      }
    })
  );
  return result;
}

export async function togglePostLike(
  postId: string,
  userId: string,
  currentlyLiked: boolean,
  notifyMeta?: { recipientId?: string; actorUser?: User; postPreview?: string }
): Promise<void> {
  const path = `posts/${postId}/likes/${userId}`;
  try {
    const batch = writeBatch(db);
    const likeRef = doc(db, 'posts', postId, 'likes', userId);
    const postRef = doc(db, 'posts', postId);

    if (currentlyLiked) {
      batch.delete(likeRef);
      batch.update(postRef, {
        likesCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(likeRef, {
        userId,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        likesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (!currentlyLiked && notifyMeta?.actorUser && notifyMeta.recipientId) {
      const preview = notifyMeta.postPreview ? `: "${notifyMeta.postPreview.slice(0, 60)}"` : '';
      await createUserNotification(notifyMeta.recipientId, notifyMeta.actorUser, {
        type: 'like',
        reactionEmoji: '❤️',
        targetCollection: 'posts',
        targetId: postId,
        message: `liked your post${preview}`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePostComments(
  postId: string,
  onData: (items: VibeComment[]) => void
): () => void {
  const path = `posts/${postId}/comments`;
  const primaryQuery = query(
    collection(db, 'posts', postId, 'comments'),
    where('postId', '==', postId),
    orderBy('createdAt', 'asc'),
    limit(120)
  );
  const fallbackQuery = query(
    collection(db, 'posts', postId, 'comments'),
    where('postId', '==', postId),
    limit(120)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeComment[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            postId: String(data.postId || postId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            text: String(data.text || ''),
            parentCommentId:
              typeof data.parentCommentId === 'string' && data.parentCommentId
                ? data.parentCommentId
                : undefined,
            replyToAuthorName:
              typeof data.replyToAuthorName === 'string' && data.replyToAuthorName
                ? data.replyToAuthorName
                : undefined,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'postId+createdAt'
  );
}

export async function addPostComment(
  postId: string,
  user: User,
  rawText: string,
  replyTo?: { parentCommentId: string; replyToAuthorName: string; parentAuthorId?: string },
  postAuthorId?: string
): Promise<void> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.COMMENT_TEXT_MAX);
  if (!text) return;
  const commentId = makeSafeId('cmt');
  const path = `posts/${postId}/comments/${commentId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX);
  const safeReplyToAuthor = replyTo?.replyToAuthorName
    ?.trim()
    .slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'posts', postId, 'comments', commentId), {
      postId,
      authorId: user.uid,
      authorName,
      text,
      ...(replyTo?.parentCommentId ? { parentCommentId: replyTo.parentCommentId } : {}),
      ...(safeReplyToAuthor ? { replyToAuthorName: safeReplyToAuthor } : {}),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'posts', postId), {
      commentsCount: increment(1),
      lastCommentId: commentId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (replyTo?.parentAuthorId && replyTo.parentAuthorId !== user.uid) {
      await createUserNotification(replyTo.parentAuthorId, user, {
        type: 'reply',
        targetCollection: 'posts',
        targetId: postId,
        message: `replied to your comment: "${text.slice(0, 80)}"`,
      });
    }
    if (postAuthorId && postAuthorId !== user.uid && postAuthorId !== replyTo?.parentAuthorId) {
      await createUserNotification(postAuthorId, user, {
        type: 'comment',
        targetCollection: 'posts',
        targetId: postId,
        message: `commented on your post: "${text.slice(0, 80)}"`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePostComment(postId: string, commentId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(postId) || !VIBE_LIMITS.ID_PATTERN.test(commentId)) return;
  const path = `posts/${postId}/comments/${commentId}`;
  const postRef = doc(db, 'posts', postId);
  const commentRef = doc(db, 'posts', postId, 'comments', commentId);
  try {
    const postSnap = await getDoc(postRef);
    const currentCount = postSnap.exists() ? Number(postSnap.data()?.commentsCount || 0) : 0;
    const batch = writeBatch(db);
    batch.delete(commentRef);
    if (postSnap.exists() && currentCount > 0 && postSnap.data()?.visibility === 'public') {
      batch.update(postRef, {
        commentsCount: increment(-1),
        lastCommentId: commentId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createLiveSession(
  user: User,
  input: { title: string; topic?: string },
  notifyFriendIds?: string[]
): Promise<string | null> {
  const title = input.title.trim().slice(0, VIBE_LIMITS.LIVE_TITLE_MAX);
  const topic = (input.topic || '').trim().slice(0, VIBE_LIMITS.LIVE_TOPIC_MAX);
  if (!title) return null;

  const sessionId = makeSafeId('live');
  const path = `live_sessions/${sessionId}`;
  const hostName = (user.displayName || user.email?.split('@')[0] || 'Host').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const hostInitials = getInitials(hostName).slice(0, VIBE_LIMITS.INITIALS_MAX);

  try {
    await setDoc(doc(db, 'live_sessions', sessionId), {
      title,
      ...(topic ? { topic } : {}),
      hostId: user.uid,
      hostName,
      hostInitials,
      status: 'live',
      spectatorCount: 0,
      participantCount: 1,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'live_sessions', sessionId, 'participants', user.uid), {
      sessionId,
      userId: user.uid,
      displayName: hostName,
      initials: hostInitials,
      role: 'host',
      camOn: true,
      micOn: true,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (notifyFriendIds && notifyFriendIds.length > 0) {
      await Promise.all(
        notifyFriendIds.slice(0, 10).map((friendId) =>
          createUserNotification(friendId, user, {
            type: 'live_started',
            targetCollection: 'live_sessions',
            targetId: sessionId,
            message: `went live: "${title}"`,
          })
        )
      );
    }

    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function joinLiveSessionAsSpectator(
  sessionId: string,
  user: User
): Promise<void> {
  const path = `live_sessions/${sessionId}/participants/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Viewer').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const initials = getInitials(displayName).slice(0, VIBE_LIMITS.INITIALS_MAX);

  try {
    const sessionRef = doc(db, 'live_sessions', sessionId);
    const sessionSnap = await getDoc(sessionRef);
    if (!sessionSnap.exists() || sessionSnap.data().status !== 'live') return;

    const pRef = doc(db, 'live_sessions', sessionId, 'participants', user.uid);
    const pSnap = await getDoc(pRef);
    if (pSnap.exists()) return;

    const isHost = sessionSnap.data().hostId === user.uid;
    const batch = writeBatch(db);
    batch.set(pRef, {
      sessionId,
      userId: user.uid,
      displayName,
      initials,
      role: isHost ? 'host' : 'spectator',
      camOn: false,
      micOn: false,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (!isHost) {
      batch.update(sessionRef, {
        spectatorCount: increment(1),
        participantCount: Number(sessionSnap.data().participantCount || 1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function requestToParticipateLive(
  sessionId: string,
  user: User,
  hostId?: string,
  sessionTitle?: string
): Promise<void> {
  const path = `live_sessions/${sessionId}/participants/${user.uid}`;
  try {
    const pRef = doc(db, 'live_sessions', sessionId, 'participants', user.uid);
    const pSnap = await getDoc(pRef);
    if (!pSnap.exists()) {
      await joinLiveSessionAsSpectator(sessionId, user);
    }
    await updateDoc(pRef, {
      role: 'requested',
      updatedAt: serverTimestamp(),
    });

    if (hostId && hostId !== user.uid) {
      await createUserNotification(hostId, user, {
        type: 'stage_request',
        targetCollection: 'live_sessions',
        targetId: sessionId,
        message: `requested to participate on camera in "${(sessionTitle || 'your live').slice(0, 60)}"`,
      });
    }
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveLiveParticipant(
  sessionId: string,
  targetUserId: string,
  hostUser: User,
  sessionTitle?: string
): Promise<void> {
  const path = `live_sessions/${sessionId}/participants/${targetUserId}`;
  try {
    const pRef = doc(db, 'live_sessions', sessionId, 'participants', targetUserId);
    const sessionRef = doc(db, 'live_sessions', sessionId);
    const [pSnap, sSnap] = await Promise.all([getDoc(pRef), getDoc(sessionRef)]);
    if (!pSnap.exists() || pSnap.data().role === 'participant' || pSnap.data().role === 'host') {
      return;
    }

    const batch = writeBatch(db);
    batch.update(pRef, {
      role: 'participant',
      updatedAt: serverTimestamp(),
    });
    if (sSnap.exists() && sSnap.data().status === 'live') {
      const curSpec = Number(sSnap.data().spectatorCount || 0);
      const curPart = Number(sSnap.data().participantCount || 1);
      batch.update(sessionRef, {
        spectatorCount: Math.max(0, curSpec - 1),
        participantCount: curPart + 1,
        lastModeratedUid: targetUserId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await createUserNotification(targetUserId, hostUser, {
      type: 'stage_approved',
      targetCollection: 'live_sessions',
      targetId: sessionId,
      message: `approved you to participate live in "${(sessionTitle || 'Live Stream').slice(0, 60)}"`,
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function moveLiveParticipantToSpectators(
  sessionId: string,
  targetUserId: string,
  isSelf: boolean,
  wasOnStage: boolean
): Promise<void> {
  const path = `live_sessions/${sessionId}/participants/${targetUserId}`;
  try {
    const pRef = doc(db, 'live_sessions', sessionId, 'participants', targetUserId);
    const sessionRef = doc(db, 'live_sessions', sessionId);
    const [pSnap, sSnap] = await Promise.all([getDoc(pRef), getDoc(sessionRef)]);
    if (!pSnap.exists()) return;

    const actualWasOnStage = wasOnStage && pSnap.data().role === 'participant';
    const batch = writeBatch(db);
    batch.update(pRef, {
      role: 'spectator',
      camOn: false,
      micOn: false,
      updatedAt: serverTimestamp(),
    });

    if (actualWasOnStage && sSnap.exists() && sSnap.data().status === 'live') {
      const curSpec = Number(sSnap.data().spectatorCount || 0);
      const curPart = Number(sSnap.data().participantCount || 1);
      if (curPart > 1) {
        batch.update(sessionRef, {
          spectatorCount: curSpec + 1,
          participantCount: curPart - 1,
          ...(isSelf ? {} : { lastModeratedUid: targetUserId }),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateLiveParticipantMedia(
  sessionId: string,
  userId: string,
  camOn: boolean,
  micOn: boolean
): Promise<void> {
  const path = `live_sessions/${sessionId}/participants/${userId}`;
  try {
    const pRef = doc(db, 'live_sessions', sessionId, 'participants', userId);
    const snap = await getDoc(pRef);
    if (!snap.exists()) return;
    await updateDoc(pRef, {
      camOn,
      micOn,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveLiveSession(
  sessionId: string,
  userId: string,
  role: LiveParticipantRole
): Promise<void> {
  const path = `live_sessions/${sessionId}/participants/${userId}`;
  try {
    const pRef = doc(db, 'live_sessions', sessionId, 'participants', userId);
    const sessionRef = doc(db, 'live_sessions', sessionId);
    const [pSnap, sSnap] = await Promise.all([getDoc(pRef), getDoc(sessionRef)]);
    if (!pSnap.exists()) return;

    const actualRole = (pSnap.data().role as LiveParticipantRole) || role;
    const isModerationRemoval = Boolean(auth.currentUser && userId !== auth.currentUser.uid);
    const batch = writeBatch(db);
    batch.delete(pRef);
    if (sSnap.exists() && sSnap.data().status === 'live') {
      const curSpec = Number(sSnap.data().spectatorCount || 0);
      const curPart = Number(sSnap.data().participantCount || 1);
      if (actualRole === 'participant' && curPart > 1) {
        batch.update(sessionRef, {
          spectatorCount: curSpec,
          participantCount: curPart - 1,
          ...(isModerationRemoval ? { lastModeratedUid: userId } : {}),
          updatedAt: serverTimestamp(),
        });
      } else if (actualRole !== 'host' && curSpec > 0) {
        batch.update(sessionRef, {
          spectatorCount: curSpec - 1,
          participantCount: curPart,
          ...(isModerationRemoval ? { lastModeratedUid: userId } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function endLiveSession(sessionId: string): Promise<void> {
  const path = `live_sessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'live_sessions', sessionId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendLiveSessionMessage(
  sessionId: string,
  user: User,
  rawRole: LiveParticipantRole,
  rawText: string
): Promise<void> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.LIVE_MSG_MAX);
  if (!text) return;
  const msgId = makeSafeId('lmsg');
  const path = `live_sessions/${sessionId}/messages/${msgId}`;
  const senderName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const senderRole: VibeLiveMessage['senderRole'] =
    rawRole === 'host' || rawRole === 'participant' ? rawRole : 'spectator';

  try {
    await setDoc(doc(db, 'live_sessions', sessionId, 'messages', msgId), {
      sessionId,
      senderId: user.uid,
      senderName,
      senderRole,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createVideoRoom(
  user: User,
  input: {
    name: string;
    roomType: 'group' | 'direct_call';
    calleeId?: string;
    calleeName?: string;
  }
): Promise<string | null> {
  const name = input.name.trim().slice(0, VIBE_LIMITS.ROOM_NAME_MAX);
  if (!name) return null;

  const roomId = makeSafeId(input.roomType === 'direct_call' ? 'vcall' : 'vroom');
  const path = `video_rooms/${roomId}`;
  const hostName = (user.displayName || user.email?.split('@')[0] || 'Host').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const initials = getInitials(hostName).slice(0, VIBE_LIMITS.INITIALS_MAX);
  const isDirect = input.roomType === 'direct_call' && Boolean(input.calleeId);

  try {
    await setDoc(doc(db, 'video_rooms', roomId), {
      name,
      roomType: isDirect ? 'direct_call' : 'group',
      hostId: user.uid,
      hostName,
      ...(isDirect && input.calleeId
        ? {
            calleeId: input.calleeId,
            calleeName: (input.calleeName || 'Friend').slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX),
          }
        : {}),
      status: 'active',
      participantCount: 1,
      visibility: isDirect ? 'private' : 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'video_rooms', roomId, 'participants', user.uid), {
      roomId,
      userId: user.uid,
      displayName: hostName,
      initials,
      camOn: true,
      micOn: true,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (isDirect && input.calleeId) {
      await createUserNotification(input.calleeId, user, {
        type: 'video_call',
        targetCollection: 'video_rooms',
        targetId: roomId,
        message: 'is calling you on Vibelife Video.',
      });
    }

    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function joinVideoRoom(roomId: string, user: User): Promise<void> {
  const path = `video_rooms/${roomId}/participants/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const initials = getInitials(displayName).slice(0, VIBE_LIMITS.INITIALS_MAX);

  try {
    const roomRef = doc(db, 'video_rooms', roomId);
    const roomSnap = await getDoc(roomRef);
    if (!roomSnap.exists() || roomSnap.data().status !== 'active') return;

    const pRef = doc(db, 'video_rooms', roomId, 'participants', user.uid);
    const pSnap = await getDoc(pRef);
    if (pSnap.exists()) return;

    const batch = writeBatch(db);
    batch.set(pRef, {
      roomId,
      userId: user.uid,
      displayName,
      initials,
      camOn: true,
      micOn: true,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(roomRef, {
      participantCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateVideoRoomParticipantMedia(
  roomId: string,
  userId: string,
  camOn: boolean,
  micOn: boolean
): Promise<void> {
  const path = `video_rooms/${roomId}/participants/${userId}`;
  try {
    const pRef = doc(db, 'video_rooms', roomId, 'participants', userId);
    const snap = await getDoc(pRef);
    if (!snap.exists()) return;
    await updateDoc(pRef, {
      camOn,
      micOn,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveVideoRoom(roomId: string, userId: string): Promise<void> {
  const path = `video_rooms/${roomId}/participants/${userId}`;
  try {
    const pRef = doc(db, 'video_rooms', roomId, 'participants', userId);
    const roomRef = doc(db, 'video_rooms', roomId);
    const [pSnap, rSnap] = await Promise.all([getDoc(pRef), getDoc(roomRef)]);
    if (!pSnap.exists()) return;

    const isModerationRemoval = Boolean(auth.currentUser && userId !== auth.currentUser.uid);
    const batch = writeBatch(db);
    batch.delete(pRef);
    if (rSnap.exists() && rSnap.data().status === 'active') {
      const cur = Number(rSnap.data().participantCount || 1);
      if (cur > 0) {
        batch.update(roomRef, {
          participantCount: cur - 1,
          ...(isModerationRemoval ? { lastModeratedUid: userId } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function endVideoRoom(roomId: string): Promise<void> {
  const path = `video_rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'video_rooms', roomId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendVideoRoomMessage(
  roomId: string,
  user: User,
  rawText: string
): Promise<void> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.ROOM_MSG_MAX);
  if (!text) return;
  const msgId = makeSafeId('vmsg');
  const path = `video_rooms/${roomId}/messages/${msgId}`;
  const senderName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );

  try {
    await setDoc(doc(db, 'video_rooms', roomId, 'messages', msgId), {
      roomId,
      senderId: user.uid,
      senderName,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function deleteDocRefsInChunks(refs: Array<ReturnType<typeof doc>>): Promise<void> {
  for (let i = 0; i < refs.length; i += 450) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + 450)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

async function deleteQueryDocsPaginated(
  buildQuery: (pageSize: number, cursor?: QueryDocumentSnapshot<DocumentData>) => Query<DocumentData>,
  predicate?: (docSnap: QueryDocumentSnapshot<DocumentData>) => boolean
): Promise<number> {
  let deleted = 0;
  let cursor: QueryDocumentSnapshot<DocumentData> | undefined;
  for (let page = 0; page < 50; page += 1) {
    const snap = await getDocs(buildQuery(450, cursor));
    if (snap.empty) break;
    const targets = predicate ? snap.docs.filter(predicate) : snap.docs;
    if (targets.length > 0) {
      await deleteDocRefsInChunks(targets.map((d) => d.ref));
      deleted += targets.length;
    }
    if (snap.size < 450) break;
    cursor = snap.docs[snap.docs.length - 1];
  }
  return deleted;
}

export async function deleteVideoRoomMessage(roomId: string, messageId: string): Promise<void> {
  const path = `video_rooms/${roomId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'video_rooms', roomId, 'messages', messageId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function clearVideoRoomMessages(
  roomId: string,
  userId: string,
  canClearAll: boolean
): Promise<void> {
  const path = `video_rooms/${roomId}/messages`;
  try {
    await deleteQueryDocsPaginated(
      (pageSize, cursor) =>
        cursor
          ? query(
              collection(db, 'video_rooms', roomId, 'messages'),
              where('roomId', '==', roomId),
              startAfter(cursor),
              limit(pageSize)
            )
          : query(
              collection(db, 'video_rooms', roomId, 'messages'),
              where('roomId', '==', roomId),
              limit(pageSize)
            ),
      canClearAll ? undefined : (d) => d.data().senderId === userId
    );
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function deleteVideoRoomAndHistory(roomId: string): Promise<void> {
  const path = `video_rooms/${roomId}`;
  try {
    // Delete subcollections in paginated batches BEFORE parent doc so firestore.rules exists() checks pass
    await Promise.all([
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'video_rooms', roomId, 'messages'), where('roomId', '==', roomId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'video_rooms', roomId, 'participants'), where('roomId', '==', roomId), limit(pageSize))
      ),
    ]);
    await deleteDoc(doc(db, 'video_rooms', roomId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function deleteLiveSessionMessage(sessionId: string, messageId: string): Promise<void> {
  const path = `live_sessions/${sessionId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'live_sessions', sessionId, 'messages', messageId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function clearLiveSessionMessages(
  sessionId: string,
  userId: string,
  canClearAll: boolean
): Promise<void> {
  const path = `live_sessions/${sessionId}/messages`;
  try {
    await deleteQueryDocsPaginated(
      (pageSize, cursor) =>
        cursor
          ? query(
              collection(db, 'live_sessions', sessionId, 'messages'),
              where('sessionId', '==', sessionId),
              startAfter(cursor),
              limit(pageSize)
            )
          : query(
              collection(db, 'live_sessions', sessionId, 'messages'),
              where('sessionId', '==', sessionId),
              limit(pageSize)
            ),
      canClearAll ? undefined : (d) => d.data().senderId === userId
    );
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function deleteLiveSessionAndHistory(sessionId: string): Promise<void> {
  const path = `live_sessions/${sessionId}`;
  try {
    await Promise.all([
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'live_sessions', sessionId, 'messages'), where('sessionId', '==', sessionId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'live_sessions', sessionId, 'participants'), where('sessionId', '==', sessionId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'live_sessions', sessionId, 'reactions'), where('targetId', '==', sessionId), limit(pageSize))
      ),
    ]);
    await deleteDoc(doc(db, 'live_sessions', sessionId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function createPage(
  user: User,
  input: { name: string; category: string; description?: string }
): Promise<void> {
  const id = makeSafeId('page');
  const path = `pages/${id}`;
  const name = input.name.trim().slice(0, VIBE_LIMITS.PAGE_NAME_MAX);
  const category = (input.category.trim() || 'Creator').slice(0, VIBE_LIMITS.PAGE_CATEGORY_MAX);
  const description = (input.description || '').trim().slice(0, VIBE_LIMITS.PAGE_DESC_MAX);
  const ownerName = (user.displayName || user.email?.split('@')[0] || 'Creator').slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX);
  if (!name) return;

  try {
    await setDoc(doc(db, 'pages', id), {
      name,
      category,
      ...(description ? { description } : {}),
      ownerId: user.uid,
      ownerName,
      followersCount: 0,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchFollowedPageIds(pageIds: string[], userId: string): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  if (pageIds.length === 0) return result;
  await Promise.all(
    pageIds.map(async (pageId) => {
      const path = `pages/${pageId}/followers/${userId}`;
      const ref = doc(db, 'pages', pageId, 'followers', userId);
      try {
        const snap = await getDoc(ref);
        result[pageId] = snap.exists();
      } catch (error) {
        if (isFirestoreOfflineOrUnavailableError(error)) {
          try {
            const cachedSnap = await getDocFromCache(ref);
            result[pageId] = cachedSnap.exists();
          } catch {
            result[pageId] = false;
          }
          return;
        }
        handleFirestoreError(error, OperationType.GET, path);
      }
    })
  );
  return result;
}

export async function togglePageFollow(
  pageId: string,
  userId: string,
  currentlyFollowing: boolean,
  notifyMeta?: { recipientId?: string; actorUser?: User; pageName?: string }
): Promise<void> {
  const path = `pages/${pageId}/followers/${userId}`;
  try {
    const batch = writeBatch(db);
    const followerRef = doc(db, 'pages', pageId, 'followers', userId);
    const pageRef = doc(db, 'pages', pageId);

    if (currentlyFollowing) {
      batch.delete(followerRef);
      batch.update(pageRef, {
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(followerRef, {
        userId,
        createdAt: serverTimestamp(),
      });
      batch.update(pageRef, {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (!currentlyFollowing && notifyMeta?.actorUser && notifyMeta.recipientId) {
      await createUserNotification(notifyMeta.recipientId, notifyMeta.actorUser, {
        type: 'follow',
        targetCollection: 'pages',
        targetId: pageId,
        message: `started following ${notifyMeta.pageName || 'your page'}.`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function sendChatMessage(user: User, rawText: string): Promise<void> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.CHAT_TEXT_MAX);
  if (!text) return;
  const id = makeSafeId('msg');
  const path = `chat_messages/${id}`;
  const senderName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX);
  try {
    await setDoc(doc(db, 'chat_messages', id), {
      senderId: user.uid,
      senderName,
      text,
      visibility: 'public',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteChatMessage(messageId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(messageId)) return;
  const path = `chat_messages/${messageId}`;
  try {
    await deleteQueryDocsPaginated((pageSize) =>
      query(
        collection(db, 'chat_messages', messageId, 'reactions'),
        where('targetId', '==', messageId),
        limit(pageSize)
      )
    );
    await deleteDoc(doc(db, 'chat_messages', messageId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function clearChatMessages(
  messages: VibeChatMessage[],
  userId: string,
  isAdminUser: boolean
): Promise<number> {
  const path = 'chat_messages';
  const deletable = messages.filter(
    (m) =>
      !m.id.startsWith('starter_') &&
      !m.id.startsWith('lounge_') &&
      VIBE_LIMITS.ID_PATTERN.test(m.id) &&
      (isAdminUser || m.senderId === userId)
  );
  if (deletable.length === 0) return 0;
  try {
    for (const msg of deletable) {
      await deleteQueryDocsPaginated((pageSize) =>
        query(
          collection(db, 'chat_messages', msg.id, 'reactions'),
          where('targetId', '==', msg.id),
          limit(pageSize)
        )
      );
    }
    await deleteDocRefsInChunks(deletable.map((m) => doc(db, 'chat_messages', m.id)));
    return deletable.length;
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return 0;
  }
}

export function resizeImageFileToDataUrl(
  file: File,
  maxDimension = 1080,
  initialQuality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let quality = initialQuality;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > VIBE_LIMITS.POST_IMAGE_MAX && quality > 0.32) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function subscribePrivacyAlerts(
  userId: string,
  onData: (items: PrivacyAlertRecord[]) => void
): () => void {
  const path = `users/${userId}/privacy_alerts`;
  const primaryQuery = query(
    collection(db, 'users', userId, 'privacy_alerts'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  const fallbackQuery = query(
    collection(db, 'users', userId, 'privacy_alerts'),
    where('userId', '==', userId),
    limit(100)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: PrivacyAlertRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: String(data.userId || userId),
            surface: (data.surface as PrivacyAlertRecord['surface']) || 'post',
            categories: String(data.categories || ''),
            actionTaken: (data.actionTaken as PrivacyAlertRecord['actionTaken']) || 'blocked',
            summary: String(data.summary || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'userId+createdAt'
  );
}

export async function recordPrivacyAlert(
  userId: string,
  input: {
    surface: PrivacyAlertRecord['surface'];
    categories: string;
    actionTaken: PrivacyAlertRecord['actionTaken'];
    summary: string;
  }
): Promise<void> {
  const alertId = makeSafeId('alert');
  const path = `users/${userId}/privacy_alerts/${alertId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'privacy_alerts', alertId), {
      userId,
      surface: input.surface,
      categories: input.categories.slice(0, 200),
      actionTaken: input.actionTaken,
      summary: input.summary.slice(0, 280),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearPrivacyAlert(userId: string, alertId: string): Promise<void> {
  const path = `users/${userId}/privacy_alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'privacy_alerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type ReactionTargetCollection =
  | 'posts'
  | 'statuses'
  | 'chat_messages'
  | 'live_sessions'
  | 'homecell_discussions'
  | 'homecell_prayers';

function getReactionCollectionRef(
  targetCollection: ReactionTargetCollection,
  targetId: string,
  parentId?: string
) {
  if (targetCollection === 'homecell_discussions' && parentId) {
    return collection(db, 'homecells', parentId, 'discussions', targetId, 'reactions');
  }
  if (targetCollection === 'homecell_prayers' && parentId) {
    return collection(db, 'homecells', parentId, 'prayers', targetId, 'reactions');
  }
  return collection(db, targetCollection, targetId, 'reactions');
}

function getReactionDocRef(
  targetCollection: ReactionTargetCollection,
  targetId: string,
  userId: string,
  parentId?: string
) {
  if (targetCollection === 'homecell_discussions' && parentId) {
    return doc(db, 'homecells', parentId, 'discussions', targetId, 'reactions', userId);
  }
  if (targetCollection === 'homecell_prayers' && parentId) {
    return doc(db, 'homecells', parentId, 'prayers', targetId, 'reactions', userId);
  }
  return doc(db, targetCollection, targetId, 'reactions', userId);
}

export function subscribeTargetReactions(
  targetCollection: ReactionTargetCollection,
  targetId: string,
  currentUserId: string | null,
  onData: (summary: ReactionSummary) => void,
  parentId?: string
): () => void {
  if (
    (targetCollection === 'homecell_discussions' || targetCollection === 'homecell_prayers') &&
    !parentId
  ) {
    onData({ counts: {}, userReaction: null, total: 0 });
    return () => {};
  }
  const path =
    parentId && (targetCollection === 'homecell_discussions' || targetCollection === 'homecell_prayers')
      ? `homecells/${parentId}/${targetCollection === 'homecell_discussions' ? 'discussions' : 'prayers'}/${targetId}/reactions`
      : `${targetCollection}/${targetId}/reactions`;
  const q = query(
    getReactionCollectionRef(targetCollection, targetId, parentId),
    where('targetId', '==', targetId),
    limit(250)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const counts: Partial<Record<ReactionType, number>> = {};
      let userReaction: ReactionType | null = null;
      let total = 0;

      for (const d of snapshot.docs) {
        const data = d.data();
        const r = data.reaction as ReactionType | undefined;
        if (!r) continue;
        counts[r] = (counts[r] || 0) + 1;
        total += 1;
        if (currentUserId && data.userId === currentUserId) {
          userReaction = r;
        }
      }

      onData({ counts, userReaction, total });
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );
}

export async function toggleTargetReaction(
  targetCollection: ReactionTargetCollection,
  targetId: string,
  userId: string,
  nextReaction: ReactionType,
  currentReaction: ReactionType | null,
  notifyMeta?: { recipientId?: string; actorUser?: User; targetLabel?: string; parentId?: string }
): Promise<void> {
  const parentId = notifyMeta?.parentId;
  if (
    (targetCollection === 'homecell_discussions' || targetCollection === 'homecell_prayers') &&
    !parentId
  ) {
    return;
  }
  const path = parentId
    ? `homecells/${parentId}/${targetCollection === 'homecell_discussions' ? 'discussions' : 'prayers'}/${targetId}/reactions/${userId}`
    : `${targetCollection}/${targetId}/reactions/${userId}`;
  const ref = getReactionDocRef(targetCollection, targetId, userId, parentId);

  try {
    if (currentReaction === nextReaction) {
      await deleteDoc(ref);
      return;
    }

    if (currentReaction === null) {
      await setDoc(ref, {
        userId,
        targetId,
        reaction: nextReaction,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          reaction: nextReaction,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    if (notifyMeta?.actorUser && notifyMeta.recipientId) {
      const option = REACTION_OPTIONS.find((opt) => opt.id === nextReaction);
      const emoji = option?.emoji || '👍';
      if (targetCollection === 'homecell_discussions' || targetCollection === 'homecell_prayers') {
        if (parentId) {
          const label = notifyMeta.targetLabel ? `: "${notifyMeta.targetLabel.slice(0, 50)}"` : '';
          await createUserNotification(notifyMeta.recipientId, notifyMeta.actorUser, {
            type:
              targetCollection === 'homecell_prayers'
                ? 'homecell_prayer_reply'
                : 'homecell_discussion',
            reactionEmoji: emoji,
            targetCollection: 'homecells',
            targetId: parentId,
            message: `reacted ${emoji} to your Homecell ${
              targetCollection === 'homecell_prayers' ? 'prayer request' : 'message'
            }${label}`,
          });
        }
      } else {
        const targetNoun =
          targetCollection === 'posts'
            ? 'post'
            : targetCollection === 'statuses'
              ? '24h status'
              : targetCollection === 'live_sessions'
                ? 'live broadcast'
                : 'Live Lounge message';
        const label = notifyMeta.targetLabel ? `: "${notifyMeta.targetLabel.slice(0, 50)}"` : '';
        await createUserNotification(notifyMeta.recipientId, notifyMeta.actorUser, {
          type: 'reaction',
          reactionEmoji: emoji,
          targetCollection,
          targetId,
          message: `reacted ${emoji} to your ${targetNoun}${label}`,
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const FIRESTORE_AD_PLAN_SPECS: Record<
  VibeAdPlanId,
  { weeks: 1 | 2 | 3 | 4; days: 7 | 14 | 21 | 28; priceZar: 150 | 250 | 350 | 420 }
> = {
  '1_week': { weeks: 1, days: 7, priceZar: 150 },
  '2_weeks': { weeks: 2, days: 14, priceZar: 250 },
  '3_weeks': { weeks: 3, days: 21, priceZar: 350 },
  '4_weeks': { weeks: 4, days: 28, priceZar: 420 },
};

export function subscribePublicAds(
  onData: (ads: VibeAd[]) => void
): () => void {
  const path = 'ads';
  const q = query(
    collection(db, 'ads'),
    where('visibility', '==', 'public'),
    where('billingStatus', '==', 'paid'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  // Firestore rules require both visibility == 'public' and billingStatus == 'paid'
  // for non-admin list queries, so no single-field fallback query is permitted;
  // surface an empty list until the composite index is deployed.
  return subscribeWithIndexFallback(
    q,
    null,
    (snapshot) => {
      const now = Date.now();
      const rows: VibeAd[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const planId =
            data.planId === '1_week' ||
            data.planId === '2_weeks' ||
            data.planId === '3_weeks' ||
            data.planId === '4_weeks'
              ? (data.planId as VibeAdPlanId)
              : undefined;
          const durationWeeks =
            data.durationWeeks === 1 ||
            data.durationWeeks === 2 ||
            data.durationWeeks === 3 ||
            data.durationWeeks === 4
              ? (data.durationWeeks as 1 | 2 | 3 | 4)
              : undefined;
          const billingStatus =
            data.billingStatus === 'paid' ||
            data.billingStatus === 'pending_payment' ||
            data.billingStatus === 'preview_test'
              ? (data.billingStatus as VibeAdBillingStatus)
              : undefined;
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            ownerName: String(data.ownerName || 'Creator'),
            ownerInitials: String(data.ownerInitials || 'VB'),
            brandName: String(data.brandName || data.ownerName || 'Vibelife Partner'),
            headline: String(data.headline || ''),
            body: String(data.body || ''),
            ctaLabel: String(data.ctaLabel || 'Learn More'),
            targetUrl: String(data.targetUrl || '/today'),
            category: String(data.category || 'Live Event'),
            format: (data.format as VibeAdFormat) || 'portrait_9_16',
            theme: (data.theme as VibeAdTheme) || 'obsidian_cyan',
            ...(typeof data.imageData === 'string' && data.imageData ? { imageData: data.imageData } : {}),
            clicksCount: typeof data.clicksCount === 'number' ? data.clicksCount : 0,
            createdAtMs: toMillis(data.createdAt),
            ...(planId ? { planId } : {}),
            ...(durationWeeks ? { durationWeeks } : {}),
            ...(typeof data.priceZar === 'number' ? { priceZar: data.priceZar } : {}),
            ...(billingStatus ? { billingStatus } : {}),
            ...(typeof data.expiresAtMs === 'number' ? { expiresAtMs: data.expiresAtMs } : {}),
          };
        })
        .filter((ad) => !ad.expiresAtMs || ad.expiresAtMs > now);
      rows.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(rows);
    },
    path,
    'billingStatus+visibility+createdAt',
    () => onData([])
  );
}

export async function createAdInFirestore(
  user: User,
  input: {
    id?: string;
    brandName: string;
    headline: string;
    body: string;
    ctaLabel: string;
    targetUrl: string;
    category: string;
    format: VibeAdFormat;
    theme: VibeAdTheme;
    imageData?: string;
    planId?: VibeAdPlanId;
    billingStatus?: VibeAdBillingStatus;
    expiresAtMs?: number;
  }
): Promise<VibeAd | null> {
  const adId = makeSafeId(input.id || `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `ads/${adId}`;
  const ownerName = (user.displayName || user.email?.split('@')[0] || 'Vibe Creator')
    .trim()
    .slice(0, VIBE_LIMITS.PUBLIC_DISPLAY_NAME_MAX);
  const brandName = (input.brandName.trim() || ownerName).slice(0, VIBE_LIMITS.AD_BRAND_MAX);
  const ownerInitials = getInitials(brandName || ownerName).slice(0, VIBE_LIMITS.INITIALS_MAX);
  const headline = input.headline.trim().slice(0, VIBE_LIMITS.AD_HEADLINE_MAX);
  const body = input.body.trim().slice(0, VIBE_LIMITS.AD_BODY_MAX);
  const ctaLabel = (input.ctaLabel.trim() || 'Learn More').slice(0, VIBE_LIMITS.AD_CTA_MAX);
  const targetUrl = (input.targetUrl.trim() || '/today').slice(0, VIBE_LIMITS.AD_URL_MAX);
  const category = (input.category.trim() || 'Live Event').slice(0, VIBE_LIMITS.AD_CATEGORY_MAX);
  const imageData =
    typeof input.imageData === 'string' &&
    input.imageData.startsWith('data:image/') &&
    input.imageData.length <= VIBE_LIMITS.AD_IMAGE_MAX
      ? input.imageData
      : undefined;

  const planId: VibeAdPlanId =
    input.planId && input.planId in FIRESTORE_AD_PLAN_SPECS ? input.planId : '1_week';
  const planSpec = FIRESTORE_AD_PLAN_SPECS[planId];
  const isAdminActor = (user.email || '').toLowerCase() === ADMIN_EMAIL && user.emailVerified;
  const safeBillingStatus: VibeAdBillingStatus = isAdminActor
    ? (input.billingStatus || 'paid')
    : 'pending_payment';
  const adVisibility: 'public' | 'pending' =
    isAdminActor && safeBillingStatus === 'paid' ? 'public' : 'pending';
  const expiresAtMs = Math.floor(
    typeof input.expiresAtMs === 'number' && input.expiresAtMs > Date.now()
      ? input.expiresAtMs
      : Date.now() + planSpec.days * 86_400_000
  );

  if (headline.length < 3 || body.length < 5) {
    return null;
  }

  try {
    await setDoc(doc(db, 'ads', adId), {
      ownerId: user.uid,
      ownerName,
      ownerInitials,
      brandName,
      headline,
      body,
      ctaLabel,
      targetUrl,
      category,
      format: input.format,
      theme: input.theme,
      ...(imageData ? { imageData } : {}),
      planId,
      durationWeeks: planSpec.weeks,
      priceZar: planSpec.priceZar,
      billingStatus: safeBillingStatus,
      expiresAtMs,
      visibility: adVisibility,
      clicksCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: adId,
      ownerId: user.uid,
      ownerName,
      ownerInitials,
      brandName,
      headline,
      body,
      ctaLabel,
      targetUrl,
      category,
      format: input.format,
      theme: input.theme,
      ...(imageData ? { imageData } : {}),
      planId,
      durationWeeks: planSpec.weeks,
      priceZar: planSpec.priceZar,
      billingStatus: safeBillingStatus,
      expiresAtMs,
      clicksCount: 0,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) {
      return null;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function incrementAdClickInFirestore(
  adId: string,
  actorUser?: User | null
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(adId)) return;
  const activeUser = actorUser ?? auth.currentUser;
  if (!isVerifiedFirebaseUser(activeUser)) return;
  const path = `ads/${adId}/clicks/${activeUser.uid}`;
  try {
    const clickRef = doc(db, 'ads', adId, 'clicks', activeUser.uid);
    const existingClick = await getDoc(clickRef);
    if (existingClick.exists()) return;

    const batch = writeBatch(db);
    batch.set(clickRef, {
      userId: activeUser.uid,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'ads', adId), {
      clicksCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAdInFirestore(adId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(adId)) return;
  const path = `ads/${adId}`;
  try {
    await deleteQueryDocsPaginated((pageSize) =>
      query(collection(db, 'ads', adId, 'clicks'), limit(pageSize))
    );
    await deleteDoc(doc(db, 'ads', adId));
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ================= BIBLE PLATFORM FIRESTORE HELPERS =================

export function makeBibleVerseNoteId(bookName: string, chapter: number, verse: number): string {
  const safeBook = bookName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'book';
  return `v_${safeBook}_${chapter}_${verse}`;
}

export function subscribeMyBibleNotes(
  userId: string,
  onData: (items: BibleNoteRecord[]) => void
): () => void {
  const path = `users/${userId}/bible_notes`;
  const primaryQuery = query(
    collection(db, 'users', userId, 'bible_notes'),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc'),
    limit(150)
  );
  const fallbackQuery = query(
    collection(db, 'users', userId, 'bible_notes'),
    where('userId', '==', userId),
    limit(150)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: BibleNoteRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const color =
            data.highlightColor === 'gold' ||
            data.highlightColor === 'blue' ||
            data.highlightColor === 'emerald' ||
            data.highlightColor === 'rose'
              ? (data.highlightColor as BibleHighlightColor)
              : undefined;
          return {
            id: d.id,
            userId: String(data.userId || userId),
            reference: String(data.reference || ''),
            bookName: String(data.bookName || 'Genesis'),
            chapter: Number(data.chapter || 1),
            verse: Number(data.verse || 1),
            verseText: String(data.verseText || ''),
            noteText: String(data.noteText || ''),
            ...(color ? { highlightColor: color } : {}),
            bookmarked: Boolean(data.bookmarked),
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    path,
    'userId+updatedAt'
  );
}

export async function upsertBibleNote(
  user: User,
  input: {
    reference: string;
    bookName: string;
    chapter: number;
    verse: number;
    verseText: string;
    noteText: string;
    highlightColor?: BibleHighlightColor;
    bookmarked: boolean;
  }
): Promise<void> {
  const noteId = makeBibleVerseNoteId(input.bookName, input.chapter, input.verse);
  const path = `users/${user.uid}/bible_notes/${noteId}`;
  const ref = doc(db, 'users', user.uid, 'bible_notes', noteId);
  try {
    const existingSnap = await getDoc(ref);
    const payload = {
      userId: user.uid,
      reference: input.reference.trim().slice(0, 80),
      bookName: input.bookName.trim().slice(0, 40),
      chapter: Math.max(1, Math.min(150, Math.floor(input.chapter))),
      verse: Math.max(1, Math.min(200, Math.floor(input.verse))),
      verseText: input.verseText.trim().slice(0, 1000),
      noteText: input.noteText.trim().slice(0, 1500),
      ...(input.highlightColor ? { highlightColor: input.highlightColor } : {}),
      bookmarked: Boolean(input.bookmarked),
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBibleNote(userId: string, noteId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(noteId)) return;
  const path = `users/${userId}/bible_notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'bible_notes', noteId));
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMyBibleProgress(
  userId: string,
  onData: (items: BibleProgressRecord[]) => void
): () => void {
  const path = `users/${userId}/bible_progress`;
  const q = query(
    collection(db, 'users', userId, 'bible_progress'),
    where('userId', '==', userId),
    limit(250)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: BibleProgressRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        const itemType =
          data.itemType === 'chapter' ||
          data.itemType === 'plan_day' ||
          data.itemType === 'study_lesson'
            ? data.itemType
            : 'plan_day';
        return {
          id: d.id,
          userId: String(data.userId || userId),
          itemType,
          itemKey: String(data.itemKey || ''),
          label: String(data.label || ''),
          completed: Boolean(data.completed),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => handleSnapshotError(error, OperationType.LIST, path)
  );
}

export async function setBibleProgressItem(
  userId: string,
  input: {
    itemType: 'chapter' | 'plan_day' | 'study_lesson';
    itemKey: string;
    label: string;
    completed: boolean;
  }
): Promise<void> {
  const safeKey = input.itemKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'item';
  const progressId = `${input.itemType}_${safeKey}`.slice(0, 120);
  const path = `users/${userId}/bible_progress/${progressId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'bible_progress', progressId), {
      userId,
      itemType: input.itemType,
      itemKey: input.itemKey.slice(0, 120),
      label: input.label.slice(0, 160),
      completed: Boolean(input.completed),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePublicBibleStudies(
  onData: (items: BibleCommunityStudy[]) => void
): () => void {
  const path = 'bible_studies';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(80)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(80)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: BibleCommunityStudy[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const questions = Array.isArray(data.questions)
            ? data.questions.filter((qItem): qItem is string => typeof qItem === 'string' && qItem.trim().length > 0)
            : [];
          return {
            id: d.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            title: String(data.title || 'Bible Study'),
            passageRef: String(data.passageRef || 'John 3'),
            book: String(data.book || 'John'),
            chapter: Number(data.chapter || 3),
            category: String(data.category || 'Scripture Study'),
            summary: String(data.summary || ''),
            questions,
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export async function createCommunityBibleStudy(
  user: User,
  input: {
    title: string;
    passageRef: string;
    book: string;
    chapter: number;
    category: string;
    summary: string;
    questions: string[];
  }
): Promise<string | null> {
  const title = input.title.trim().slice(0, 120);
  const summary = input.summary.trim().slice(0, 1200);
  const questions = input.questions
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, 10);
  if (title.length < 3 || summary.length < 5 || questions.length === 0) {
    return null;
  }

  const studyId = makeSafeId('bstudy');
  const path = `bible_studies/${studyId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const authorInitials = getInitials(authorName).slice(0, 4);

  try {
    await setDoc(doc(db, 'bible_studies', studyId), {
      authorId: user.uid,
      authorName,
      authorInitials,
      title,
      passageRef: input.passageRef.trim().slice(0, 80) || `${input.book} ${input.chapter}`,
      book: input.book.trim().slice(0, 40) || 'John',
      chapter: Math.max(1, Math.min(150, Math.floor(input.chapter || 1))),
      category: input.category.trim().slice(0, 60) || 'Fellowship Study',
      summary,
      questions,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return studyId;
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return null;
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function deleteCommunityBibleStudy(studyId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(studyId)) return;
  const path = `bible_studies/${studyId}`;
  try {
    await deleteQueryDocsPaginated((pageSize) =>
      query(
        collection(db, 'bible_studies', studyId, 'discussions'),
        where('studyId', '==', studyId),
        limit(pageSize)
      )
    );
    await deleteDoc(doc(db, 'bible_studies', studyId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export function subscribeBibleStudyDiscussions(
  studyId: string,
  onData: (items: BibleStudyDiscussionComment[]) => void
): () => void {
  const path = `bible_studies/${studyId}/discussions`;
  const primaryQuery = query(
    collection(db, 'bible_studies', studyId, 'discussions'),
    where('studyId', '==', studyId),
    orderBy('createdAt', 'asc'),
    limit(120)
  );
  const fallbackQuery = query(
    collection(db, 'bible_studies', studyId, 'discussions'),
    where('studyId', '==', studyId),
    limit(120)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: BibleStudyDiscussionComment[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            studyId: String(data.studyId || studyId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            text: String(data.text || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'studyId+createdAt'
  );
}

export async function addBibleStudyDiscussion(
  user: User,
  studyId: string,
  rawText: string
): Promise<void> {
  const text = rawText.trim().slice(0, 600);
  if (!text || !VIBE_LIMITS.ID_PATTERN.test(studyId)) return;
  const commentId = makeSafeId('bdisc');
  const path = `bible_studies/${studyId}/discussions/${commentId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const authorInitials = getInitials(authorName).slice(0, 4);

  try {
    await setDoc(doc(db, 'bible_studies', studyId, 'discussions', commentId), {
      studyId,
      authorId: user.uid,
      authorName,
      authorInitials,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeCommunityTriviaQuestions(
  onData: (items: BibleTriviaQuestion[]) => void
): () => void {
  const path = 'bible_trivia_questions';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(120)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(120)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: BibleTriviaQuestion[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const opts = Array.isArray(data.options)
            ? data.options.slice(0, 4).map((o) => String(o || ''))
            : ['', '', '', ''];
          while (opts.length < 4) opts.push('');
          const category = (data.category as Exclude<BibleTriviaCategory, 'All'>) || 'Old Testament';
          const difficulty = (data.difficulty as BibleTriviaDifficulty) || 'Medium';
          return {
            id: d.id,
            category,
            difficulty,
            question: String(data.question || ''),
            options: [opts[0], opts[1], opts[2], opts[3]] as [string, string, string, string],
            correctIndex: Math.max(0, Math.min(3, Number(data.correctIndex || 0))),
            reference: String(data.reference || ''),
            book: String(data.book || 'Genesis'),
            chapter: Number(data.chapter || 1),
            explanation: String(data.explanation || ''),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            isCommunity: true,
          };
        })
        .filter((item) => item.question.length > 0 && item.options.every((o) => o.length > 0));
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

export async function createCommunityTriviaQuestion(
  user: User,
  input: {
    category: Exclude<BibleTriviaCategory, 'All'>;
    difficulty: BibleTriviaDifficulty;
    question: string;
    options: [string, string, string, string];
    correctIndex: number;
    reference: string;
    book: string;
    chapter: number;
    explanation: string;
  }
): Promise<string | null> {
  const question = input.question.trim().slice(0, 320);
  const options = input.options.map((o) => o.trim().slice(0, 120)) as [string, string, string, string];
  const explanation = input.explanation.trim().slice(0, 400);
  if (question.length < 8 || options.some((o) => !o) || explanation.length < 5) {
    return null;
  }
  const questionId = makeSafeId('btrivia');
  const path = `bible_trivia_questions/${questionId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);

  try {
    await setDoc(doc(db, 'bible_trivia_questions', questionId), {
      authorId: user.uid,
      authorName,
      category: input.category,
      difficulty: input.difficulty,
      question,
      options,
      correctIndex: Math.max(0, Math.min(3, Math.floor(input.correctIndex))),
      reference: input.reference.trim().slice(0, 80) || `${input.book} ${input.chapter}`,
      book: input.book.trim().slice(0, 40) || 'John',
      chapter: Math.max(1, Math.min(150, Math.floor(input.chapter || 1))),
      explanation,
      visibility: 'public',
      createdAt: serverTimestamp(),
    });
    return questionId;
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return null;
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export function subscribeBibleTriviaLeaderboard(
  onData: (items: BibleTriviaScoreRecord[]) => void
): () => void {
  const path = 'bible_trivia_scores';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(80)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(80)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: BibleTriviaScoreRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: String(data.userId || ''),
            userName: String(data.userName || 'Member'),
            userInitials: String(data.userInitials || 'VB'),
            category: String(data.category || 'All'),
            difficulty: String(data.difficulty || 'Mixed'),
            score: Number(data.score || 0),
            totalQuestions: Number(data.totalQuestions || 10),
            streakBest: Number(data.streakBest || 0),
            visibility: 'public' as const,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => {
          const pctA = a.totalQuestions > 0 ? a.score / a.totalQuestions : 0;
          const pctB = b.totalQuestions > 0 ? b.score / b.totalQuestions : 0;
          if (pctB !== pctA) return pctB - pctA;
          if (b.score !== a.score) return b.score - a.score;
          return b.streakBest - a.streakBest;
        });
      onData(items);
    },
    path,
    'visibility+createdAt'
  );
}

// Bible Trivia scores are calculated and written exclusively by the trusted backend (/api/bible/trivia/finish).

// ================= DURABLE PRIVATE MESSAGING (dm_threads) =================

export function subscribeDmThreads(
  userId: string,
  onData: (threads: VibeDirectMessageThread[]) => void
): () => void {
  const path = 'dm_threads';
  const primaryQuery = query(
    collection(db, 'dm_threads'),
    where('participantIds', 'array-contains', userId),
    orderBy('updatedAt', 'desc'),
    limit(50)
  );
  const fallbackQuery = query(
    collection(db, 'dm_threads'),
    where('participantIds', 'array-contains', userId),
    limit(50)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const rows: VibeDirectMessageThread[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const participantIds = Array.isArray(data.participantIds)
            ? data.participantIds.map((v) => String(v || '')).filter(Boolean)
            : [];
          const participantNames = Array.isArray(data.participantNames)
            ? data.participantNames.map((v) => String(v || 'Member'))
            : [];
          return {
            id: d.id,
            title: String(data.title || participantNames.join(', ') || 'Direct Chat'),
            isGroup: Boolean(data.isGroup),
            createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
            participantIds,
            participantNames,
            lastMessageText: String(data.lastMessageText || ''),
            lastMessageAtMs:
              typeof data.lastMessageAtMs === 'number'
                ? data.lastMessageAtMs
                : toMillis(data.updatedAt),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
      onData(rows);
    },
    path,
    'participantIds+updatedAt'
  );
}

export function subscribeDmThreadMessages(
  threadId: string,
  userId: string,
  onData: (messages: VibeDirectMessage[]) => void
): () => void {
  const path = `dm_threads/${threadId}/messages`;
  const q = query(
    collection(db, 'dm_threads', threadId, 'messages'),
    where('threadId', '==', threadId),
    where('participantIds', 'array-contains', userId),
    orderBy('createdAt', 'asc'),
    limit(150)
  );
  // Firestore rules require both threadId and participantIds containment, so no
  // single-field fallback is permitted until the composite index is deployed.
  return subscribeWithIndexFallback(
    q,
    null,
    (snapshot) => {
      const items: VibeDirectMessage[] = snapshot.docs.map((d) => {
        const data = d.data();
        const senderName = String(data.senderName || 'Member');
        return {
          id: d.id,
          threadId: String(data.threadId || threadId),
          senderId: String(data.senderId || ''),
          senderName,
          senderInitials: getInitials(senderName),
          text: String(data.text || ''),
          createdAtMs: toMillis(data.createdAt),
        };
      });
      onData(items);
    },
    path,
    'threadId+participantIds+createdAt',
    () => onData([])
  );
}

export async function createOrFindDmThreadInFirestore(
  user: User,
  input: {
    targetIds: string[];
    targetNames: string[];
    title?: string;
    isGroup?: boolean;
    existingThreads?: VibeDirectMessageThread[];
  }
): Promise<VibeDirectMessageThread | null> {
  if (!isVerifiedFirebaseUser(user)) return null;
  const cleanTargetIds = Array.from(
    new Set(
      input.targetIds
        .map((id) => id.trim())
        .filter((id) => id !== user.uid && VIBE_LIMITS.ID_PATTERN.test(id))
    )
  ).slice(0, 19);
  if (cleanTargetIds.length === 0) return null;

  const participantIds = [user.uid, ...cleanTargetIds];
  const isGroup = Boolean(input.isGroup) || participantIds.length > 2;

  if (!isGroup && participantIds.length === 2 && input.existingThreads) {
    const existing = input.existingThreads.find(
      (t) =>
        !t.isGroup &&
        t.participantIds.length === 2 &&
        participantIds.every((pid) => t.participantIds.includes(pid))
    );
    if (existing) return existing;
  }

  const selfName = (user.displayName || user.email?.split('@')[0] || 'Member')
    .trim()
    .slice(0, 80);
  const participantNames = [
    selfName || 'Member',
    ...cleanTargetIds.map((_, idx) =>
      String(input.targetNames[idx] || 'Member').trim().slice(0, 80) || 'Member'
    ),
  ];
  const title = (
    input.title?.trim() ||
    participantNames.slice(1).join(', ') ||
    'Direct Chat'
  ).slice(0, 80);

  const threadId = makeSafeId('dm');
  const path = `dm_threads/${threadId}`;
  const nowMs = Date.now();
  try {
    await setDoc(doc(db, 'dm_threads', threadId), {
      title,
      isGroup,
      createdBy: user.uid,
      participantIds,
      participantNames,
      lastMessageText: 'Conversation started',
      lastMessageAtMs: nowMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: threadId,
      title,
      isGroup,
      createdBy: user.uid,
      participantIds,
      participantNames,
      lastMessageText: 'Conversation started',
      lastMessageAtMs: nowMs,
      createdAtMs: nowMs,
    };
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return null;
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function sendDmMessageInFirestore(
  user: User,
  thread: VibeDirectMessageThread,
  rawText: string
): Promise<VibeDirectMessage | null> {
  if (!isVerifiedFirebaseUser(user) || !VIBE_LIMITS.ID_PATTERN.test(thread.id)) return null;
  if (!thread.participantIds.includes(user.uid) || thread.participantIds.length < 2) return null;

  const text = rawText.trim().slice(0, VIBE_LIMITS.DM_TEXT_MAX);
  if (!text) return null;

  const msgId = makeSafeId('dmsg');
  const path = `dm_threads/${thread.id}/messages/${msgId}`;
  const senderName = (user.displayName || user.email?.split('@')[0] || 'Member')
    .trim()
    .slice(0, VIBE_LIMITS.AUTHOR_NAME_MAX) || 'Member';
  const nowMs = Date.now();

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'dm_threads', thread.id, 'messages', msgId), {
      threadId: thread.id,
      senderId: user.uid,
      senderName,
      participantIds: thread.participantIds.slice(0, 20),
      text,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'dm_threads', thread.id), {
      lastMessageText: text,
      lastMessageAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      id: msgId,
      threadId: thread.id,
      senderId: user.uid,
      senderName,
      senderInitials: getInitials(senderName),
      text,
      createdAtMs: nowMs,
    };
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return null;
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function deleteDmThreadAndHistory(threadId: string, userId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(threadId) || !VIBE_LIMITS.ID_PATTERN.test(userId)) return;
  const path = `dm_threads/${threadId}`;
  try {
    await deleteQueryDocsPaginated((pageSize) =>
      query(
        collection(db, 'dm_threads', threadId, 'messages'),
        where('threadId', '==', threadId),
        where('participantIds', 'array-contains', userId),
        limit(pageSize)
      )
    );
    await deleteDoc(doc(db, 'dm_threads', threadId));
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function migrateLegacyDmThreadsToFirestore(
  user: User,
  threads: VibeDirectMessageThread[],
  messagesByThread: Record<string, VibeDirectMessage[]>
): Promise<number> {
  if (!isVerifiedFirebaseUser(user) || !Array.isArray(threads) || threads.length === 0) {
    return 0;
  }
  let migratedCount = 0;

  for (const thread of threads.slice(0, 25)) {
    if (!VIBE_LIMITS.ID_PATTERN.test(thread.id)) continue;
    const validIds = Array.from(
      new Set(
        (thread.participantIds || []).filter((id) => VIBE_LIMITS.ID_PATTERN.test(id))
      )
    ).slice(0, 20);
    if (validIds.length < 2 || !validIds.includes(user.uid)) continue;

    const alignedNames = validIds.map((pid, idx) => {
      const candidate = String(thread.participantNames?.[idx] || '').trim().slice(0, 80);
      if (candidate) return candidate;
      return pid === user.uid
        ? (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80)
        : 'Member';
    });

    const threadRef = doc(db, 'dm_threads', thread.id);
    try {
      const snap = await getDoc(threadRef);
      if (!snap.exists()) {
        await setDoc(threadRef, {
          title: (thread.title || alignedNames.join(', ') || 'Direct Chat').slice(0, 80),
          isGroup: Boolean(thread.isGroup) || validIds.length > 2,
          createdBy: user.uid,
          participantIds: validIds,
          participantNames: alignedNames,
          lastMessageText: (thread.lastMessageText || '').slice(0, VIBE_LIMITS.DM_TEXT_MAX),
          lastMessageAtMs: Math.max(0, Math.floor(Number(thread.lastMessageAtMs || Date.now()))),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        migratedCount += 1;
      }

      const threadMsgs = Array.isArray(messagesByThread[thread.id])
        ? messagesByThread[thread.id]
        : [];
      for (const msg of threadMsgs.slice(-50)) {
        if (msg.senderId !== user.uid || !VIBE_LIMITS.ID_PATTERN.test(msg.id)) continue;
        const text = (msg.text || '').trim().slice(0, VIBE_LIMITS.DM_TEXT_MAX);
        if (!text) continue;
        const msgRef = doc(db, 'dm_threads', thread.id, 'messages', msg.id);
        const msgSnap = await getDoc(msgRef);
        if (!msgSnap.exists()) {
          await setDoc(msgRef, {
            threadId: thread.id,
            senderId: user.uid,
            senderName: (msg.senderName || user.displayName || 'Member').slice(
              0,
              VIBE_LIMITS.AUTHOR_NAME_MAX
            ),
            participantIds: validIds,
            text,
            createdAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Skip thread on transient error so migration never blocks inbox rendering
    }
  }

  return migratedCount;
}

// ================= HOMECELL CHRISTIAN FELLOWSHIP HELPERS =================

function mapHomecellRoomDoc(id: string, data: DocumentData): HomecellRoom {
  return {
    id,
    name: String(data.name || 'Homecell Fellowship'),
    description: String(data.description || ''),
    studyTopic: String(data.studyTopic || 'Scripture Fellowship'),
    leaderId: String(data.leaderId || data.ownerId || ''),
    leaderName: String(data.leaderName || data.ownerName || 'Leader'),
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || 'Owner'),
    imageUrl: typeof data.imageUrl === 'string' && data.imageUrl ? data.imageUrl : undefined,
    visibility: data.visibility === 'private' ? 'private' : 'public',
    maxParticipants: Math.max(2, Math.min(250, Number(data.maxParticipants || 50))),
    nextMeetingAtMs: Number(data.nextMeetingAtMs || 0),
    nextMeetingTitle:
      typeof data.nextMeetingTitle === 'string' && data.nextMeetingTitle
        ? data.nextMeetingTitle
        : undefined,
    memberCount: Math.max(1, Number(data.memberCount || 1)),
    activeLiveSessionId:
      typeof data.activeLiveSessionId === 'string' && data.activeLiveSessionId
        ? data.activeLiveSessionId
        : undefined,
    activeCallRoomId:
      typeof data.activeCallRoomId === 'string' && data.activeCallRoomId
        ? data.activeCallRoomId
        : undefined,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function uploadHomecellCoverImage(userId: string, file: File): Promise<string> {
  const mime = (file.type || '').trim().toLowerCase();
  const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowedTypes.includes(mime)) {
    throw new Error('Please upload a PNG, JPG, or WEBP image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Homecell cover image must be 5 MB or smaller.');
  }

  const contentType = mime === 'image/jpg' ? 'image/jpeg' : mime;
  const safeDataUrl = await resizeImageFileToDataUrl(file, 960, 0.82);

  try {
    const ext = mime.includes('png')
      ? 'png'
      : mime.includes('webp')
        ? 'webp'
        : 'jpg';
    const fileRef = storageRef(storage, `homecells/${userId}/cover_${Date.now()}.${ext}`);
    await uploadBytes(fileRef, file, { contentType });
    const url = await getDownloadURL(fileRef);
    if (url && url.length <= VIBE_LIMITS.HOMECELL_IMAGE_MAX) {
      return url;
    }
  } catch {
    // Fall back to compressed image data URI if Storage CORS/bucket is not yet initialized
  }
  if (safeDataUrl.length <= VIBE_LIMITS.HOMECELL_IMAGE_MAX) {
    return safeDataUrl;
  }
  const smallerDataUrl = await resizeImageFileToDataUrl(file, 640, 0.7);
  if (smallerDataUrl.length <= VIBE_LIMITS.HOMECELL_IMAGE_MAX) {
    return smallerDataUrl;
  }
  throw new Error('Homecell cover image is too large. Please choose a smaller image.');
}

export function subscribePublicHomecells(onData: (rooms: HomecellRoom[]) => void): () => void {
  const path = 'homecells';
  const primaryQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    orderBy('updatedAt', 'desc'),
    limit(60)
  );
  const fallbackQuery = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(60)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items = snapshot.docs
        .map((d) => mapHomecellRoomDoc(d.id, d.data()))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    path,
    'visibility+updatedAt'
  );
}

export function subscribeMyHomecellMemberships(
  userId: string,
  onData: (items: HomecellMember[]) => void
): () => void {
  const path = `collectionGroup:members:${userId}`;
  const primaryQuery = query(
    collectionGroup(db, 'members'),
    where('userId', '==', userId),
    orderBy('joinedAt', 'desc'),
    limit(50)
  );
  const fallbackQuery = query(
    collectionGroup(db, 'members'),
    where('userId', '==', userId),
    limit(50)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: HomecellMember[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const role = (data.role as HomecellRole) || 'member';
          return {
            homecellId: String(data.homecellId || d.ref.parent.parent?.id || ''),
            userId: String(data.userId || userId),
            displayName: String(data.displayName || 'Member'),
            initials: String(data.initials || 'VB'),
            photoUrl: typeof data.photoUrl === 'string' && data.photoUrl ? data.photoUrl : undefined,
            role,
            joinedAtMs: toMillis(data.joinedAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.joinedAtMs - a.joinedAtMs);
      onData(items);
    },
    path,
    'userId+joinedAt',
    () => onData([])
  );
}

export function subscribeMyHomecellInvites(
  userId: string,
  onData: (items: HomecellJoinRequest[]) => void
): () => void {
  const path = `collectionGroup:requests:${userId}`;
  const primaryQuery = query(
    collectionGroup(db, 'requests'),
    where('userId', '==', userId),
    where('status', '==', 'pending'),
    orderBy('updatedAt', 'desc'),
    limit(30)
  );
  const fallbackQuery = query(
    collectionGroup(db, 'requests'),
    where('userId', '==', userId),
    limit(60)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: HomecellJoinRequest[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            homecellId: String(data.homecellId || d.ref.parent.parent?.id || ''),
            userId: String(data.userId || userId),
            displayName: String(data.displayName || 'Member'),
            initials: String(data.initials || 'VB'),
            photoUrl: typeof data.photoUrl === 'string' && data.photoUrl ? data.photoUrl : undefined,
            kind: (data.kind === 'invite' ? 'invite' : 'request') as 'invite' | 'request',
            invitedBy: typeof data.invitedBy === 'string' ? data.invitedBy : undefined,
            invitedByName: typeof data.invitedByName === 'string' ? data.invitedByName : undefined,
            message: String(data.message || ''),
            status: (
              data.status === 'approved' || data.status === 'rejected'
                ? data.status
                : 'pending'
            ) as 'pending' | 'approved' | 'rejected',
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .filter((item) => item.status === 'pending')
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onData(items);
    },
    path,
    'userId+status+updatedAt',
    () => onData([])
  );
}

export async function fetchHomecellById(homecellId: string): Promise<HomecellRoom | null> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) return null;
  const path = `homecells/${homecellId}`;
  try {
    const snap = await getDoc(doc(db, 'homecells', homecellId));
    if (!snap.exists()) return null;
    return mapHomecellRoomDoc(snap.id, snap.data());
  } catch (error) {
    if (isFirestoreOfflineOrUnavailableError(error)) return null;
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export function subscribeHomecellById(
  homecellId: string,
  onData: (room: HomecellRoom | null) => void
): () => void {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) {
    onData(null);
    return () => {};
  }
  const path = `homecells/${homecellId}`;
  return onSnapshot(
    doc(db, 'homecells', homecellId),
    (snap) => {
      onData(snap.exists() ? mapHomecellRoomDoc(snap.id, snap.data()) : null);
    },
    (error) => handleSnapshotError(error, OperationType.GET, path)
  );
}

export async function createHomecellRoom(
  user: User,
  input: {
    name: string;
    description: string;
    studyTopic: string;
    leaderName?: string;
    imageUrl?: string;
    visibility: HomecellVisibility;
    maxParticipants: number;
    nextMeetingAtMs?: number;
    nextMeetingTitle?: string;
  }
): Promise<string | null> {
  const name = input.name.trim().slice(0, VIBE_LIMITS.HOMECELL_NAME_MAX);
  const description = input.description.trim().slice(0, VIBE_LIMITS.HOMECELL_DESC_MAX);
  const studyTopic = input.studyTopic.trim().slice(0, VIBE_LIMITS.HOMECELL_TOPIC_MAX);
  if (name.length < 2 || description.length < 4 || studyTopic.length < 2) {
    return null;
  }

  const homecellId = makeSafeId('hc');
  const path = `homecells/${homecellId}`;
  const ownerName = (user.displayName || user.email?.split('@')[0] || 'Host').slice(0, 80);
  const leaderName = (input.leaderName?.trim() || ownerName).slice(0, 80);
  const initials = getInitials(ownerName).slice(0, 4);
  const photoUrl = user.photoURL ? user.photoURL.slice(0, 500) : undefined;
  const maxParticipants = Math.max(2, Math.min(250, Math.floor(input.maxParticipants || 50)));
  const nextMeetingAtMs = Math.max(0, Math.floor(input.nextMeetingAtMs || 0));
  const nextMeetingTitle = (input.nextMeetingTitle || '').trim().slice(0, 120);
  const imageUrl =
    input.imageUrl && input.imageUrl.length <= VIBE_LIMITS.HOMECELL_IMAGE_MAX
      ? input.imageUrl
      : undefined;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'homecells', homecellId), {
      name,
      description,
      studyTopic,
      leaderId: user.uid,
      leaderName,
      ownerId: user.uid,
      ownerName,
      ...(imageUrl ? { imageUrl } : {}),
      visibility: input.visibility === 'private' ? 'private' : 'public',
      maxParticipants,
      nextMeetingAtMs,
      ...(nextMeetingTitle ? { nextMeetingTitle } : {}),
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'homecells', homecellId, 'members', user.uid), {
      homecellId,
      userId: user.uid,
      displayName: ownerName,
      initials,
      ...(photoUrl ? { photoUrl } : {}),
      role: 'owner',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (nextMeetingAtMs > 0) {
      const meetingId = makeSafeId('hcmt');
      batch.set(doc(db, 'homecells', homecellId, 'meetings', meetingId), {
        homecellId,
        title: (nextMeetingTitle || `${name} Fellowship`).slice(0, 120),
        topic: studyTopic,
        scheduledAtMs: nextMeetingAtMs,
        meetingMode: 'group_video',
        createdBy: user.uid,
        createdByName: ownerName,
        status: 'scheduled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return homecellId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function updateHomecellRoom(
  homecellId: string,
  input: {
    name?: string;
    description?: string;
    studyTopic?: string;
    leaderId?: string;
    leaderName?: string;
    imageUrl?: string | null;
    visibility?: HomecellVisibility;
    maxParticipants?: number;
    nextMeetingAtMs?: number;
    nextMeetingTitle?: string | null;
  }
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) return;
  const path = `homecells/${homecellId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof input.name === 'string') {
    const clean = input.name.trim().slice(0, VIBE_LIMITS.HOMECELL_NAME_MAX);
    if (clean.length >= 2) payload.name = clean;
  }
  if (typeof input.description === 'string') {
    const clean = input.description.trim().slice(0, VIBE_LIMITS.HOMECELL_DESC_MAX);
    if (clean.length >= 4) payload.description = clean;
  }
  if (typeof input.studyTopic === 'string') {
    const clean = input.studyTopic.trim().slice(0, VIBE_LIMITS.HOMECELL_TOPIC_MAX);
    if (clean.length >= 2) payload.studyTopic = clean;
  }
  if (typeof input.leaderId === 'string' && VIBE_LIMITS.ID_PATTERN.test(input.leaderId)) {
    payload.leaderId = input.leaderId;
  }
  if (typeof input.leaderName === 'string' && input.leaderName.trim()) {
    payload.leaderName = input.leaderName.trim().slice(0, 80);
  }
  if (input.imageUrl === null) {
    payload.imageUrl = deleteField();
  } else if (typeof input.imageUrl === 'string' && input.imageUrl.length <= VIBE_LIMITS.HOMECELL_IMAGE_MAX) {
    payload.imageUrl = input.imageUrl;
  }
  if (input.visibility) {
    payload.visibility = input.visibility;
  }
  if (typeof input.maxParticipants === 'number') {
    payload.maxParticipants = Math.max(2, Math.min(250, Math.floor(input.maxParticipants)));
  }
  if (typeof input.nextMeetingAtMs === 'number') {
    payload.nextMeetingAtMs = Math.max(0, Math.floor(input.nextMeetingAtMs));
  }
  if (input.nextMeetingTitle === null) {
    payload.nextMeetingTitle = deleteField();
  } else if (typeof input.nextMeetingTitle === 'string') {
    payload.nextMeetingTitle = input.nextMeetingTitle.trim().slice(0, 120);
  }

  try {
    await updateDoc(doc(db, 'homecells', homecellId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHomecellRoom(homecellId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) return;
  const path = `homecells/${homecellId}`;
  try {
    const discussionsSnap = await getDocs(
      query(
        collection(db, 'homecells', homecellId, 'discussions'),
        where('homecellId', '==', homecellId),
        limit(200)
      )
    );
    for (const dDoc of discussionsSnap.docs) {
      await deleteQueryDocsPaginated((pageSize) =>
        query(
          collection(db, 'homecells', homecellId, 'discussions', dDoc.id, 'reactions'),
          where('targetId', '==', dDoc.id),
          limit(pageSize)
        )
      );
    }
    const prayersSnap = await getDocs(
      query(
        collection(db, 'homecells', homecellId, 'prayers'),
        where('homecellId', '==', homecellId),
        limit(200)
      )
    );
    for (const pDoc of prayersSnap.docs) {
      await Promise.all([
        deleteQueryDocsPaginated((pageSize) =>
          query(
            collection(db, 'homecells', homecellId, 'prayers', pDoc.id, 'comments'),
            where('prayerId', '==', pDoc.id),
            limit(pageSize)
          )
        ),
        deleteQueryDocsPaginated((pageSize) =>
          query(collection(db, 'homecells', homecellId, 'prayers', pDoc.id, 'supporters'), limit(pageSize))
        ),
        deleteQueryDocsPaginated((pageSize) =>
          query(
            collection(db, 'homecells', homecellId, 'prayers', pDoc.id, 'reactions'),
            where('targetId', '==', pDoc.id),
            limit(pageSize)
          )
        ),
      ]);
    }
    await Promise.all([
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'homecells', homecellId, 'discussions'), where('homecellId', '==', homecellId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'homecells', homecellId, 'prayers'), where('homecellId', '==', homecellId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'homecells', homecellId, 'meetings'), where('homecellId', '==', homecellId), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'homecells', homecellId, 'requests'), where('homecellId', '==', homecellId), limit(pageSize))
      ),
    ]);
    // Delete all remaining members (including owner) and the homecell room in one atomic batch
    // so Firestore security rules can verify !existsAfter(homecells/{homecellId}).
    const membersSnap = await getDocs(
      query(collection(db, 'homecells', homecellId, 'members'), where('homecellId', '==', homecellId), limit(450))
    );
    const finalBatch = writeBatch(db);
    membersSnap.docs.forEach((mDoc) => finalBatch.delete(mDoc.ref));
    finalBatch.delete(doc(db, 'homecells', homecellId));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomecellMembers(
  homecellId: string,
  onData: (members: HomecellMember[]) => void
): () => void {
  const path = `homecells/${homecellId}/members`;
  const primaryQuery = query(
    collection(db, 'homecells', homecellId, 'members'),
    where('homecellId', '==', homecellId),
    orderBy('joinedAt', 'asc'),
    limit(250)
  );
  const fallbackQuery = query(
    collection(db, 'homecells', homecellId, 'members'),
    where('homecellId', '==', homecellId),
    limit(250)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const rank: Record<HomecellRole, number> = {
        owner: 0,
        leader: 1,
        moderator: 2,
        member: 3,
      };
      const items: HomecellMember[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            homecellId: String(data.homecellId || homecellId),
            userId: String(data.userId || d.id),
            displayName: String(data.displayName || 'Member'),
            initials: String(data.initials || 'VB'),
            photoUrl: typeof data.photoUrl === 'string' && data.photoUrl ? data.photoUrl : undefined,
            role: (data.role as HomecellRole) || 'member',
            joinedAtMs: toMillis(data.joinedAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => rank[a.role] - rank[b.role] || a.joinedAtMs - b.joinedAtMs);
      onData(items);
    },
    path,
    'homecellId+joinedAt'
  );
}

export async function joinPublicHomecell(homecellId: string, user: User): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) return;
  const path = `homecells/${homecellId}/members/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const initials = getInitials(displayName).slice(0, 4);
  const photoUrl = user.photoURL ? user.photoURL.slice(0, 500) : undefined;
  try {
    const hcRef = doc(db, 'homecells', homecellId);
    const memberRef = doc(db, 'homecells', homecellId, 'members', user.uid);
    const [hcSnap, memberSnap] = await Promise.all([getDoc(hcRef), getDoc(memberRef)]);
    if (!hcSnap.exists() || memberSnap.exists()) return;
    const hcData = hcSnap.data();
    if (Number(hcData.memberCount || 0) >= Number(hcData.maxParticipants || 50)) {
      throw new Error('This Homecell group has reached its maximum participant limit.');
    }

    const batch = writeBatch(db);
    batch.set(memberRef, {
      homecellId,
      userId: user.uid,
      displayName,
      initials,
      ...(photoUrl ? { photoUrl } : {}),
      role: 'member',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(hcRef, {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function leaveHomecell(homecellId: string, userId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(userId)) return;
  const path = `homecells/${homecellId}/members/${userId}`;
  try {
    const hcRef = doc(db, 'homecells', homecellId);
    const memberRef = doc(db, 'homecells', homecellId, 'members', userId);
    const [hcSnap, memberSnap] = await Promise.all([getDoc(hcRef), getDoc(memberRef)]);
    if (!hcSnap.exists() || !memberSnap.exists()) return;
    if (hcSnap.data().ownerId === userId || memberSnap.data().role === 'owner') {
      throw new Error('The Homecell Owner cannot leave without deleting the room.');
    }

    const batch = writeBatch(db);
    batch.delete(memberRef);
    if (Number(hcSnap.data().memberCount || 1) > 1) {
      batch.update(hcRef, {
        memberCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomecellRequests(
  homecellId: string,
  onData: (items: HomecellJoinRequest[]) => void
): () => void {
  const path = `homecells/${homecellId}/requests`;
  const primaryQuery = query(
    collection(db, 'homecells', homecellId, 'requests'),
    where('homecellId', '==', homecellId),
    where('status', '==', 'pending'),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  const fallbackQuery = query(
    collection(db, 'homecells', homecellId, 'requests'),
    where('homecellId', '==', homecellId),
    limit(100)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: HomecellJoinRequest[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            homecellId: String(data.homecellId || homecellId),
            userId: String(data.userId || d.id),
            displayName: String(data.displayName || 'Member'),
            initials: String(data.initials || 'VB'),
            photoUrl: typeof data.photoUrl === 'string' && data.photoUrl ? data.photoUrl : undefined,
            kind: (data.kind === 'invite' ? 'invite' : 'request') as 'invite' | 'request',
            invitedBy: typeof data.invitedBy === 'string' ? data.invitedBy : undefined,
            invitedByName: typeof data.invitedByName === 'string' ? data.invitedByName : undefined,
            message: String(data.message || ''),
            status: (
              data.status === 'approved' || data.status === 'rejected'
                ? data.status
                : 'pending'
            ) as 'pending' | 'approved' | 'rejected',
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .filter((item) => item.status === 'pending')
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'homecellId+status+createdAt'
  );
}

export function subscribeMyHomecellRequestStatus(
  homecellId: string,
  userId: string,
  onData: (req: HomecellJoinRequest | null) => void
): () => void {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(userId)) {
    onData(null);
    return () => {};
  }
  const path = `homecells/${homecellId}/requests/${userId}`;
  return onSnapshot(
    doc(db, 'homecells', homecellId, 'requests', userId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        homecellId: String(data.homecellId || homecellId),
        userId: String(data.userId || userId),
        displayName: String(data.displayName || 'Member'),
        initials: String(data.initials || 'VB'),
        photoUrl: typeof data.photoUrl === 'string' && data.photoUrl ? data.photoUrl : undefined,
        kind: data.kind === 'invite' ? 'invite' : 'request',
        invitedBy: typeof data.invitedBy === 'string' ? data.invitedBy : undefined,
        invitedByName: typeof data.invitedByName === 'string' ? data.invitedByName : undefined,
        message: String(data.message || ''),
        status:
          data.status === 'approved' || data.status === 'rejected'
            ? data.status
            : 'pending',
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      });
    },
    (error) => handleSnapshotError(error, OperationType.GET, path)
  );
}

export async function requestJoinHomecell(
  homecellId: string,
  user: User,
  rawMessage = ''
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) return;
  const path = `homecells/${homecellId}/requests/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const initials = getInitials(displayName).slice(0, 4);
  const photoUrl = user.photoURL ? user.photoURL.slice(0, 500) : undefined;
  const message = rawMessage.trim().slice(0, 300) || 'Would love to join this Homecell fellowship.';

  try {
    const reqRef = doc(db, 'homecells', homecellId, 'requests', user.uid);
    const existing = await getDoc(reqRef);
    if (existing.exists() && existing.data().status === 'rejected') {
      await updateDoc(reqRef, {
        kind: 'request',
        message,
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
      return;
    }
    if (existing.exists() && existing.data().status === 'pending') return;

    await setDoc(reqRef, {
      homecellId,
      userId: user.uid,
      displayName,
      initials,
      ...(photoUrl ? { photoUrl } : {}),
      kind: 'request',
      message,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function inviteUserToHomecell(
  homecellId: string,
  inviterUser: User,
  targetProfile: VibePublicProfile,
  homecellName: string,
  rawMessage = ''
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(targetProfile.uid)) {
    return;
  }
  const path = `homecells/${homecellId}/requests/${targetProfile.uid}`;
  const inviterName = (inviterUser.displayName || inviterUser.email?.split('@')[0] || 'Host').slice(0, 80);
  const message =
    rawMessage.trim().slice(0, 300) ||
    `Invited you to join ${homecellName.slice(0, 80)} Homecell.`;

  try {
    const reqRef = doc(db, 'homecells', homecellId, 'requests', targetProfile.uid);
    const existing = await getDoc(reqRef);
    if (existing.exists() && existing.data().status === 'pending') return;

    if (existing.exists() && existing.data().status === 'rejected') {
      await updateDoc(reqRef, {
        kind: 'invite',
        invitedBy: inviterUser.uid,
        invitedByName: inviterName,
        message,
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(reqRef, {
        homecellId,
        userId: targetProfile.uid,
        displayName: targetProfile.displayName.slice(0, 80),
        initials: targetProfile.initials.slice(0, 4),
        kind: 'invite',
        invitedBy: inviterUser.uid,
        invitedByName: inviterName,
        message,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await createUserNotification(targetProfile.uid, inviterUser, {
      type: 'homecell_invite',
      targetCollection: 'homecells',
      targetId: homecellId,
      message: `invited you to join "${homecellName.slice(0, 60)}" Homecell`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function respondToHomecellInvite(
  homecellId: string,
  user: User,
  accept: boolean
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId)) return;
  const path = `homecells/${homecellId}/requests/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const initials = getInitials(displayName).slice(0, 4);
  const photoUrl = user.photoURL ? user.photoURL.slice(0, 500) : undefined;

  try {
    const reqRef = doc(db, 'homecells', homecellId, 'requests', user.uid);
    const hcRef = doc(db, 'homecells', homecellId);
    const memberRef = doc(db, 'homecells', homecellId, 'members', user.uid);

    if (!accept) {
      await updateDoc(reqRef, {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const [hcSnap, memberSnap] = await Promise.all([getDoc(hcRef), getDoc(memberRef)]);
    if (!hcSnap.exists()) return;
    const batch = writeBatch(db);
    batch.update(reqRef, {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    if (!memberSnap.exists()) {
      if (Number(hcSnap.data().memberCount || 0) >= Number(hcSnap.data().maxParticipants || 50)) {
        throw new Error('This Homecell group is currently at full capacity.');
      }
      batch.set(memberRef, {
        homecellId,
        userId: user.uid,
        displayName,
        initials,
        ...(photoUrl ? { photoUrl } : {}),
        role: 'member',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(hcRef, {
        memberCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function approveHomecellJoinRequest(
  homecellId: string,
  reqItem: HomecellJoinRequest,
  actorUser: User,
  homecellName: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(reqItem.userId)) {
    return;
  }
  const path = `homecells/${homecellId}/requests/${reqItem.userId}`;
  try {
    const reqRef = doc(db, 'homecells', homecellId, 'requests', reqItem.userId);
    const memberRef = doc(db, 'homecells', homecellId, 'members', reqItem.userId);
    const hcRef = doc(db, 'homecells', homecellId);
    const [hcSnap, memberSnap] = await Promise.all([getDoc(hcRef), getDoc(memberRef)]);
    if (!hcSnap.exists()) return;

    const batch = writeBatch(db);
    batch.update(reqRef, {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    if (!memberSnap.exists()) {
      if (Number(hcSnap.data().memberCount || 0) >= Number(hcSnap.data().maxParticipants || 50)) {
        throw new Error('This Homecell group has reached maximum participants.');
      }
      batch.set(memberRef, {
        homecellId,
        userId: reqItem.userId,
        displayName: reqItem.displayName.slice(0, 80),
        initials: reqItem.initials.slice(0, 4),
        ...(reqItem.photoUrl ? { photoUrl: reqItem.photoUrl.slice(0, 500) } : {}),
        role: 'member',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(hcRef, {
        memberCount: increment(1),
        lastModeratedUid: reqItem.userId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await createUserNotification(reqItem.userId, actorUser, {
      type: 'homecell_approved',
      targetCollection: 'homecells',
      targetId: homecellId,
      message: `approved your membership in "${homecellName.slice(0, 60)}" Homecell`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function rejectHomecellJoinRequest(
  homecellId: string,
  targetUserId: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(targetUserId)) {
    return;
  }
  const path = `homecells/${homecellId}/requests/${targetUserId}`;
  try {
    await updateDoc(doc(db, 'homecells', homecellId, 'requests', targetUserId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHomecellMemberRole(
  homecellId: string,
  targetUserId: string,
  role: Exclude<HomecellRole, 'owner'>
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(targetUserId)) {
    return;
  }
  const path = `homecells/${homecellId}/members/${targetUserId}`;
  try {
    await updateDoc(doc(db, 'homecells', homecellId, 'members', targetUserId), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeHomecellMember(
  homecellId: string,
  targetUserId: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(targetUserId)) {
    return;
  }
  const path = `homecells/${homecellId}/members/${targetUserId}`;
  try {
    const hcRef = doc(db, 'homecells', homecellId);
    const memberRef = doc(db, 'homecells', homecellId, 'members', targetUserId);
    const [hcSnap, memberSnap] = await Promise.all([getDoc(hcRef), getDoc(memberRef)]);
    if (!hcSnap.exists() || !memberSnap.exists()) return;
    if (memberSnap.data().role === 'owner') return;

    const batch = writeBatch(db);
    batch.delete(memberRef);
    if (Number(hcSnap.data().memberCount || 1) > 1) {
      batch.update(hcRef, {
        memberCount: increment(-1),
        lastModeratedUid: targetUserId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomecellMeetings(
  homecellId: string,
  onData: (items: HomecellMeeting[]) => void
): () => void {
  const path = `homecells/${homecellId}/meetings`;
  const primaryQuery = query(
    collection(db, 'homecells', homecellId, 'meetings'),
    where('homecellId', '==', homecellId),
    orderBy('scheduledAtMs', 'asc'),
    limit(60)
  );
  const fallbackQuery = query(
    collection(db, 'homecells', homecellId, 'meetings'),
    where('homecellId', '==', homecellId),
    limit(60)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: HomecellMeeting[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const mode: HomecellMeetingMode =
            data.meetingMode === 'live_stream' || data.meetingMode === 'audio_only'
              ? data.meetingMode
              : 'group_video';
          return {
            id: d.id,
            homecellId: String(data.homecellId || homecellId),
            title: String(data.title || 'Homecell Meeting'),
            topic: String(data.topic || 'Scripture Fellowship'),
            scheduledAtMs: Number(data.scheduledAtMs || Date.now()),
            meetingMode: mode,
            announcementNote:
              typeof data.announcementNote === 'string' && data.announcementNote
                ? data.announcementNote
                : undefined,
            createdBy: String(data.createdBy || ''),
            createdByName: String(data.createdByName || 'Leader'),
            status: (
              data.status === 'live' || data.status === 'ended' ? data.status : 'scheduled'
            ) as 'scheduled' | 'live' | 'ended',
            linkedRoomId:
              typeof data.linkedRoomId === 'string' && data.linkedRoomId
                ? data.linkedRoomId
                : undefined,
            createdAtMs: toMillis(data.createdAt),
            updatedAtMs: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
      onData(items);
    },
    path,
    'homecellId+scheduledAtMs'
  );
}

export async function createHomecellMeeting(
  homecell: HomecellRoom,
  actorUser: User,
  memberIdsToNotify: string[],
  input: {
    title: string;
    topic: string;
    scheduledAtMs: number;
    meetingMode: HomecellMeetingMode;
    announcementNote?: string;
  }
): Promise<string | null> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecell.id)) return null;
  const title = input.title.trim().slice(0, 120);
  const topic = input.topic.trim().slice(0, 140);
  if (title.length < 2 || topic.length < 2 || input.scheduledAtMs <= 0) return null;

  const meetingId = makeSafeId('hcmt');
  const path = `homecells/${homecell.id}/meetings/${meetingId}`;
  const createdByName = (actorUser.displayName || actorUser.email?.split('@')[0] || 'Leader').slice(0, 80);
  const note = (input.announcementNote || '').trim().slice(0, 400);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'homecells', homecell.id, 'meetings', meetingId), {
      homecellId: homecell.id,
      title,
      topic,
      scheduledAtMs: Math.floor(input.scheduledAtMs),
      meetingMode: input.meetingMode,
      ...(note ? { announcementNote: note } : {}),
      createdBy: actorUser.uid,
      createdByName,
      status: 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'homecells', homecell.id), {
      nextMeetingAtMs: Math.floor(input.scheduledAtMs),
      nextMeetingTitle: title,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const dateLabel = new Date(input.scheduledAtMs).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const recipients = Array.from(new Set(memberIdsToNotify))
      .filter((uid) => uid && uid !== actorUser.uid)
      .slice(0, 35);
    await Promise.all(
      recipients.map((uid) =>
        createUserNotification(uid, actorUser, {
          type: note ? 'homecell_announcement' : 'homecell_meeting',
          targetCollection: 'homecells',
          targetId: homecell.id,
          message: note
            ? `posted a ${homecell.name.slice(0, 32)} announcement for "${title}" (${dateLabel}): "${note.slice(0, 60)}"`
            : `scheduled "${title}" in ${homecell.name.slice(0, 40)} on ${dateLabel}`,
        })
      )
    );
    return meetingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function updateHomecellMeetingStatus(
  homecellId: string,
  meetingId: string,
  status: 'scheduled' | 'live' | 'ended',
  linkedRoomId?: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(meetingId)) return;
  const path = `homecells/${homecellId}/meetings/${meetingId}`;
  try {
    await updateDoc(doc(db, 'homecells', homecellId, 'meetings', meetingId), {
      status,
      ...(linkedRoomId && VIBE_LIMITS.ID_PATTERN.test(linkedRoomId) ? { linkedRoomId } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHomecellMeeting(homecellId: string, meetingId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(meetingId)) return;
  const path = `homecells/${homecellId}/meetings/${meetingId}`;
  try {
    await deleteDoc(doc(db, 'homecells', homecellId, 'meetings', meetingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomecellDiscussions(
  homecellId: string,
  onData: (items: HomecellDiscussionPost[]) => void
): () => void {
  const path = `homecells/${homecellId}/discussions`;
  const primaryQuery = query(
    collection(db, 'homecells', homecellId, 'discussions'),
    where('homecellId', '==', homecellId),
    orderBy('createdAt', 'desc'),
    limit(150)
  );
  const fallbackQuery = query(
    collection(db, 'homecells', homecellId, 'discussions'),
    where('homecellId', '==', homecellId),
    limit(150)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: HomecellDiscussionPost[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const category =
            (data.category as HomecellDiscussionCategory) || 'verse';
          return {
            id: d.id,
            homecellId: String(data.homecellId || homecellId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            authorPhotoUrl:
              typeof data.authorPhotoUrl === 'string' && data.authorPhotoUrl
                ? data.authorPhotoUrl
                : undefined,
            category,
            verseRef:
              typeof data.verseRef === 'string' && data.verseRef ? data.verseRef : undefined,
            parentPostId:
              typeof data.parentPostId === 'string' && data.parentPostId
                ? data.parentPostId
                : undefined,
            replyToAuthorName:
              typeof data.replyToAuthorName === 'string' && data.replyToAuthorName
                ? data.replyToAuthorName
                : undefined,
            text: String(data.text || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'homecellId+createdAt'
  );
}

export async function createHomecellDiscussionPost(
  homecell: HomecellRoom,
  user: User,
  input: {
    category: HomecellDiscussionCategory;
    text: string;
    verseRef?: string;
    parentPostId?: string;
    replyToAuthorName?: string;
    parentAuthorId?: string;
  },
  notifyMemberIds?: string[]
): Promise<string | null> {
  const text = input.text.trim().slice(0, VIBE_LIMITS.HOMECELL_POST_MAX);
  if (!text || !VIBE_LIMITS.ID_PATTERN.test(homecell.id)) return null;

  const postId = makeSafeId('hdisc');
  const path = `homecells/${homecell.id}/discussions/${postId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const authorInitials = getInitials(authorName).slice(0, 4);
  const authorPhotoUrl = user.photoURL ? user.photoURL.slice(0, 500) : undefined;
  const verseRef = (input.verseRef || '').trim().slice(0, 80);

  try {
    await setDoc(doc(db, 'homecells', homecell.id, 'discussions', postId), {
      homecellId: homecell.id,
      authorId: user.uid,
      authorName,
      authorInitials,
      ...(authorPhotoUrl ? { authorPhotoUrl } : {}),
      category: input.category,
      ...(verseRef ? { verseRef } : {}),
      ...(input.parentPostId && VIBE_LIMITS.ID_PATTERN.test(input.parentPostId)
        ? { parentPostId: input.parentPostId }
        : {}),
      ...(input.replyToAuthorName
        ? { replyToAuthorName: input.replyToAuthorName.trim().slice(0, 80) }
        : {}),
      text,
      createdAt: serverTimestamp(),
    });

    const recipientSet = new Set<string>();
    if (input.parentAuthorId && input.parentAuthorId !== user.uid) {
      recipientSet.add(input.parentAuthorId);
    } else if (notifyMemberIds) {
      for (const uid of notifyMemberIds.slice(0, 12)) {
        if (uid && uid !== user.uid) recipientSet.add(uid);
      }
    }
    await Promise.all(
      Array.from(recipientSet).map((uid) =>
        createUserNotification(uid, user, {
          type: 'homecell_discussion',
          targetCollection: 'homecells',
          targetId: homecell.id,
          message: input.parentPostId
            ? `replied in ${homecell.name.slice(0, 35)}: "${text.slice(0, 60)}"`
            : `shared in ${homecell.name.slice(0, 35)}: "${text.slice(0, 60)}"`,
        })
      )
    );
    return postId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function deleteHomecellDiscussionPost(
  homecellId: string,
  postId: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(postId)) return;
  const path = `homecells/${homecellId}/discussions/${postId}`;
  try {
    await deleteQueryDocsPaginated((pageSize) =>
      query(
        collection(db, 'homecells', homecellId, 'discussions', postId, 'reactions'),
        where('targetId', '==', postId),
        limit(pageSize)
      )
    );
    await deleteDoc(doc(db, 'homecells', homecellId, 'discussions', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapHomecellPrayerDoc(
  id: string,
  homecellId: string,
  data: DocumentData
): HomecellPrayerRequest {
  const category: HomecellPrayerCategory =
    data.category === 'testimony' || data.category === 'praise_report'
      ? data.category
      : 'prayer_request';
  return {
    id,
    homecellId: String(data.homecellId || homecellId),
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || 'Member'),
    authorInitials: String(data.authorInitials || 'VB'),
    authorPhotoUrl:
      typeof data.authorPhotoUrl === 'string' && data.authorPhotoUrl
        ? data.authorPhotoUrl
        : undefined,
    category,
    title: String(data.title || 'Prayer Request'),
    text: String(data.text || ''),
    isPrivate: Boolean(data.isPrivate),
    isAnswered: Boolean(data.isAnswered),
    answeredNote:
      typeof data.answeredNote === 'string' && data.answeredNote ? data.answeredNote : undefined,
    supportCount: Math.max(0, Number(data.supportCount || 0)),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export function subscribeHomecellPrayers(
  homecellId: string,
  userId: string | null,
  isStaff: boolean,
  onData: (items: HomecellPrayerRequest[]) => void
): () => void {
  const path = `homecells/${homecellId}/prayers`;
  if (isStaff) {
    const primaryQuery = query(
      collection(db, 'homecells', homecellId, 'prayers'),
      where('homecellId', '==', homecellId),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const fallbackQuery = query(
      collection(db, 'homecells', homecellId, 'prayers'),
      where('homecellId', '==', homecellId),
      limit(100)
    );
    return subscribeWithIndexFallback(
      primaryQuery,
      fallbackQuery,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => mapHomecellPrayerDoc(d.id, homecellId, d.data()))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        onData(items);
      },
      path,
      'homecellId+createdAt'
    );
  }

  let sharedList: HomecellPrayerRequest[] = [];
  let myList: HomecellPrayerRequest[] = [];
  const emitMerged = () => {
    const merged = new Map<string, HomecellPrayerRequest>();
    for (const p of sharedList) merged.set(p.id, p);
    for (const p of myList) merged.set(p.id, p);
    onData(Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs));
  };

  const sharedQ = query(
    collection(db, 'homecells', homecellId, 'prayers'),
    where('homecellId', '==', homecellId),
    where('isPrivate', '==', false),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  const unsubShared = subscribeWithIndexFallback(
    sharedQ,
    null,
    (snapshot) => {
      sharedList = snapshot.docs.map((d) => mapHomecellPrayerDoc(d.id, homecellId, d.data()));
      emitMerged();
    },
    path,
    'homecellId+isPrivate+createdAt',
    () => {
      sharedList = [];
      emitMerged();
    }
  );

  let unsubMine = () => {};
  if (userId && VIBE_LIMITS.ID_PATTERN.test(userId)) {
    const myQ = query(
      collection(db, 'homecells', homecellId, 'prayers'),
      where('homecellId', '==', homecellId),
      where('authorId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    unsubMine = subscribeWithIndexFallback(
      myQ,
      null,
      (snapshot) => {
        myList = snapshot.docs.map((d) => mapHomecellPrayerDoc(d.id, homecellId, d.data()));
        emitMerged();
      },
      path,
      'homecellId+authorId+createdAt',
      () => {
        myList = [];
        emitMerged();
      }
    );
  }

  return () => {
    unsubShared();
    unsubMine();
  };
}

export async function createHomecellPrayer(
  homecellId: string,
  user: User,
  input: {
    category: HomecellPrayerCategory;
    title: string;
    text: string;
    isPrivate: boolean;
  }
): Promise<string | null> {
  const title = input.title.trim().slice(0, VIBE_LIMITS.HOMECELL_PRAYER_TITLE_MAX);
  const text = input.text.trim().slice(0, VIBE_LIMITS.HOMECELL_PRAYER_TEXT_MAX);
  if (title.length < 2 || text.length < 3 || !VIBE_LIMITS.ID_PATTERN.test(homecellId)) {
    return null;
  }
  const prayerId = makeSafeId('hpray');
  const path = `homecells/${homecellId}/prayers/${prayerId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const authorInitials = getInitials(authorName).slice(0, 4);
  const authorPhotoUrl = user.photoURL ? user.photoURL.slice(0, 500) : undefined;

  try {
    await setDoc(doc(db, 'homecells', homecellId, 'prayers', prayerId), {
      homecellId,
      authorId: user.uid,
      authorName,
      authorInitials,
      ...(authorPhotoUrl ? { authorPhotoUrl } : {}),
      category: input.category,
      title,
      text,
      isPrivate: Boolean(input.isPrivate),
      isAnswered: false,
      supportCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return prayerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function toggleHomecellPrayerAnswered(
  homecellId: string,
  prayerId: string,
  isAnswered: boolean,
  answeredNote?: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(prayerId)) return;
  const path = `homecells/${homecellId}/prayers/${prayerId}`;
  const note = (answeredNote || '').trim().slice(0, VIBE_LIMITS.HOMECELL_ANSWER_NOTE_MAX);
  try {
    await updateDoc(doc(db, 'homecells', homecellId, 'prayers', prayerId), {
      isAnswered,
      ...(isAnswered && note ? { answeredNote: note } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHomecellPrayer(homecellId: string, prayerId: string): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(prayerId)) return;
  const path = `homecells/${homecellId}/prayers/${prayerId}`;
  try {
    await Promise.all([
      deleteQueryDocsPaginated((pageSize) =>
        query(
          collection(db, 'homecells', homecellId, 'prayers', prayerId, 'comments'),
          where('prayerId', '==', prayerId),
          limit(pageSize)
        )
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(collection(db, 'homecells', homecellId, 'prayers', prayerId, 'supporters'), limit(pageSize))
      ),
      deleteQueryDocsPaginated((pageSize) =>
        query(
          collection(db, 'homecells', homecellId, 'prayers', prayerId, 'reactions'),
          where('targetId', '==', prayerId),
          limit(pageSize)
        )
      ),
    ]);
    await deleteDoc(doc(db, 'homecells', homecellId, 'prayers', prayerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchMyPrayerSupports(
  homecellId: string,
  prayerIds: string[],
  userId: string
): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(userId)) {
    return result;
  }
  await Promise.all(
    prayerIds.slice(0, 60).map(async (prayerId) => {
      if (!VIBE_LIMITS.ID_PATTERN.test(prayerId)) return;
      try {
        const snap = await getDoc(
          doc(db, 'homecells', homecellId, 'prayers', prayerId, 'supporters', userId)
        );
        result[prayerId] = snap.exists();
      } catch {
        result[prayerId] = false;
      }
    })
  );
  return result;
}

export async function toggleHomecellPrayerSupport(
  homecellId: string,
  prayerId: string,
  user: User,
  currentlySupported: boolean,
  prayerAuthorId?: string,
  prayerTitle?: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(prayerId)) return;
  const path = `homecells/${homecellId}/prayers/${prayerId}/supporters/${user.uid}`;
  const supporterRef = doc(db, 'homecells', homecellId, 'prayers', prayerId, 'supporters', user.uid);
  const prayerRef = doc(db, 'homecells', homecellId, 'prayers', prayerId);

  try {
    const batch = writeBatch(db);
    if (currentlySupported) {
      batch.delete(supporterRef);
      batch.update(prayerRef, {
        supportCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(supporterRef, {
        userId: user.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(prayerRef, {
        supportCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (!currentlySupported && prayerAuthorId && prayerAuthorId !== user.uid) {
      await createUserNotification(prayerAuthorId, user, {
        type: 'homecell_prayer_reply',
        reactionEmoji: '🙏',
        targetCollection: 'homecells',
        targetId: homecellId,
        message: `is praying with you on "${(prayerTitle || 'your prayer request').slice(0, 60)}"`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeHomecellPrayerComments(
  homecellId: string,
  prayerId: string,
  onData: (items: HomecellPrayerComment[]) => void
): () => void {
  const path = `homecells/${homecellId}/prayers/${prayerId}/comments`;
  const primaryQuery = query(
    collection(db, 'homecells', homecellId, 'prayers', prayerId, 'comments'),
    where('prayerId', '==', prayerId),
    orderBy('createdAt', 'asc'),
    limit(120)
  );
  const fallbackQuery = query(
    collection(db, 'homecells', homecellId, 'prayers', prayerId, 'comments'),
    where('prayerId', '==', prayerId),
    limit(120)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: HomecellPrayerComment[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            prayerId: String(data.prayerId || prayerId),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Member'),
            authorInitials: String(data.authorInitials || 'VB'),
            text: String(data.text || ''),
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(items);
    },
    path,
    'prayerId+createdAt'
  );
}

export async function addHomecellPrayerComment(
  homecellId: string,
  prayer: HomecellPrayerRequest,
  user: User,
  rawText: string
): Promise<void> {
  const text = rawText.trim().slice(0, VIBE_LIMITS.COMMENT_TEXT_MAX);
  if (!text || !VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(prayer.id)) {
    return;
  }
  const commentId = makeSafeId('hpcmt');
  const path = `homecells/${homecellId}/prayers/${prayer.id}/comments/${commentId}`;
  const authorName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 80);
  const authorInitials = getInitials(authorName).slice(0, 4);

  try {
    await setDoc(doc(db, 'homecells', homecellId, 'prayers', prayer.id, 'comments', commentId), {
      prayerId: prayer.id,
      authorId: user.uid,
      authorName,
      authorInitials,
      text,
      createdAt: serverTimestamp(),
    });

    if (prayer.authorId && prayer.authorId !== user.uid) {
      await createUserNotification(prayer.authorId, user, {
        type: 'homecell_prayer_reply',
        targetCollection: 'homecells',
        targetId: homecellId,
        message: `encouraged your prayer "${prayer.title.slice(0, 40)}": "${text.slice(0, 60)}"`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteHomecellPrayerComment(
  homecellId: string,
  prayerId: string,
  commentId: string
): Promise<void> {
  if (
    !VIBE_LIMITS.ID_PATTERN.test(homecellId) ||
    !VIBE_LIMITS.ID_PATTERN.test(prayerId) ||
    !VIBE_LIMITS.ID_PATTERN.test(commentId)
  ) {
    return;
  }
  const path = `homecells/${homecellId}/prayers/${prayerId}/comments/${commentId}`;
  try {
    await deleteDoc(doc(db, 'homecells', homecellId, 'prayers', prayerId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomecellLiveSessions(
  homecellId: string,
  onData: (sessions: VibeLiveSession[]) => void
): () => void {
  const path = 'live_sessions';
  const primaryQuery = query(
    collection(db, 'live_sessions'),
    where('homecellId', '==', homecellId),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  const fallbackQuery = query(
    collection(db, 'live_sessions'),
    where('homecellId', '==', homecellId),
    limit(20)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeLiveSession[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Homecell Teaching'),
            topic: typeof data.topic === 'string' && data.topic ? data.topic : undefined,
            hostId: String(data.hostId || ''),
            hostName: String(data.hostName || 'Leader'),
            hostInitials: String(data.hostInitials || 'VB'),
            status: (data.status === 'ended' ? 'ended' : 'live') as 'live' | 'ended',
            spectatorCount: Number(data.spectatorCount || 0),
            participantCount: Number(data.participantCount || 1),
            visibility: (data.visibility === 'private' ? 'private' : 'public') as 'public' | 'private',
            homecellId: typeof data.homecellId === 'string' ? data.homecellId : homecellId,
            sermonNotes: typeof data.sermonNotes === 'string' ? data.sermonNotes : undefined,
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'homecellId+createdAt'
  );
}

export async function startHomecellLiveStream(
  homecell: HomecellRoom,
  user: User,
  memberIdsToNotify: string[],
  input: {
    title: string;
    topic?: string;
    sermonNotes?: string;
  }
): Promise<string | null> {
  const title = input.title.trim().slice(0, VIBE_LIMITS.LIVE_TITLE_MAX);
  const topic = (input.topic || homecell.studyTopic).trim().slice(0, VIBE_LIMITS.LIVE_TOPIC_MAX);
  const sermonNotes = (input.sermonNotes || '').trim().slice(0, 1500);
  if (!title || !VIBE_LIMITS.ID_PATTERN.test(homecell.id)) return null;

  const sessionId = makeSafeId('hclive');
  const path = `live_sessions/${sessionId}`;
  const hostName = (user.displayName || user.email?.split('@')[0] || 'Host').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const hostInitials = getInitials(hostName).slice(0, VIBE_LIMITS.INITIALS_MAX);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'live_sessions', sessionId), {
      title,
      ...(topic ? { topic } : {}),
      hostId: user.uid,
      hostName,
      hostInitials,
      status: 'live',
      spectatorCount: 0,
      participantCount: 1,
      visibility: homecell.visibility,
      homecellId: homecell.id,
      ...(sermonNotes ? { sermonNotes } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'live_sessions', sessionId, 'participants', user.uid), {
      sessionId,
      userId: user.uid,
      displayName: hostName,
      initials: hostInitials,
      role: 'host',
      camOn: true,
      micOn: true,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'homecells', homecell.id), {
      activeLiveSessionId: sessionId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const recipients = Array.from(new Set(memberIdsToNotify))
      .filter((uid) => uid && uid !== user.uid)
      .slice(0, 35);
    await Promise.all(
      recipients.map((uid) =>
        createUserNotification(uid, user, {
          type: 'homecell_live',
          targetCollection: 'homecells',
          targetId: homecell.id,
          message: `started a Live Bible Teaching in ${homecell.name.slice(0, 40)}: "${title.slice(0, 60)}"`,
        })
      )
    );
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function endHomecellLiveStream(
  homecellId: string,
  sessionId: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(sessionId)) return;
  try {
    await endLiveSession(sessionId);
    await updateDoc(doc(db, 'homecells', homecellId), {
      activeLiveSessionId: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `homecells/${homecellId}`);
    }
  }
}

export function subscribeHomecellVideoRooms(
  homecellId: string,
  onData: (rooms: VibeVideoRoom[]) => void
): () => void {
  const path = 'video_rooms';
  const primaryQuery = query(
    collection(db, 'video_rooms'),
    where('homecellId', '==', homecellId),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  const fallbackQuery = query(
    collection(db, 'video_rooms'),
    where('homecellId', '==', homecellId),
    limit(20)
  );
  return subscribeWithIndexFallback(
    primaryQuery,
    fallbackQuery,
    (snapshot) => {
      const items: VibeVideoRoom[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name || 'Homecell Fellowship Call'),
            roomType:
              data.roomType === 'homecell_call' || data.roomType === 'direct_call'
                ? data.roomType
                : 'group',
            hostId: String(data.hostId || ''),
            hostName: String(data.hostName || 'Leader'),
            homecellId: typeof data.homecellId === 'string' ? data.homecellId : homecellId,
            audioOnly: Boolean(data.audioOnly),
            status: (data.status === 'ended' ? 'ended' : 'active') as 'active' | 'ended',
            participantCount: Number(data.participantCount || 1),
            visibility: (data.visibility === 'private' ? 'private' : 'public') as 'public' | 'private',
            createdAtMs: toMillis(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    path,
    'homecellId+createdAt'
  );
}

export async function startHomecellGroupCall(
  homecell: HomecellRoom,
  user: User,
  memberIdsToNotify: string[],
  input: {
    name: string;
    audioOnly: boolean;
  }
): Promise<string | null> {
  const name = input.name.trim().slice(0, VIBE_LIMITS.ROOM_NAME_MAX);
  if (!name || !VIBE_LIMITS.ID_PATTERN.test(homecell.id)) return null;

  const roomId = makeSafeId('hcall');
  const path = `video_rooms/${roomId}`;
  const hostName = (user.displayName || user.email?.split('@')[0] || 'Host').slice(
    0,
    VIBE_LIMITS.AUTHOR_NAME_MAX
  );
  const initials = getInitials(hostName).slice(0, VIBE_LIMITS.INITIALS_MAX);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'video_rooms', roomId), {
      name,
      roomType: 'homecell_call',
      hostId: user.uid,
      hostName,
      homecellId: homecell.id,
      audioOnly: Boolean(input.audioOnly),
      status: 'active',
      participantCount: 1,
      visibility: homecell.visibility,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'video_rooms', roomId, 'participants', user.uid), {
      roomId,
      userId: user.uid,
      displayName: hostName,
      initials,
      camOn: !input.audioOnly,
      micOn: true,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'homecells', homecell.id), {
      activeCallRoomId: roomId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const recipients = Array.from(new Set(memberIdsToNotify))
      .filter((uid) => uid && uid !== user.uid)
      .slice(0, 35);
    await Promise.all(
      recipients.map((uid) =>
        createUserNotification(uid, user, {
          type: 'homecell_meeting',
          targetCollection: 'homecells',
          targetId: homecell.id,
          message: `started a ${input.audioOnly ? 'group audio' : 'group video'} meeting in ${homecell.name.slice(0, 40)}: "${name.slice(0, 50)}"`,
        })
      )
    );
    return roomId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    return null;
  }
}

export async function endHomecellGroupCall(
  homecellId: string,
  roomId: string
): Promise<void> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(roomId)) return;
  try {
    await endVideoRoom(roomId);
    await updateDoc(doc(db, 'homecells', homecellId), {
      activeCallRoomId: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (!isFirestoreOfflineOrUnavailableError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `homecells/${homecellId}`);
    }
  }
}

// ================= SERVER-VERIFIED BIBLE TRIVIA & STORAGE UPLOAD HELPERS =================

export async function fetchServerTriviaLeaderboard(): Promise<BibleTriviaScoreRecord[]> {
  try {
    const res = await fetch(apiUrl('/api/bible/trivia/leaderboard'));
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { scores?: BibleTriviaScoreRecord[] } | null;
    return Array.isArray(data?.scores) ? data.scores : [];
  } catch {
    return [];
  }
}

export async function startServerTriviaRound(
  token: string | null,
  category: BibleTriviaCategory,
  difficulty: 'All' | BibleTriviaDifficulty
): Promise<{ roundId: string; totalQuestions: number; questions: BibleTriviaQuestion[] } | null> {
  try {
    const res = await fetch(apiUrl('/api/bible/trivia/start'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'include',
      body: JSON.stringify({ category, difficulty }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.roundId || !Array.isArray(data.questions)) return null;
    return {
      roundId: String(data.roundId),
      totalQuestions: Number(data.totalQuestions || data.questions.length),
      questions: data.questions as BibleTriviaQuestion[],
    };
  } catch {
    return null;
  }
}

export async function submitServerTriviaAnswer(
  token: string | null,
  roundId: string,
  questionId: string,
  selectedIndex: number
): Promise<{
  questionId: string;
  selectedIndex: number;
  correct: boolean;
  correctIndex: number;
  explanation: string;
  reference: string;
  score: number;
  currentStreak: number;
  bestStreak: number;
} | null> {
  try {
    const res = await fetch(apiUrl('/api/bible/trivia/answer'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'include',
      body: JSON.stringify({ roundId, questionId, selectedIndex }),
    });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as {
      questionId: string;
      selectedIndex: number;
      correct: boolean;
      correctIndex: number;
      explanation: string;
      reference: string;
      score: number;
      currentStreak: number;
      bestStreak: number;
    } | null;
  } catch {
    return null;
  }
}

export async function finishServerTriviaRound(
  token: string | null,
  roundId: string
): Promise<BibleTriviaScoreRecord | null> {
  try {
    const res = await fetch(apiUrl('/api/bible/trivia/finish'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'include',
      body: JSON.stringify({ roundId }),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { record?: BibleTriviaScoreRecord } | null;
    return data?.record || null;
  } catch {
    return null;
  }
}

export async function uploadHomecellMediaFile(
  homecellId: string,
  userId: string,
  file: File
): Promise<string> {
  if (!VIBE_LIMITS.ID_PATTERN.test(homecellId) || !VIBE_LIMITS.ID_PATTERN.test(userId)) {
    throw new Error('Invalid Homecell or user identifier.');
  }
  const mime = (file.type || '').trim().toLowerCase();
  const isImage = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime);
  const isRecording =
    /^video\/(mp4|webm|quicktime)$/.test(mime) ||
    /^audio\/(mpeg|mp4|webm|ogg|wav)$/.test(mime);
  if (!isImage && !isRecording) {
    throw new Error('Supported formats: PNG, JPG, WEBP images or MP4/WEBM/MP3/WAV/OGG recordings.');
  }
  const maxBytes = isImage ? 5 * 1024 * 1024 : 50 * 1024 * 1024;
  if (file.size <= 0 || file.size > maxBytes) {
    throw new Error(isImage ? 'Images must be 5 MB or smaller.' : 'Recordings must be 50 MB or smaller.');
  }
  const mimeToExt: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
  };
  const contentType = mime === 'image/jpg' ? 'image/jpeg' : mime;
  const ext = mimeToExt[mime] || (isImage ? 'jpg' : 'webm');
  const safeName = `hcmedia_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const fileRef = storageRef(storage, `homecell_media/${homecellId}/${userId}/${safeName}`);
  await uploadBytes(fileRef, file, { contentType });
  return await getDownloadURL(fileRef);
}

export async function uploadDmAttachmentFile(
  threadId: string,
  userId: string,
  file: File
): Promise<string> {
  if (!VIBE_LIMITS.ID_PATTERN.test(threadId) || !VIBE_LIMITS.ID_PATTERN.test(userId)) {
    throw new Error('Invalid thread or user identifier.');
  }
  const mime = (file.type || '').trim().toLowerCase();
  const allowed =
    ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime) ||
    /^audio\/(mpeg|mp4|webm|ogg|wav)$/.test(mime) ||
    mime === 'application/pdf';
  if (!allowed) {
    throw new Error('Supported attachments: PNG, JPG, WEBP, audio notes, or PDF up to 10 MB.');
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Chat attachment must be 10 MB or smaller.');
  }
  const mimeToExt: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'application/pdf': 'pdf',
  };
  const contentType = mime === 'image/jpg' ? 'image/jpeg' : mime;
  const ext = mimeToExt[mime] || 'bin';
  const safeName = `dmatt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const fileRef = storageRef(storage, `dm_attachments/${threadId}/${userId}/${safeName}`);
  await uploadBytes(fileRef, file, { contentType });
  return await getDownloadURL(fileRef);
}






