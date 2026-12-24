# VibeLife — Staging & Infrastructure Runbook (Phase 3)

## 1. Cloudflare Architecture & Configuration
Current repository state contains a hosting-model mismatch that must be confirmed externally before production deployment:
- `wrangler.toml`: configures **Cloudflare Pages** (`pages_build_output_dir = "dist"`).
- `functions/api/[[path]].js`: **Cloudflare Pages Function** proxying HTTP `/api/*` requests to `env.BACKEND_ORIGIN` (no WebSocket upgrade proxy, 10 MiB request body limit).
- Canonical app URL in code/manifests: `https://vibelife-life.sibusisozungou.workers.dev` (a **Workers** hostname).

### Required Configuration Matrix (No Secrets Committed)
| Setting | Where Set | Purpose |
| --- | --- | --- |
| `BACKEND_ORIGIN` | Cloudflare Pages environment variable | Exact HTTPS origin of the Node/Express server (`server.ts`) for `/api/*` proxying (no path, query, wildcard, or credentials). |
| `VITE_API_BASE_URL` | Frontend build-time env var | Direct HTTPS origin of the Express server so `wsLiveUrl()` connects directly to `wss://<backend>/ws/live` and video uploads bypass the 10 MiB Pages Function proxy. Leave blank only for true same-origin Express deployments. |
| `ALLOWED_ORIGINS` | Express server & Cloudflare Pages env | Comma-separated approved HTTPS origins (e.g., `https://vibelife-life.sibusisozungou.workers.dev,https://vibelife-46522.firebaseapp.com`). |
| `APP_URL` / `APP_BASE_URL` | Express server env | Canonical public HTTPS origin for OAuth callbacks and share links. |

### Deployment Model Decision (Confirm Externally)
- **Option A — Cloudflare Pages + Express Backend (matches current repo files)**: Deploy `dist/` + `functions/api/[[path]].js` to Pages, set `BACKEND_ORIGIN` on Pages, and set `VITE_API_BASE_URL` to the Express HTTPS origin for direct `/ws/live` WebSockets (and update canonical URL references only if moving off `workers.dev`, or bind a custom domain).
- **Option B — Cloudflare Workers Static Assets + Express Backend**: Only if `vibelife-life.sibusisozungou.workers.dev` is truly a Workers deployment — note that `functions/api/[[path]].js` does **not** run automatically on Workers; `VITE_API_BASE_URL` must handle both `/api/*` and `/ws/live`, or a Worker `fetch` handler must explicitly be added.
- Do not change production routing or deploy until the intended Cloudflare target is verified in the Cloudflare dashboard.

---

## 2. Video Upload-Size Resolution
Current mismatch:
- Client (`VibesView.tsx`, `FeedView.tsx`): allows up to **20 MB**.
- Express backend (`server.ts`, `POST /api/vibes/upload`): allows up to **22 MB**.
- Cloudflare Pages proxy (`functions/api/[[path]].js`): caps request body at **10 MiB** (HTTP `413` above 10 MiB).

Recommended safe architecture (once `VITE_API_BASE_URL` is configured — do **not** blindly raise the Pages proxy limit):
1. **Preferred (zero proxy bottleneck)**: Set `VITE_API_BASE_URL` to the direct Express HTTPS origin. Both `VibesView.tsx` and `FeedView.tsx` use `apiUrl('/api/vibes/upload')`, so uploads bypass the 10 MiB Pages Function proxy automatically (`X-File-Mime` is already permitted by CORS in both `server.ts` and `functions/api/[[path]].js`).
2. **Fallback if uploads stay proxied through Pages Functions**: Lower the client-side limit check to `9.5 MiB` (matching the 10 MiB proxy ceiling) until direct uploads or signed Firebase Storage uploads are adopted.
3. **Long-term scale**: Upload videos directly from the client to Firebase Storage (within `storage.rules` quotas) and persist only the download URL/metadata on the backend.

