# VibeLife Non-Destructive JSON-to-Firestore Migration & Rollback Plan

**Firebase Project ID:** `vibelife-46522`  
**Firestore Database:** `(default)`  
**Storage Bucket:** `vibelife-46522.firebasestorage.app`  
**Policy:** Existing JSON records under `.vibe-data/` and user data in Firestore are NEVER modified, overwritten, or deleted without an explicit verified backup, deterministic deduplication, count/checksum verification, and a tested rollback toggle.

---

## 1. Current Production Data Inventory

VibeLife currently operates a **hybrid persistence model**:

| Feature / Domain | Current Primary Store | Legacy JSON / In-Memory Store | Target Production Firestore / Storage Location |
|---|---|---|---|
| **Authentication & Verified Users** | Firebase Auth + Firestore `/users/{uid}`, `/public_profiles/{uid}` | `.vibe-data/registered-users.json`, `.vibe-data/sessions.json` | Firebase Auth (canonical) + `/users/{uid}` + `/public_profiles/{uid}` |
| **Posts, Comments, Likes, Reactions** | Cloud Firestore (`/posts`, `/comments`, `/likes`, `/reactions`) | None | Already on Cloud Firestore |
| **24h Statuses & Reactions** | Cloud Firestore (`/statuses`, `/reactions`) | None | Already on Cloud Firestore (24h TTL enforced in rules) |
| **Friendships & Notifications** | Cloud Firestore (`/friendships`, `/users/{uid}/notifications`) | None | Already on Cloud Firestore |
| **Pages & Global Lounge Chat** | Cloud Firestore (`/pages`, `/chat_messages`, `/pages/{pageId}/followers`) | Live Lounge API also appends `.vibe-data/` cache | Cloud Firestore |
| **Direct Messages & Group Chats** | Cloud Firestore (`/dm_threads`, `/dm_threads/{id}/messages`) + migration bundle | `.vibe-data/direct-messages.json` | Cloud Firestore `/dm_threads` + Storage `/dm_attachments/{threadId}/{uid}/{file}` |
| **Live Broadcasts & Video Rooms** | Cloud Firestore (`/live_sessions`, `/video_rooms`) + WebSocket `/ws/live` | `.vibe-data/rooms-state.json` (Ephemeral/WebRTC room cache) | Cloud Firestore + server-side WebRTC signaling & access control |
| **Bible Notes, Progress, Studies, Community Trivia** | Cloud Firestore (`/users/{uid}/bible_notes`, `/bible_progress`, `/bible_studies`, `/bible_trivia_questions`) | Local guest fallback in `localStorage` | Already on Cloud Firestore |
| **Bible Trivia Verified Scores** | Server-verified API (`POST /api/bible/trivia/start`, `/answer`, `/finish`) | `.vibe-data/bible-trivia-scores.json` | Admin/backend mirror to `/bible_trivia_scores/{scoreId}` (client direct writes blocked) |
| **Sponsored Ads & Clicks** | Hybrid: Server API `.vibe-data/ads.json` + Firestore `/ads/{adId}` | `.vibe-data/ads.json` | Firestore `/ads/{adId}` + `/ads/{adId}/clicks/{uid}` (pending until paid/admin) |
| **Short Vibes, Groups, Marketplace, Follows** | Express REST API + `.vibe-data/*.json` | `.vibe-data/vibes.json`, `groups.json`, `marketplace.json`, `follows.json`, `verification.json` | Optional staged migration to Firestore collections (keep API read/write until migrated) |
| **Homecell Christian Fellowship** | Cloud Firestore (`/homecells/*`) + WebRTC `/ws/live` | None (100% Firestore + WebSocket signaling) | Cloud Firestore + Storage `/homecells/{uid}/{file}` + `/homecell_media/{hcId}/{uid}/{file}` |

Read-only runtime inventory is exposed to administrators via:
- `GET /api/admin/migration-plan` (authenticated `sibusisozungou@gmail.com` only; returns live record counts without modifying files).

---

## 2. Step-by-Step Safe Migration Procedure

