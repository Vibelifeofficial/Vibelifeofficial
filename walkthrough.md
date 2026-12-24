# Security Summary

## Issues Identified & Corrected
1. **Batch `exists()` / `get()` Pre-Commit Rule Failures**:
   - `createHomecellRoom` (`src/lib/vibeStore.ts`) creates `homecells/{id}`, `members/{uid}` (`owner`), and optional `meetings/{meetingId}` in one `writeBatch`. Updated `/homecells/{homecellId}/members/{userId}` and `/homecells/{homecellId}/meetings/{meetingId}` `allow create` in `firestore.rules` to support `existsAfter`/`getAfter` when initializing a room in the same batch.
   - `startHomecellLiveStream` and `startHomecellGroupCall` batch-create `live_sessions`/`video_rooms` and their host `participants/{uid}` doc. Updated `live_sessions/*/participants` and `video_rooms/*/participants` `allow create` in `firestore.rules` to allow atomic host initialization via `existsAfter`/`getAfter`.
2. **Homecell Owner Member Deletion & Atomic `memberCount` Sync**:
   - Added optional `lastModeratedUid` to `HomecellRoom` (`firestore.rules` and `firebase-blueprint.json`) and coupled every Homecell `memberCount` increment/decrement atomically to actual `members/{uid}` creation/deletion (`existsAfter`/`!existsAfter` and `getAfter(...).memberCount == get(...).memberCount +/- 1`).
   - Updated `approveHomecellJoinRequest` and `removeHomecellMember` in `src/lib/vibeStore.ts` to record `lastModeratedUid`.
   - Updated `deleteHomecellRoom` in `src/lib/vibeStore.ts` to delete subcollections first and then delete all remaining `members` docs (including `owner`) alongside the `homecells/{homecellId}` doc in one atomic `writeBatch`, matched by `!existsAfter(/databases/$(database)/documents/homecells/$(homecellId))` in `members` `allow delete`.
3. **Notification Context Validation**:
   - Tightened `reply` notifications in `isValidNotificationContext` (`firestore.rules`) to require that the comment referenced by `lastCommentId` contains `parentCommentId` pointing to an existing comment whose `authorId == recipientId`.
   - Tightened `homecell_invite` notifications to require `hasHomecellInvite(data.targetId, userId)` (`kind == 'invite' && status == 'pending'`).
4. **Paid Ads Visibility & Listing Alignment**:
   - Hardened `ads` `allow list` in `firestore.rules` to require `billingStatus == 'paid'` for public ads (`(resource.data.visibility == 'public' && resource.data.billingStatus == 'paid') || resource.data.ownerId == request.auth.uid || isAdmin()`).
   - Updated `subscribePublicAds` in `src/lib/vibeStore.ts` to filter `where('billingStatus', '==', 'paid')` and updated the `ads` composite index in `firestore.indexes.json` (`visibility ASC, billingStatus ASC, createdAt DESC`).
5. **Direct Messages & 1-on-1 Direct Call Privacy**:
   - Enforced distinct participants (`participantIds[0] != participantIds[1]`) and `isGroup == false => participantIds.size() == 2` in `isValidDmThread`.
   - Removed `isAdmin()` from private `dm_threads` and `dm_threads/*/messages` `allow get` / `allow update`, and added parent `dm_threads/$(threadId)` existence + caller `participantIds` membership checks to `dm_threads/*/messages` `allow list`.
   - Restricted `direct_call` `video_rooms` (and their `participants`/`messages`) to `hostId` and `calleeId` only (excluding non-participant admin access on `direct_call` while keeping moderation access on group/Homecell rooms) and disallowed `calleeId == hostId`.
6. **Storage Rules Alignment to Real Upload Paths**:
   - Removed unused `/users/{userId}/{folder}/{fileName}` and `/vibes/{userId}/{fileName}` blocks from `storage.rules`.
   - Scoped `storage.rules` strictly to the 3 paths actually used in `src/lib/vibeStore.ts`: `dm_attachments/{threadId}/{userId}/{fileName}`, `homecells/{userId}/{fileName}`, and `homecell_media/{homecellId}/{userId}/{fileName}`, enforcing verified auth, DM thread / Homecell membership, safe filename prefixes (`dmatt_`, `cover_`, `hcmedia_`), path-traversal rejection, MIME allowlists, and size limits.
7. **Firestore Composite Indexes Audit**:
   - Fixed `homecells/*/discussions` index order from `ASCENDING` to `DESCENDING` in `firestore.indexes.json` to match `subscribeHomecellDiscussions`.
   - Updated `ads` composite index to `[visibility ASC, billingStatus ASC, createdAt DESC]`.

## Verification Summary
- `npx eslint --max-warnings=0 firestore.rules`: Passed (0 warnings/errors).
- `npx tsx --test tests/firebase-integration.test.mjs`: Passed (18/18 tests).
- `node --check tests/firestore-storage-emulator.test.mjs`: Passed (syntax verified).
- `npm run build` (`compile_applet`) and `npm run lint` (`lint_applet`): Passed cleanly.
- `npx firebase emulators:exec --only firestore,storage --project vibelife-46522 "npx tsx --test tests/firestore-storage-emulator.test.mjs"`: Blocked inside this container because Java (`java -version`) is not installed (`Error: Could not spawn java -version`). Must be run in a local/CI environment with JDK 11+ installed before deploying rules.