---

## 3. Firebase External Verification Checklist
*(Do **not** modify `firestore.rules`, `storage.rules`, or remove the temporary founder email fallback until all items below pass.)*

- [ ] Install **Java / JDK 17+** (required by Firebase Emulator Suite) on a developer/CI machine.
- [ ] Verify Firebase CLI is available (`firebase --version`).
- [ ] Start Firestore + Storage emulators and run all **10** emulator tests in `tests/firestore-storage-emulator.test.mjs`:
  ```bash
  firebase emulators:exec --only firestore,storage "node --import tsx --test tests/firestore-storage-emulator.test.mjs"
  ```
- [ ] Confirm **founder UID** in Firebase Authentication (`vibelife-46522`) matches the verified account for `sibusisozungou@gmail.com`.
- [ ] Confirm `/admins/{founderUid}` document exists in Firestore `(default)` (`africa-south1`) before planning any future removal of the temporary email fallback.
- [ ] Verify custom claim `admin: true` (optional, supported by `isAdmin()` alongside `/admins/{uid}`).
- [ ] Run **multi-account authorization checks** against staging/emulator:
  - Account A (owner) can create/update/delete own posts, profiles, DMs, and Homecell content.
  - Account B (non-owner) cannot read/modify/delete Account A's private DMs, privacy alerts, Bible notes/progress, or unpublished ads.
  - Unauthenticated user cannot list private collections or upload to Storage.
  - Homecell non-member cannot read private Homecell media or discussions; member cannot promote/invite as staff.
  - Client cannot write `billingStatus: 'paid'` on ads or overwrite server-authoritative fields.

---

## 4. Live Communication & TURN External Testing Plan
*(Do **not** invent TURN credentials; provision real secrets via server environment variables `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.)*

### Prerequisites
- [ ] Provision a real TURN server (supporting `turn:` UDP/TCP and `turns:` TLS on port 443 for restrictive mobile/corporate networks).
- [ ] Set `TURN_URLS`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in backend secrets and verify `/api/rtc-config` returns `hasTurn: true` for authenticated members only (with `Cache-Control: no-store`).
- [ ] Verify WebSocket `wss://<backend>/ws/live` handshake succeeds from `https://vibelife-life.sibusisozungou.workers.dev` and rejects untrusted origins.

### Test Matrix
- [ ] **STUN/TURN connectivity**: Check ICE candidates (`srflx` and `relay`) on Wi-Fi, 4G/5G cellular, and restricted corporate/hotspot NATs.
- [ ] **Android-to-Android 1:1 call**: Audio + video both directions, mute/unmute, speakerphone routing, incoming cellular call interruption, and hangup audio-mode restoration.
- [ ] **Android-to-browser 1:1 call**: Chrome/Edge desktop and mobile web to Android WebView wrapper; confirm camera orientation, echo cancellation, and wake lock behavior.
- [ ] **Group video rooms**: 3+ concurrent participants across mixed networks (Wi-Fi + cellular), stage request/approve/stepdown, host mute/kick, and late-joining participant media sync.
- [ ] **Passive live viewers**: Confirm watching a live broadcast does **not** activate camera/mic or keep-awake automatically.
- [ ] **Screen sharing**: Start/stop presentation share, verify muted camera remains off (`camOn === false`) after stopping share, and confirm tracks stop cleanly on room leave/kick/guest expiry.
- [ ] **Network interruption & reconnection**: Toggle airplane mode / switch Wi-Fi ↔ cellular mid-call; verify WS backoff reconnect (up to 8 attempts), `online` recovery, and clean peer teardown on leave.
- [ ] **Huawei Y63 (zero-GMS) compatibility**: Verify install/launch, WebView version/fallback (`WebMessageListener` try/catch), email/password login, camera/mic permissions, audio routing, feeds, Vibes playback, Bible offline mode, and live calls with zero Google Play Services installed.
