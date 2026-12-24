# Security Specification — Vibelife Social Platform

## 1. Data Invariants
1. **Identity Integrity**: Every user-authored record (`statuses`, `posts`, `comments`, `pages`, `chat_messages`, `likes`, `followers`, `live_sessions`, `live_sessions/participants`, `live_sessions/messages`, `video_rooms`, `video_rooms/participants`, `video_rooms/messages`, `ads`) MUST carry an author/owner/sender/host/user UID equal to `request.auth.uid`, and writes require `request.auth.token.email_verified == true`.
2. **PII Isolation**: Private user documents under `/users/{userId}` (containing `email`) are strictly readable and writable only by `userId == request.auth.uid` or verified admin. No public collection contains user emails.
3. **Immutable Ownership & Timestamps**: `authorId`, `ownerId`, `senderId`, `hostId`, `userId`, and `createdAt`/`joinedAt` cannot be modified after creation. `createdAt`, `updatedAt`, and `joinedAt` must equal `request.time`.
4. **Live Broadcast Stage & Terminal Locking**:
   - Spectators may join `/live_sessions/{sessionId}/participants/{userId}` only as `spectator` (never self-promoting directly to `participant` or `host`), may request stage access (`spectator -> requested`), and only the broadcast `hostId` can approve `requested/spectator -> participant` or demote `participant -> spectator`.
   - Once a `live_sessions` document transitions to `status: 'ended'` or a `video_rooms` document transitions to `status: 'ended'`, non-admin updates and new subcollection joins/messages are rejected.
5. **Private Video Call Isolation**: Direct 1-on-1 `video_rooms` with `visibility: 'private'` are readable and joinable only by `hostId` or `calleeId`.
6. **Query & Path Hardening**: All single-document operations validate `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). All `allow list` rules explicitly evaluate `resource.data` without `get()` or `exists()`.
7. **Sponsored Ad Counter & Billing Plan Integrity**: `/ads/{adId}` restricts non-admin creation strictly to `visibility == 'pending'` and `billingStatus == 'pending_payment'` (`only isAdmin()` can create `'public'` or `'paid'` ads), locks weekly ad billing tiers strictly (`1_week` ↔ `durationWeeks == 1` ↔ `priceZar == 150`, `2_weeks` ↔ `durationWeeks == 2` ↔ `priceZar == 250`, `3_weeks` ↔ `durationWeeks == 3` ↔ `priceZar == 350`, `4_weeks` ↔ `durationWeeks == 4` ↔ `priceZar == 420`), prevents non-admin creators from mutating visibility/billing fields after creation, restricts public `get` and ad click updates strictly to `visibility == 'public' && (!('billingStatus' in existing()) || existing().billingStatus == 'paid')`, restricts deletion to `ownerId == request.auth.uid` or admin, and restricts non-owner click updates strictly to `['clicksCount', 'updatedAt']` incrementing `clicksCount` by `+1`.
8. **Trusted Bible Trivia Scoring**: Clients cannot write arbitrary records directly to `/bible_trivia_scores/{scoreId}` (`allow create: if isAdmin()`); authenticated rounds are started, graded per-answer, and finalized server-side (`/api/bible/trivia/start`, `/answer`, `/finish`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unverified Email Write**: Signed-in user with `email_verified: false` attempts to create a live broadcast at `/live_sessions/live1`.
2. **Identity Spoofing on Live Host**: Verified user `u1` creates `/live_sessions/live2` with `hostId: "u2"`.
3. **Spectator Self-Promotion to Stage**: Spectator `u2` creates or updates `/live_sessions/live1/participants/u2` with `role: "participant"` or `"host"` without host approval.
4. **Shadow Field Injection on Video Room**: Verified user `u1` creates `/video_rooms/room1` with ghost field `isFeatured: true`.
5. **Client Timestamp Forgery**: Verified user `u1` creates `/live_sessions/live3` with `createdAt` set to a past timestamp instead of `request.time`.
6. **Ended Live Session Bypass**: User attempts to update `/live_sessions/ended1` or join its `participants` subcollection after `status == 'ended'`.
7. **Private Video Call Eavesdropping**: Verified user `u3` (neither `hostId` nor `calleeId`) attempts `get` or `create` participant inside private `/video_rooms/call1`.
8. **PII Cross-Read**: Verified user `u1` attempts `get` on `/users/u2`.
9. **Blanket Unfiltered List Query**: User runs `getDocs(collection(db, 'video_rooms'))` without filtering by `visibility == 'public'` or own `hostId`/`calleeId`.
10. **ID Poisoning**: User attempts `setDoc(doc(db, 'live_sessions', 'bad/id$123'), ...)` or a >128 char ID.
11. **Desynchronized Like Count**: Verified user `u1` updates `/posts/p1` to set `likesCount: 9999` without creating `/posts/p1/likes/u1` in the same batch.
12. **Oversized Payload / Resource Exhaustion**: Verified user `u1` writes a 5,000-character string to `/live_sessions/live1/messages/m1.text` (limit 400).
13. **Ad Click Inflation / Ownership Hijack**: Verified user `u2` updates `/ads/ad1` to set `clicksCount: 5000` or overwrite `headline` / `ownerId`, or clicks an unpaid `pending` ad.
14. **Ad Plan Price Tampering / Paid Status Forgery**: Non-admin user `u1` attempts to create `/ads/ad2` with `visibility: 'public'`, `billingStatus: 'paid'`, or `billingStatus: 'preview_test'`, or price tampering (`4_weeks` with `priceZar: 1`), or updates an existing ad's `visibility`/`billingStatus`/`expiresAtMs`.
15. **Bible Notes & Progress Isolation**: Verified user `u2` attempts to read or write `/users/u1/bible_notes/n1` or `/users/u1/bible_progress/p1`.
16. **Orphaned Bible Study Discussion**: Verified user `u1` attempts to write a discussion comment under a non-existent `/bible_studies/missing_id/discussions/c1`.
17. **Bible Trivia Score & Question Integrity**: Non-admin user `u1` attempts to forge `/bible_trivia_scores/s1` directly in Firestore, or creates `/bible_trivia_questions/q1` with invalid `correctIndex` (> 3) or shadow fields.