### Step 1 — Pre-Migration Snapshot & Checksums (Zero Mutation)
1. Stop write traffic during maintenance or pause cron sync jobs (do **not** delete `.vibe-data/`).
2. Create an immutable timestamped archive and SHA-256 manifest:
   ```bash
   STAMP=$(date -u +%Y%m%dT%H%M%SZ)
   mkdir -p .vibe-backups/migration_${STAMP}
   cp -a .vibe-data firestore.rules storage.rules firestore.indexes.json .vibe-backups/migration_${STAMP}/
   sha256sum .vibe-backups/migration_${STAMP}/.vibe-data/*.json > .vibe-backups/migration_${STAMP}/checksums.sha256
   ```
3. Record baseline counts using `GET /api/admin/migration-plan` (logged to `.vibe-backups/migration_${STAMP}/inventory.json`).

### Step 2 — Provision Service Account Offline (Server / Operator CLI Only)
- Never place Firebase Admin service account JSON inside the repository or client bundle.
- Run offline migration scripts only from a secured operator environment using `GOOGLE_APPLICATION_CREDENTIALS` pointing outside the repo, targeting exclusively `projectId: "vibelife-46522"`.

### Step 3 — Dry-Run Validation & Deterministic ID Mapping
For each `.vibe-data/*.json` store being promoted to Firestore:
- **Deterministic Document IDs** prevent duplicates on retries:
  - `ads.json`: `doc('ads', ad.id)` (preserve `ownerId`, `clicksCount`, set `visibility: 'public'` only if `billingStatus === 'paid' || billingStatus === 'preview_test'`, else `'pending'`).
  - `bible-trivia-scores.json`: `doc('bible_trivia_scores', record.id)` (verify `score <= totalQuestions`, `totalQuestions >= 1`).
  - `direct-messages.json`: Already supported safely per authenticated user via `GET /api/direct-messages/migration-bundle` + `migrateLegacyDmThreadsToFirestore` (`if (!snap.exists())` idempotent check — never overwrites existing Firestore history).
  - `registered-users.json`: Map legacy local records by verified email to existing Firebase Auth `uid` via `auth.getUserByEmail(email)` — **never** generate duplicate UIDs or import raw password hashes into Firestore.

### Step 4 — Idempotent Batched Upsert (`create()` / `!snap.exists`)
1. Run migration script with `--dry-run` first to verify schema compatibility against `firestore.rules` constraints (field allowlists, string lengths, timestamps).
2. Execute in **batched chunks of <= 250 writes** using Firestore Admin SDK `create()` or transaction check `if (!docSnap.exists)` so existing Firestore documents are **never clobbered**.
3. Preserve server timestamps (`FieldValue.serverTimestamp()`) alongside original `createdAtMs` metadata where schema permits.

### Step 5 — Post-Migration Count & Spot-Check Verification
1. Compare target Firestore collection counts (via Admin aggregation `count().get()`) against `.vibe-backups/migration_${STAMP}/inventory.json`.
2. Verify random sample records (10 per collection) for field completeness (`ownerId`, `authorId`, `participantIds`, `visibility`, `clicksCount`).
3. Confirm existing frontend queries return both legacy migrated records and newly created Firestore records cleanly.
4. Keep `.vibe-data/*.json` in **read-only fallback** during a 7-day bake window before archiving offline — never `rm` live JSON data automatically.

---

## 3. Rollback Plan

If any schema mismatch, query error, or missing record is observed during or after migration:
1. **Immediate Read/Write Revert (Zero Data Loss)**:
   - Keep `server.ts` serving `.vibe-data/*.json` routes without destructive cleanup.
   - All migrated writes written solely with deterministic IDs under `migratedFromLegacy: true` (or tagged in an offline migration manifest JSON) can be cleanly isolated without touching native Firestore documents created by users.
2. **Restore Backup Snapshot**:
   ```bash
   sha256sum -c .vibe-backups/migration_${STAMP}/checksums.sha256
   cp -a .vibe-backups/migration_${STAMP}/firestore.rules firestore.rules
   cp -a .vibe-backups/migration_${STAMP}/storage.rules storage.rules
   ```
3. **Rules/Indexes Rollback**:
   - Re-deploy previous rules cleanly (no data deletion):
     `firebase deploy --project vibelife-46522 --only firestore:rules,firestore:indexes,storage`
   - Never run `firebase firestore:delete` during rollback.

---

## 4. Admin Provisioning & Fallback Removal Plan

Current state (temporary fallbacks intentionally preserved until live verification completes):
- `firestore.rules` (`isAdmin()`): accepts verified `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` OR fallback `request.auth.token.email == 'sibusisozungou@gmail.com'`.
- `storage.rules` (`isAdmin()`): accepts verified `firestore.exists(/databases/(default)/documents/admins/$(request.auth.uid))` OR `request.auth.token.admin == true` OR fallback email.
- `server.ts` (`isAdminMember()`): requires verified Google ID token matching `ADMIN_EMAIL` (no custom claim or Firestore lookup yet).
- `match /admins/{adminId}` in `firestore.rules` allows only self-`get` and blocks all client writes (`allow list, create, update, delete: if false`).

Safe migration sequence (execute only after verifying the owner's real Firebase Auth UID):
1. Look up the verified founder UID in Firebase Console → Authentication (`sibusisozungou@gmail.com`, verify `emailVerified === true`).
2. Provision `/admins/{FOUNDER_UID}` via Firebase Console or offline Admin SDK script (e.g. `{ role: 'super_admin', active: true, createdAt: serverTimestamp() }`) and optionally set custom claim `{ admin: true }` via `auth.setCustomUserClaims(uid, { admin: true })`.
3. Confirm in the live app that admin actions (ad approval, moderation, DM delete moderation, `/api/admin/migration-plan`) succeed using **only** `/admins/{uid}` / `token.admin == true`.
4. Only after verification, remove the hardcoded email fallbacks from `firestore.rules`, `storage.rules`, and `server.ts` (switch `server.ts` to verify `payload.admin === true` or check `/admins/{uid}` via IAM-enabled Admin SDK on a self-owned project).
5. Re-run `eslint firestore.rules storage.rules`, emulator rules tests, and verify non-admin users receive `PERMISSION_DENIED` / `403`.

---

## 5. Multi-Instance Scalability Roadmap (File-Backed `.vibe-data/` Stores)

All 18 local file-backed stores under `.vibe-data/` (`registered-users.json`, `member-sessions.json`, `rooms-state.json`, `special-today.json`, `bible-trivia-scores.json`, `social-crosspost.json`, `host-domains.json`, `website-inquiries.json`, `ads.json`, `verification.json`, `monetization.json`, `vibes.json`, `vibe-comments.json`, `groups.json`, `group-posts.json`, `marketplace.json`, `follows.json`, `direct-messages.json`) plus local media directories (`bible-cache/`, `public-media/`, `video-uploads/`) are **single-instance only**.

Recommended phased migration for horizontal scaling:
- **Phase A (Session & Auth Unification)**: Standardize on Firebase Auth ID tokens (stateless verification already works across instances in `server.ts`) and retire `registered-users.json` / `member-sessions.json` in favor of Firestore/Redis-backed sessions only where custom accounts are required.
- **Phase B (Shared Media & Caches)**: Move `video-uploads/` and `public-media/` to Firebase Storage / S3-compatible object storage with signed/TTL URLs; move `bible-cache/` to edge cache or read-only CDN assets.
- **Phase C (Structured Collections)**: Move `ads.json`, `direct-messages.json`, `vibes.json`, `groups.json`, `marketplace.json`, `follows.json`, `host-domains.json`, `website-inquiries.json`, `verification.json`, and `bible-trivia-scores.json` to Cloud Firestore (or Cloud SQL if relational reporting is needed), keeping `MIGRATION_PLAN.md` idempotent snapshots and 7-day read-only fallback.
- **Phase D (Real-Time Signaling & Video Scaling)**: Replace in-memory `rooms`/`roomChatHistory` maps in `server.ts` with Redis Pub/Sub (or Firestore/Durable Objects) across instances, and add a managed SFU (e.g., LiveKit / Cloudflare Calls) before advertising large concurrent video rooms.

