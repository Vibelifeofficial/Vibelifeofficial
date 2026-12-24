import 'dotenv/config';
import { execSync } from 'child_process';
import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import JSZip from 'jszip';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { BIBLE_TRIVIA_QUESTIONS } from './src/data/bibleCatalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface SearchResultItem {
  id: string;
  source: 'Web';
  platform?: string;
  title: string;
  subtitle: string;
  snippet: string;
  url: string;
  imageUrl?: string;
}

interface RoomPeer {
  ws: WebSocket;
  roomKey: string;
  peerId: string;
  userId: string;
  displayName: string;
  role: string;
  camOn: boolean;
  micOn: boolean;
  isScreenSharing: boolean;
  playingMusicTitle?: string | null;
  isGuest?: boolean;
  guestJoinedAtMs?: number;
  guestExpiresAtMs?: number;
  guestTimer?: ReturnType<typeof setTimeout>;
}

interface GuestVideoRoomRecord {
  id: string;
  name: string;
  roomType: 'group' | 'direct_call';
  hostId: string;
  hostName: string;
  calleeId?: string;
  calleeName?: string;
  status: 'active' | 'ended';
  participantCount: number;
  visibility: 'public' | 'private';
  createdAtMs: number;
}

interface WsRoomChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole?: 'host' | 'participant' | 'spectator';
  text: string;
  createdAtMs: number;
}

interface GuestLiveSessionRecord {
  id: string;
  title: string;
  topic?: string;
  hostId: string;
  hostName: string;
  hostInitials: string;
  status: 'live' | 'ended';
  participantCount: number;
  spectatorCount: number;
  createdAtMs: number;
}

interface GuestLoungeMessageRecord {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAtMs: number;
}

interface WsStageRequestItem {
  userId: string;
  peerId: string;
  displayName: string;
  requestedAtMs: number;
}

async function fetchWithTimeout(url: string, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'VibelifeApp/1.0 (+https://vibelife.app)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  const DATA_DIR = path.resolve(__dirname, '.vibe-data');
  const HOST_DOMAINS_DB_FILE = path.join(DATA_DIR, 'host-domains.json');
  const ADS_DB_FILE = path.join(DATA_DIR, 'ads.json');

  const isLocalHostname = (hostname: string): boolean => {
    const h = hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1';
  };

  const parseStrictOrigin = (
    rawValue: string | undefined | null,
    options?: { allowHttpLocalhost?: boolean }
  ): string | null => {
    if (typeof rawValue !== 'string') return null;
    const trimmed = rawValue.trim();
    if (!trimmed || /\s/.test(trimmed)) return null;
    if (trimmed.includes('?') || trimmed.includes('#') || trimmed.endsWith('/')) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      if (parsed.username || parsed.password) return null;
      if (parsed.search || parsed.hash) return null;
      if (parsed.pathname !== '/') return null;
      if (parsed.origin === 'null') return null;
      if (parsed.protocol === 'http:') {
        if (!options?.allowHttpLocalhost || !isLocalHostname(parsed.hostname)) return null;
      }
      return parsed.origin.toLowerCase();
    } catch {
      return null;
    }
  };

  const parseValidatedBaseUrl = (rawValue: string | undefined | null): string => {
    if (typeof rawValue !== 'string') return '';
    const trimmed = rawValue.trim();
    if (!trimmed || trimmed === 'MY_APP_URL' || /\s/.test(trimmed)) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      if (parsed.username || parsed.password) return '';
      if (parsed.protocol === 'http:' && (isProduction || !isLocalHostname(parsed.hostname))) {
        return '';
      }
      return parsed.origin.toLowerCase();
    } catch {
      return '';
    }
  };

  const CONFIGURED_APP_URL = parseValidatedBaseUrl(process.env.APP_URL);
  const CONFIGURED_APP_BASE_URL =
    parseValidatedBaseUrl(process.env.APP_BASE_URL) || CONFIGURED_APP_URL;

  const DEFAULT_APPROVED_ORIGINS = [
    'https://vibelife-life.sibusisozungou.workers.dev',
    'https://vibelife-46522.firebaseapp.com',
  ];

  const allowedExactOrigins = new Set<string>();
  for (const origin of DEFAULT_APPROVED_ORIGINS) {
    const normalized = parseStrictOrigin(origin);
    if (normalized) allowedExactOrigins.add(normalized);
  }
  if (CONFIGURED_APP_BASE_URL) {
    const normalized = parseStrictOrigin(CONFIGURED_APP_BASE_URL, {
      allowHttpLocalhost: !isProduction,
    });
    if (normalized) allowedExactOrigins.add(normalized);
  }
  if (CONFIGURED_APP_URL) {
    const normalized = parseStrictOrigin(CONFIGURED_APP_URL, {
      allowHttpLocalhost: !isProduction,
    });
    if (normalized) allowedExactOrigins.add(normalized);
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const rawEntry of process.env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = rawEntry.trim();
      if (!trimmed) continue;
      const normalized = parseStrictOrigin(trimmed, { allowHttpLocalhost: !isProduction });
      if (normalized) {
        allowedExactOrigins.add(normalized);
      } else {
        console.warn(`[CORS] Ignoring invalid ALLOWED_ORIGINS entry: "${trimmed}"`);
      }
    }
  }

  const isTrustedExternalOrigin = (originValue: string): boolean => {
    const normalizedOrigin = parseStrictOrigin(originValue, {
      allowHttpLocalhost: !isProduction,
    });
    if (!normalizedOrigin) return false;
    try {
      const host = new URL(normalizedOrigin).hostname.toLowerCase();
      if (!isProduction && isLocalHostname(host)) {
        return true;
      }
      if (allowedExactOrigins.has(normalizedOrigin)) {
        return true;
      }
      // Only admin-added host domains marked trustedForCors: true may authorize HTTPS CORS
      if (normalizedOrigin.startsWith('https://') && fs.existsSync(HOST_DOMAINS_DB_FILE)) {
        const raw = JSON.parse(fs.readFileSync(HOST_DOMAINS_DB_FILE, 'utf8'));
        if (
          Array.isArray(raw) &&
          raw.some(
            (item) =>
              item &&
              item.trustedForCors === true &&
              typeof item.domain === 'string' &&
              item.domain.toLowerCase() === host
          )
        ) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  app.use((req: Request, res: Response, next) => {
    const reqOrigin = req.get('origin') || '';
    if (reqOrigin) {
      const normalizedOrigin = parseStrictOrigin(reqOrigin, {
        allowHttpLocalhost: !isProduction,
      });
      if (normalizedOrigin && isTrustedExternalOrigin(normalizedOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Meta-Session, X-File-Mime');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'vibe' });
  });

  const parseTurnConfig = () => {
    const turnUrlPattern =
      /^turns?:(?:\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/i;
    const rawEntries = (process.env.TURN_URLS || '')
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    const validUrls: string[] = [];
    const invalidCount = { count: 0 };
    for (const entry of rawEntries) {
      if (/\s/.test(entry) || !turnUrlPattern.test(entry)) {
        invalidCount.count += 1;
        continue;
      }
      const portMatch = entry.match(/:(\d+)(?:\?|$)/);
      if (portMatch) {
        const port = Number(portMatch[1]);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          invalidCount.count += 1;
          continue;
        }
      }
      validUrls.push(entry);
    }
    const username = (process.env.TURN_USERNAME || '').trim();
    const credential = (process.env.TURN_CREDENTIAL || '').trim();
    const hasCredentials = Boolean(username && credential);
    const hasTurn = validUrls.length > 0;
    const credentialsIncomplete = hasTurn && Boolean(username || credential) && !hasCredentials;
    return {
      validUrls,
      invalidCount: invalidCount.count,
      username,
      credential,
      hasTurn,
      hasCredentials,
      credentialsIncomplete,
    };
  };

  const turnConfig = parseTurnConfig();
  if (turnConfig.invalidCount > 0) {
    console.warn(
      `[WebRTC] Ignored ${turnConfig.invalidCount} invalid TURN_URLS entr${turnConfig.invalidCount === 1 ? 'y' : 'ies'}.`
    );
  }
  if (!turnConfig.hasTurn) {
    console.warn(
      '[WebRTC] TURN relay is not configured (set TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL). Calls across strict mobile/cellular NATs may fail to connect.'
    );
  } else if (!turnConfig.hasCredentials) {
    console.warn(
      '[WebRTC] TURN_URLS is set without complete TURN_USERNAME and TURN_CREDENTIAL. Authenticated relay servers require both values.'
    );
  }

  app.get('/api/rtc-config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const iceServers: Array<{
      urls: string | string[];
      username?: string;
      credential?: string;
    }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];

    const member = await authenticateMemberRequest(req);
    const hasTurn = turnConfig.hasTurn && turnConfig.hasCredentials;
    if (member && hasTurn) {
      iceServers.push({
        urls: turnConfig.validUrls,
        username: turnConfig.username,
        credential: turnConfig.credential,
      });
    }

    res.json({
      iceServers,
      hasTurn,
      turnRequiresAuth: hasTurn && !member,
    });
  });

  const getPublicOriginFromRequest = (req: Request): string => {
    const rawHost = Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host'] || req.get('host') || '';
    const cleanHost = String(rawHost).split(',')[0].trim().replace(/[<>"'`\s]/g, '');
    if (cleanHost) {
      const candidate = parseValidatedBaseUrl(`https://${cleanHost}`);
      if (candidate) {
        try {
          const parsedHost = new URL(candidate).hostname;
          if (!isLocalHostname(parsedHost)) {
            return candidate;
          }
        } catch {
          // Fall through to configured base URL
        }
      }
    }
    return CONFIGURED_APP_BASE_URL;
  };

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = getPublicOriginFromRequest(req);
    res.type('text/plain');
    res.send(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin ? `${origin}/sitemap.xml` : '/sitemap.xml'}\n`);
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const origin = getPublicOriginFromRequest(req);
    const today = new Date().toISOString().slice(0, 10);
    const paths = [
      { loc: '/', priority: '1.0', changefreq: 'daily' },
      { loc: '/vibelife', priority: '1.0', changefreq: 'daily' },
      { loc: '/feed', priority: '0.9', changefreq: 'hourly' },
      { loc: '/pages', priority: '0.8', changefreq: 'daily' },
      { loc: '/live', priority: '0.9', changefreq: 'hourly' },
      { loc: '/search', priority: '0.7', changefreq: 'weekly' },
    ];
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...paths.map(
        (p) =>
          `  <url><loc>${origin}${p.loc}</loc><lastmod>${today}</lastmod><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`
      ),
      '</urlset>',
    ].join('\n');
    res.type('application/xml');
    res.send(xml);
  });

  // ================= REGISTERED MEMBERS AUTH & PERSISTENT STORAGE =================
  const FIREBASE_PROJECT_ID = (() => {
    const envApiKey = (process.env.VITE_FIREBASE_API_KEY || '').trim();
    const envId = (
      (envApiKey ? process.env.VITE_FIREBASE_PROJECT_ID : '') ||
      process.env.FIREBASE_PROJECT_ID ||
      ''
    )
      .trim()
      .toLowerCase();
    if (envId && envId !== 'remixed-project-id') return envId;
    try {
      const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      return String(parsed.projectId || 'vibelife-46522');
    } catch {
      return 'vibelife-46522';
    }
  })();

  const FIREBASE_DATABASE_ID = (() => {
    const envDbId = (process.env.VITE_FIREBASE_DATABASE_ID || '').trim();
    if (envDbId) return envDbId;
    try {
      const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { firestoreDatabaseId?: string };
      return String(parsed.firestoreDatabaseId || '(default)');
    } catch {
      return '(default)';
    }
  })();

  const USERS_DB_FILE = path.join(DATA_DIR, 'registered-users.json');
  const SESSIONS_DB_FILE = path.join(DATA_DIR, 'member-sessions.json');
  const ROOMS_DB_FILE = path.join(DATA_DIR, 'rooms-state.json');

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // Fallback if directory already exists or read-only
  }

  interface StoredRegisteredUser {
    uid: string;
    email: string;
    displayName: string;
    initials: string;
    passwordHash: string;
    createdAtMs: number;
  }

  interface AuthenticatedMember {
    uid: string;
    email: string;
    displayName: string;
    initials: string;
    provider: 'google' | 'registered';
    emailVerified?: boolean;
  }

  interface MemberSessionRecord {
    token: string;
    uid: string;
    email: string;
    displayName: string;
    initials: string;
    createdAtMs: number;
    expiresAtMs: number;
  }

  const MEMBER_SESSION_COOKIE = 'vibe_member_session';
  const MEMBER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const registeredUsersByEmail = new Map<string, StoredRegisteredUser>();
  const memberSessions = new Map<string, MemberSessionRecord>();
  const authRateLimitMap = new Map<string, { count: number; resetAtMs: number }>();

  const loadRegisteredUsersFromDisk = () => {
    try {
      if (!fs.existsSync(USERS_DB_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(USERS_DB_FILE, 'utf8'));
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && typeof item.email === 'string' && typeof item.passwordHash === 'string' && typeof item.uid === 'string') {
            registeredUsersByEmail.set(item.email.toLowerCase(), item as StoredRegisteredUser);
          }
        }
      }
    } catch {
      // Ignore corrupt initial file
    }
  };

  const saveRegisteredUsersToDisk = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${USERS_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Array.from(registeredUsersByEmail.values()), null, 2), 'utf8');
      fs.renameSync(tmp, USERS_DB_FILE);
    } catch {
      // Ignore write error in ephemeral environments
    }
  };

  const loadMemberSessionsFromDisk = () => {
    try {
      if (!fs.existsSync(SESSIONS_DB_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(SESSIONS_DB_FILE, 'utf8'));
      const now = Date.now();
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && typeof item.token === 'string' && typeof item.expiresAtMs === 'number' && item.expiresAtMs > now) {
            memberSessions.set(item.token, item as MemberSessionRecord);
          }
        }
      }
    } catch {
      // Ignore corrupt sessions cache
    }
  };

  const saveMemberSessionsToDisk = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const now = Date.now();
      const active = Array.from(memberSessions.values()).filter((s) => s.expiresAtMs > now);
      const tmp = `${SESSIONS_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(active.slice(-500), null, 2), 'utf8');
      fs.renameSync(tmp, SESSIONS_DB_FILE);
    } catch {
      // Ignore write error in ephemeral environments
    }
  };

  loadRegisteredUsersFromDisk();
  loadMemberSessionsFromDisk();

  const makeInitials = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'VB';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  };

  const hashPassword = async (password: string): Promise<string> => {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    return `scrypt:${salt}:${derived.toString('hex')}`;
  };

  const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hashHex] = parts;
    try {
      const expected = Buffer.from(hashHex, 'hex');
      const actual = await new Promise<Buffer>((resolve, reject) => {
        crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
          if (err) reject(err);
          else resolve(key);
        });
      });
      if (expected.length !== actual.length) return false;
      return crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  };

  const checkAuthRateLimit = (req: Request): boolean => {
    const now = Date.now();
    for (const [ipKey, entry] of authRateLimitMap.entries()) {
      if (now > entry.resetAtMs) authRateLimitMap.delete(ipKey);
    }
    const rawIp = Array.isArray(req.headers['x-forwarded-for'])
      ? req.headers['x-forwarded-for'][0]
      : req.headers['x-forwarded-for'] || req.ip || 'unknown';
    const key = String(rawIp).split(',')[0].trim();
    const cur = authRateLimitMap.get(key);
    if (!cur || now > cur.resetAtMs) {
      authRateLimitMap.set(key, { count: 1, resetAtMs: now + 10 * 60 * 1000 });
      return true;
    }
    if (cur.count >= 25) return false;
    cur.count += 1;
    return true;
  };

  const isHttpsRequest = (req: Request): boolean => {
    const rawProto = Array.isArray(req.headers['x-forwarded-proto'])
      ? req.headers['x-forwarded-proto'][0]
      : req.headers['x-forwarded-proto'] || req.protocol || 'http';
    return String(rawProto).split(',')[0].trim().toLowerCase() === 'https';
  };

  const setSessionCookie = (req: Request, res: Response, token: string, maxAgeSec: number) => {
    const secure = isHttpsRequest(req);
    const attrs = [
      `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      'Path=/',
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
      ...(secure ? ['Secure'] : []),
    ];
    res.setHeader('Set-Cookie', attrs.join('; '));
  };

  const getCookieValue = (req: Request, name: string): string | null => {
    const cookieHeader = req.get('cookie') || '';
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      if (k === name) {
        try {
          return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
          return part.slice(idx + 1).trim();
        }
      }
    }
    return null;
  };

  // Cached Google X.509 public certs for verifying Firebase ID tokens
  let cachedGoogleCerts: { certs: Record<string, string>; expiresAtMs: number } = {
    certs: {},
    expiresAtMs: 0,
  };

  const getGooglePublicCerts = async (): Promise<Record<string, string>> => {
    const now = Date.now();
    if (now < cachedGoogleCerts.expiresAtMs && Object.keys(cachedGoogleCerts.certs).length > 0) {
      return cachedGoogleCerts.certs;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(
        'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
        { signal: controller.signal }
      );
      if (!res.ok) return cachedGoogleCerts.certs;
      const certs = (await res.json()) as Record<string, string>;
      const cc = res.headers.get('cache-control') || '';
      const maxAgeMatch = cc.match(/max-age=(\d+)/i);
      const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
      cachedGoogleCerts = {
        certs,
        expiresAtMs: now + Math.max(60_000, Math.min(maxAgeMs, 6 * 3600 * 1000)),
      };
      return certs;
    } catch {
      return cachedGoogleCerts.certs;
    } finally {
      clearTimeout(timer);
    }
  };

  const verifyFirebaseIdToken = async (idToken: string): Promise<AuthenticatedMember | null> => {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      if (header.alg !== 'RS256' || !header.kid) return null;
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        aud?: string;
        iss?: string;
        sub?: string;
        exp?: number;
        iat?: number;
        auth_time?: number;
        email?: string;
        email_verified?: boolean;
        name?: string;
      };
      const nowSec = Math.floor(Date.now() / 1000);
      if (
        payload.aud !== FIREBASE_PROJECT_ID ||
        payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        typeof payload.exp !== 'number' ||
        payload.exp <= nowSec ||
        typeof payload.iat !== 'number' ||
        payload.iat > nowSec + 300 ||
        (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) ||
        payload.email_verified !== true
      ) {
        return null;
      }

      const certs = await getGooglePublicCerts();
      const cert = certs[header.kid];
      if (!cert) return null;

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${parts[0]}.${parts[1]}`);
      verifier.end();
      const signatureValid = verifier.verify(cert, Buffer.from(parts[2], 'base64url'));
      if (!signatureValid) return null;

      const email = typeof payload.email === 'string' ? payload.email : '';
      const displayName =
        (typeof payload.name === 'string' && payload.name.trim()) ||
        (email ? email.split('@')[0] : 'Member');
      return {
        uid: payload.sub.slice(0, 128),
        email,
        displayName: displayName.slice(0, 60),
        initials: makeInitials(displayName),
        provider: 'google',
        emailVerified: true,
      };
    } catch {
      return null;
    }
  };

  const ADMIN_EMAIL = 'sibusisozungou@gmail.com';

  const isAdminMember = (member: AuthenticatedMember | null | undefined): boolean =>
    Boolean(
      member &&
        member.provider === 'google' &&
        member.emailVerified === true &&
        member.email.toLowerCase() === ADMIN_EMAIL
    );

  const isAllowedRequestHostMatch = (
    originOrReferer: string,
    directHostHeader: string,
    forwardedHostHeader: string
  ): boolean => {
    const strictOrigin = parseStrictOrigin(originOrReferer, {
      allowHttpLocalhost: !isProduction,
    });
    if (strictOrigin) {
      if (isTrustedExternalOrigin(strictOrigin)) return true;
      try {
        const originHost = new URL(strictOrigin).host.toLowerCase();
        const directHost = directHostHeader.trim().toLowerCase();
        if (directHost && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(directHost) && originHost === directHost) {
          return true;
        }
        const fwdHost = forwardedHostHeader.split(',')[0].trim().toLowerCase();
        if (fwdHost && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(fwdHost) && originHost === fwdHost) {
          return allowedExactOrigins.has(`https://${fwdHost}`);
        }
      } catch {
        return false;
      }
      return false;
    }
    return false;
  };

  const isSafeMutationRequest = (req: Request): boolean => {
    const authHeader = req.get('authorization') || '';
    if (/^Bearer\s+.+$/i.test(authHeader)) return true;

    const rawDirectHost = req.get('host') || '';
    const rawForwardedHost = Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host'] || '';

    const origin = req.get('origin') || '';
    if (origin) {
      return isAllowedRequestHostMatch(origin, rawDirectHost, rawForwardedHost);
    }

    const referer = req.get('referer') || '';
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        return isAllowedRequestHostMatch(refOrigin, rawDirectHost, rawForwardedHost);
      } catch {
        return false;
      }
    }

    // Modern browsers send Sec-Fetch-Site even when Origin/Referer are stripped.
    const secFetchSite = String(req.get('sec-fetch-site') || '').trim().toLowerCase();
    if (secFetchSite === 'cross-site') {
      return false;
    }

    return true;
  };

  const resolveAuthenticatedMemberFromToken = async (
    rawToken: string | null | undefined
  ): Promise<AuthenticatedMember | null> => {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const token = rawToken.trim();
    if (!token) return null;

    // 1. Check server-issued Registered Member session token
    if (/^[a-f0-9]{32,128}$/i.test(token)) {
      const sess = memberSessions.get(token);
      if (sess && Date.now() <= sess.expiresAtMs) {
        return {
          uid: sess.uid,
          email: sess.email,
          displayName: sess.displayName,
          initials: sess.initials,
          provider: 'registered',
        };
      }
      if (sess) memberSessions.delete(token);
      return null;
    }

    // 2. Check Firebase ID token (Google Sign-In)
    if (token.includes('.') && token.length <= 4096) {
      return await verifyFirebaseIdToken(token);
    }

    return null;
  };

  const getRequestAuthToken = (req: Request): string | null => {
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch) return bearerMatch[1].trim();
    return getCookieValue(req, MEMBER_SESSION_COOKIE);
  };

  const authenticateMemberRequest = async (req: Request): Promise<AuthenticatedMember | null> => {
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch) {
      const verified = await resolveAuthenticatedMemberFromToken(bearerMatch[1]);
      if (verified) return verified;
    }
    const cookieToken = getCookieValue(req, MEMBER_SESSION_COOKIE);
    if (cookieToken) {
      return await resolveAuthenticatedMemberFromToken(cookieToken);
    }
    return null;
  };

  app.get('/api/auth/me', async (req: Request, res: Response) => {
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const cookieToken = getCookieValue(req, MEMBER_SESSION_COOKIE);
    const rawToken = bearerMatch?.[1] || cookieToken;
    const member = await resolveAuthenticatedMemberFromToken(rawToken);
    if (!member || member.provider !== 'registered' || !rawToken) {
      res.json({ user: null, sessionToken: null });
      return;
    }
    res.json({
      user: member,
      sessionToken: rawToken,
    });
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Too many registration attempts. Wait a few minutes and try again.' });
      return;
    }
    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 60) : '';
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (displayName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }
    const existing = registeredUsersByEmail.get(email);
    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    const uid = `reg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const initials = makeInitials(displayName);
    const stored: StoredRegisteredUser = {
      uid,
      email,
      displayName,
      initials,
      passwordHash,
      createdAtMs: Date.now(),
    };
    registeredUsersByEmail.set(email, stored);
    saveRegisteredUsersToDisk();

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    memberSessions.set(sessionToken, {
      token: sessionToken,
      uid,
      email,
      displayName,
      initials,
      createdAtMs: now,
      expiresAtMs: now + MEMBER_SESSION_TTL_MS,
    });
    saveMemberSessionsToDisk();
    setSessionCookie(req, res, sessionToken, Math.floor(MEMBER_SESSION_TTL_MS / 1000));

    res.status(201).json({
      user: {
        uid,
        email,
        displayName,
        initials,
        provider: 'registered',
      },
      sessionToken,
    });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Too many login attempts. Wait a few minutes and try again.' });
      return;
    }
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const DUMMY_SCRYPT_HASH = `scrypt:${'0'.repeat(32)}:${'0'.repeat(128)}`;
    const stored = registeredUsersByEmail.get(email);
    const passwordMatches = await verifyPassword(
      password,
      stored ? stored.passwordHash : DUMMY_SCRYPT_HASH
    );
    if (!stored || !passwordMatches) {
      res.status(401).json({
        error: 'Invalid email or password. Please check your details and try again.',
      });
      return;
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    memberSessions.set(sessionToken, {
      token: sessionToken,
      uid: stored.uid,
      email: stored.email,
      displayName: stored.displayName,
      initials: stored.initials,
      createdAtMs: now,
      expiresAtMs: now + MEMBER_SESSION_TTL_MS,
    });
    saveMemberSessionsToDisk();
    setSessionCookie(req, res, sessionToken, Math.floor(MEMBER_SESSION_TTL_MS / 1000));

    res.json({
      user: {
        uid: stored.uid,
        email: stored.email,
        displayName: stored.displayName,
        initials: stored.initials,
        provider: 'registered',
      },
      sessionToken,
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    let removed = false;
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch) {
      removed = memberSessions.delete(bearerMatch[1].trim()) || removed;
    }
    const cookieToken = getCookieValue(req, MEMBER_SESSION_COOKIE);
    if (cookieToken) {
      removed = memberSessions.delete(cookieToken) || removed;
    }
    if (removed) saveMemberSessionsToDisk();
    setSessionCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  // Group video room invite redirect links (note: /app is handled directly by the SPA so PWA start_url returns 200 OK)

  app.get('/j/today', (_req: Request, res: Response) => {
    res.redirect(302, '/today');
  });

  app.get('/j/:roomId', (req: Request, res: Response) => {
    const rawId = String(req.params.roomId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (!rawId) {
      res.redirect(302, '/?tab=live');
      return;
    }
    if (rawId.toLowerCase() === 'today' || rawId === 'vibelife-today') {
      res.redirect(302, '/today');
      return;
    }
    res.redirect(302, `/?join=${encodeURIComponent(rawId)}`);
  });

  // Configurable Open Video Room — free guest pass window controlled via env vars (defaults to inactive when unset)
  const SPECIAL_TODAY_ROOM_ID = 'vibelife-today';
  const DEFAULT_SPECIAL_TODAY_TIMEZONE = 'Africa/Johannesburg';
  const resolveValidTimeZone = (rawTz: string | undefined): string => {
    const candidate = (rawTz || '').trim() || DEFAULT_SPECIAL_TODAY_TIMEZONE;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: candidate });
      return candidate;
    } catch {
      console.warn(
        `[SpecialToday] Invalid SPECIAL_TODAY_TIMEZONE "${candidate}"; falling back to ${DEFAULT_SPECIAL_TODAY_TIMEZONE}.`
      );
      return DEFAULT_SPECIAL_TODAY_TIMEZONE;
    }
  };
  const getTimeZoneOffsetMs = (utcMs: number, timeZone: string): number => {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
    const hour = parts.hour === '24' ? 0 : Number(parts.hour);
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      hour,
      Number(parts.minute),
      Number(parts.second)
    );
    return asUtc - Math.floor(utcMs / 1000) * 1000;
  };
  const zonedDayBoundsMs = (
    dateStr: string,
    timeZone: string
  ): { startMs: number; endMs: number } | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    const startGuess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
    const endGuess = Date.UTC(year, month - 1, day, 23, 59, 59, 999);
    const startMs = startGuess - getTimeZoneOffsetMs(startGuess, timeZone);
    const endMs = endGuess - getTimeZoneOffsetMs(endGuess, timeZone);
    return { startMs, endMs };
  };
  const parseSpecialTodayConfig = () => {
    const timeZone = resolveValidTimeZone(process.env.SPECIAL_TODAY_TIMEZONE);
    const rawEnabled = (process.env.SPECIAL_TODAY_ENABLED || '').trim().toLowerCase();
    const rawFreeMin = Number(process.env.SPECIAL_TODAY_FREE_MINUTES);
    const freeMinutes =
      Number.isFinite(rawFreeMin) && rawFreeMin >= 5 && rawFreeMin <= 180
        ? Math.round(rawFreeMin)
        : 45;

    if (rawEnabled === 'false') {
      return {
        configured: false,
        alwaysOpen: false,
        timeZone,
        dateLabel: null as string | null,
        startMs: null as number | null,
        endMs: null as number | null,
        freeMinutes,
      };
    }

    const rawStart = (process.env.SPECIAL_TODAY_START || '').trim();
    const rawEnd = (process.env.SPECIAL_TODAY_END || '').trim();
    if (rawStart && rawEnd) {
      const startMs = Date.parse(rawStart);
      const endMs = Date.parse(rawEnd);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
        return {
          configured: true,
          alwaysOpen: false,
          timeZone,
          dateLabel: new Intl.DateTimeFormat('en-CA', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date(startMs)),
          startMs,
          endMs,
          freeMinutes,
        };
      }
      console.warn('[SpecialToday] Ignoring invalid SPECIAL_TODAY_START/SPECIAL_TODAY_END window.');
    }

    const rawDate = (process.env.SPECIAL_TODAY_DATE || '').trim();
    if (rawDate) {
      const bounds = zonedDayBoundsMs(rawDate, timeZone);
      if (bounds) {
        return {
          configured: true,
          alwaysOpen: false,
          timeZone,
          dateLabel: rawDate,
          startMs: bounds.startMs,
          endMs: bounds.endMs,
          freeMinutes,
        };
      }
      console.warn(`[SpecialToday] Ignoring invalid SPECIAL_TODAY_DATE "${rawDate}" (expected YYYY-MM-DD).`);
    }

    if (rawEnabled === 'true') {
      return {
        configured: true,
        alwaysOpen: true,
        timeZone,
        dateLabel: null as string | null,
        startMs: null as number | null,
        endMs: null as number | null,
        freeMinutes,
      };
    }

    return {
      configured: false,
      alwaysOpen: false,
      timeZone,
      dateLabel: null as string | null,
      startMs: null as number | null,
      endMs: null as number | null,
      freeMinutes,
    };
  };

  const specialTodayConfig = parseSpecialTodayConfig();
  const SPECIAL_TODAY_START_MS = specialTodayConfig.startMs;
  const SPECIAL_TODAY_END_MS = specialTodayConfig.endMs;
  const SPECIAL_GUEST_PASS_MS = specialTodayConfig.freeMinutes * 60 * 1000;
  const SPECIAL_TODAY_STATE_FILE = path.join(DATA_DIR, 'special-today.json');
  let specialTodayDisabledByAdmin = false;

  try {
    if (fs.existsSync(SPECIAL_TODAY_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SPECIAL_TODAY_STATE_FILE, 'utf8')) as {
        disabledByAdmin?: boolean;
      };
      specialTodayDisabledByAdmin = Boolean(parsed?.disabledByAdmin);
    }
  } catch {
    // Ignore corrupt state file
  }

  const saveSpecialTodayState = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${SPECIAL_TODAY_STATE_FILE}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ disabledByAdmin: specialTodayDisabledByAdmin, updatedAtMs: Date.now() }, null, 2),
        'utf8'
      );
      fs.renameSync(tmp, SPECIAL_TODAY_STATE_FILE);
    } catch {
      // Ignore disk write failure
    }
  };

  const isSpecialTodayActive = (nowMs = Date.now()): boolean => {
    if (specialTodayDisabledByAdmin || !specialTodayConfig.configured) return false;
    if (specialTodayConfig.alwaysOpen) return true;
    if (SPECIAL_TODAY_START_MS === null || SPECIAL_TODAY_END_MS === null) return false;
    return nowMs >= SPECIAL_TODAY_START_MS && nowMs <= SPECIAL_TODAY_END_MS;
  };

  // Persistent registries for authenticated member rooms, ended history, live broadcasts, lounge chat & stage requests
  const guestRooms = new Map<string, GuestVideoRoomRecord>();
  const endedRoomsHistory: GuestVideoRoomRecord[] = [];
  const guestLiveSessions = new Map<string, GuestLiveSessionRecord>();
  const guestLoungeMessages: GuestLoungeMessageRecord[] = [];
  const roomChatHistory = new Map<string, WsRoomChatMessage[]>();
  const roomStageRequests = new Map<string, Map<string, WsStageRequestItem>>();
  const roomHostIds = new Map<string, string>();
  const roomModeratorIds = new Map<string, Set<string>>();
  const roomApprovedSpeakers = new Map<string, Set<string>>();
  const GUEST_ROOM_TTL_MS = 24 * 60 * 60 * 1000;
  const ROOM_HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

  const loadRoomsStateFromDisk = () => {
    try {
      if (!fs.existsSync(ROOMS_DB_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(ROOMS_DB_FILE, 'utf8')) as {
        rooms?: GuestVideoRoomRecord[];
        endedRoomsHistory?: GuestVideoRoomRecord[];
        liveSessions?: GuestLiveSessionRecord[];
        loungeMessages?: GuestLoungeMessageRecord[];
      };
      if (Array.isArray(raw.rooms)) {
        for (const r of raw.rooms) {
          if (r?.id && r.status === 'active') guestRooms.set(r.id, r);
        }
      }
      if (Array.isArray(raw.endedRoomsHistory)) {
        for (const r of raw.endedRoomsHistory.slice(0, 100)) {
          if (r?.id) endedRoomsHistory.push({ ...r, status: 'ended' });
        }
      }
      if (Array.isArray(raw.liveSessions)) {
        for (const s of raw.liveSessions) {
          if (s?.id && s.status === 'live') guestLiveSessions.set(s.id, s);
        }
      }
      if (Array.isArray(raw.loungeMessages)) {
        for (const m of raw.loungeMessages.slice(-80)) {
          if (m?.id && m.text) guestLoungeMessages.push(m);
        }
      }
    } catch {
      // Ignore corrupt cache file
    }
  };

  const saveRoomsStateToDisk = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${ROOMS_DB_FILE}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify(
          {
            rooms: Array.from(guestRooms.values()).slice(0, 100),
            endedRoomsHistory: endedRoomsHistory.slice(0, 100),
            liveSessions: Array.from(guestLiveSessions.values()).slice(0, 100),
            loungeMessages: guestLoungeMessages.slice(-100),
          },
          null,
          2
        ),
        'utf8'
      );
      fs.renameSync(tmp, ROOMS_DB_FILE);
    } catch {
      // Ignore disk write failure
    }
  };

  loadRoomsStateFromDisk();

  const recordEndedRoomHistory = (room: GuestVideoRoomRecord) => {
    const entry: GuestVideoRoomRecord = { ...room, status: 'ended' };
    const existingIdx = endedRoomsHistory.findIndex((r) => r.id === entry.id);
    if (existingIdx !== -1) endedRoomsHistory.splice(existingIdx, 1);
    endedRoomsHistory.unshift(entry);
    if (endedRoomsHistory.length > 100) {
      endedRoomsHistory.length = 100;
    }
  };

  const pruneExpiredGuestRooms = () => {
    const cutoff = Date.now() - GUEST_ROOM_TTL_MS;
    const historyCutoff = Date.now() - ROOM_HISTORY_TTL_MS;
    let changed = false;
    for (const [id, room] of guestRooms.entries()) {
      if (room.status === 'ended' || room.createdAtMs < cutoff) {
        recordEndedRoomHistory(room);
        guestRooms.delete(id);
        changed = true;
      }
    }
    for (let i = endedRoomsHistory.length - 1; i >= 0; i -= 1) {
      if (endedRoomsHistory[i].createdAtMs < historyCutoff) {
        endedRoomsHistory.splice(i, 1);
        changed = true;
      }
    }
    for (const [id, live] of guestLiveSessions.entries()) {
      if (live.status === 'ended' || live.createdAtMs < cutoff) {
        guestLiveSessions.delete(id);
        changed = true;
      }
    }
    if (changed) saveRoomsStateToDisk();
  };

  // Forward declarations initialized when wss attaches below
  let broadcastRoomEvent: (roomKey: string, payload: Record<string, unknown>) => void = () => {};
  let dropRoomPeers: (roomKey: string) => void = () => {};
  let checkRoomModeratorPermission: (
    roomId: string,
    member: AuthenticatedMember,
    rawToken: string | null | undefined
  ) => Promise<boolean> = async () => false;

  const ensureSpecialTodayRoom = (): GuestVideoRoomRecord | null => {
    const active = isSpecialTodayActive();
    const existing = guestRooms.get(SPECIAL_TODAY_ROOM_ID);
    if (active) {
      if (existing && existing.status === 'active') {
        return existing;
      }
      const created: GuestVideoRoomRecord = {
        id: SPECIAL_TODAY_ROOM_ID,
        name: `Today Special Open Video Room · Free ${specialTodayConfig.freeMinutes}-Min Guest Pass`,
        roomType: 'group',
        hostId: 'vibelife_today_host',
        hostName: 'Vibelife Host',
        status: 'active',
        participantCount: 1,
        visibility: 'public',
        createdAtMs:
          SPECIAL_TODAY_START_MS !== null ? Math.max(SPECIAL_TODAY_START_MS, Date.now()) : Date.now(),
      };
      guestRooms.set(SPECIAL_TODAY_ROOM_ID, created);
      saveRoomsStateToDisk();
      return created;
    }

    if (existing) {
      recordEndedRoomHistory(existing);
      guestRooms.delete(SPECIAL_TODAY_ROOM_ID);
      dropRoomPeers(`video:${SPECIAL_TODAY_ROOM_ID}`);
      saveRoomsStateToDisk();
    }
    return null;
  };

  ensureSpecialTodayRoom();

  app.get('/api/special-today', (_req: Request, res: Response) => {
    const room = ensureSpecialTodayRoom();
    const active = isSpecialTodayActive();
    res.json({
      active,
      configured: specialTodayConfig.configured,
      timezone: specialTodayConfig.timeZone,
      disabledByAdmin: specialTodayDisabledByAdmin,
      roomId: SPECIAL_TODAY_ROOM_ID,
      specialPath: '/today',
      todayDate: specialTodayConfig.dateLabel,
      freeMinutes: specialTodayConfig.freeMinutes,
      startsAtMs: SPECIAL_TODAY_START_MS,
      endsAtMs: SPECIAL_TODAY_END_MS,
      room: active ? room : null,
    });
  });

  app.post('/api/special-today/toggle', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member || !isAdminMember(member)) {
      res.status(403).json({ error: 'Admin sign-in required to change today open room access.' });
      return;
    }
    const wantEnabled = Boolean(req.body?.active);
    specialTodayDisabledByAdmin = !wantEnabled;
    saveSpecialTodayState();
    const room = ensureSpecialTodayRoom();
    const active = isSpecialTodayActive();
    res.json({
      ok: true,
      active,
      configured: specialTodayConfig.configured,
      timezone: specialTodayConfig.timeZone,
      disabledByAdmin: specialTodayDisabledByAdmin,
      roomId: SPECIAL_TODAY_ROOM_ID,
      specialPath: '/today',
      freeMinutes: specialTodayConfig.freeMinutes,
      endsAtMs: SPECIAL_TODAY_END_MS,
      room: active ? room : null,
    });
  });

  app.get('/api/rooms', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    const openToday = isSpecialTodayActive();
    if (!member && !openToday) {
      res.status(401).json({ error: 'Log in or register an account to view active training video rooms.' });
      return;
    }
    ensureSpecialTodayRoom();
    pruneExpiredGuestRooms();
    const list = Array.from(guestRooms.values())
      .filter(
        (r) =>
          r.status === 'active' &&
          (r.visibility !== 'private' ||
            (member && (r.hostId === member.uid || r.calleeId === member.uid || isAdminMember(member))))
      )
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ rooms: list, specialTodayActive: openToday });
  });

  app.get('/api/rooms/:roomId', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    const openToday = isSpecialTodayActive();
    if (!member && !openToday) {
      res.status(401).json({ error: 'Log in or register an account to join this video room.' });
      return;
    }
    ensureSpecialTodayRoom();
    pruneExpiredGuestRooms();
    const roomId = String(req.params.roomId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const room = guestRooms.get(roomId);
    if (!room || room.status !== 'active') {
      res.status(404).json({ error: 'Video room not found or has ended.' });
      return;
    }
    if (
      room.visibility === 'private' &&
      (!member || (room.hostId !== member.uid && room.calleeId !== member.uid && !isAdminMember(member)))
    ) {
      res.status(403).json({ error: 'Private video call is restricted to call participants.' });
      return;
    }
    res.json({ room, specialTodayActive: openToday });
  });

  app.post('/api/rooms', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Only registered members can start a video room. Please log in or register.' });
      return;
    }
    pruneExpiredGuestRooms();
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const requestedId =
      typeof req.body?.id === 'string'
        ? req.body.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    const requestedType = req.body?.roomType === 'direct_call' ? 'direct_call' : 'group';
    const calleeId =
      typeof req.body?.calleeId === 'string'
        ? req.body.calleeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    const calleeName =
      typeof req.body?.calleeName === 'string'
        ? req.body.calleeName.trim().slice(0, 60)
        : '';

    if (!rawName) {
      res.status(400).json({ error: 'Conference name is required.' });
      return;
    }

    const id = requestedId || `vroom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const existing = guestRooms.get(id);
    if (existing && existing.hostId !== member.uid) {
      res.status(409).json({ error: 'A room with this ID already exists.' });
      return;
    }

    const isDirect = requestedType === 'direct_call' && Boolean(calleeId);
    const room: GuestVideoRoomRecord = {
      id,
      name: rawName.slice(0, 100),
      roomType: isDirect ? 'direct_call' : 'group',
      hostId: member.uid,
      hostName: member.displayName,
      ...(isDirect ? { calleeId, calleeName: calleeName || 'Member' } : {}),
      status: 'active',
      participantCount: 1,
      visibility: isDirect ? 'private' : 'public',
      createdAtMs: existing?.createdAtMs || Date.now(),
    };
    guestRooms.set(id, room);
    saveRoomsStateToDisk();
    res.status(201).json({ room });
  });

  app.post('/api/rooms/:roomId/end', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const roomId = String(req.params.roomId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const existing = guestRooms.get(roomId);
    if (!existing) {
      res.json({ ok: true });
      return;
    }
    if (existing.hostId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'Only the room host or admin can end this room.' });
      return;
    }
    existing.status = 'ended';
    recordEndedRoomHistory(existing);
    guestRooms.delete(roomId);
    saveRoomsStateToDisk();
    res.json({ ok: true });
  });

  app.get('/api/rooms-history', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Log in or register an account to view video room history.' });
      return;
    }
    pruneExpiredGuestRooms();
    const admin = isAdminMember(member);
    const list = endedRoomsHistory
      .filter((r) => admin || r.hostId === member.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ rooms: list });
  });

  app.delete('/api/rooms-history', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const admin = isAdminMember(member);
    let removedCount = 0;
    for (let i = endedRoomsHistory.length - 1; i >= 0; i -= 1) {
      const entry = endedRoomsHistory[i];
      if (admin || entry.hostId === member.uid) {
        roomChatHistory.delete(`video:${entry.id}`);
        endedRoomsHistory.splice(i, 1);
        removedCount += 1;
      }
    }
    if (removedCount > 0) saveRoomsStateToDisk();
    res.json({ ok: true, removedCount });
  });

  app.delete('/api/rooms/:roomId', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const roomId = String(req.params.roomId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    const activeRoom = guestRooms.get(roomId);
    const historyIdx = endedRoomsHistory.findIndex((r) => r.id === roomId);
    const historyRoom = historyIdx !== -1 ? endedRoomsHistory[historyIdx] : null;
    const targetRoom = activeRoom || historyRoom;

    const admin = isAdminMember(member);
    const rawToken = getRequestAuthToken(req);
    const hasFirestoreMod =
      !targetRoom && !admin ? await checkRoomModeratorPermission(roomId, member, rawToken) : false;
    if ((targetRoom && targetRoom.hostId !== member.uid && !admin) || (!targetRoom && !admin && !hasFirestoreMod)) {
      res.status(403).json({ error: 'Only the room host or admin can remove this room.' });
      return;
    }

    if (activeRoom) guestRooms.delete(roomId);
    if (historyIdx !== -1) endedRoomsHistory.splice(historyIdx, 1);
    roomChatHistory.delete(`video:${roomId}`);
    broadcastRoomEvent(`video:${roomId}`, { type: 'room:deleted', roomId });
    dropRoomPeers(`video:${roomId}`);
    saveRoomsStateToDisk();
    res.json({ ok: true, roomId });
  });

  app.delete('/api/rooms/:roomId/messages', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const roomId = String(req.params.roomId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    const knownRoom =
      guestRooms.get(roomId) ||
      endedRoomsHistory.find((r) => r.id === roomId) ||
      guestLiveSessions.get(roomId);
    const admin = isAdminMember(member);
    const rawToken = getRequestAuthToken(req);
    const isTrackedHost =
      roomHostIds.get(`video:${roomId}`) === member.uid ||
      roomHostIds.get(`live:${roomId}`) === member.uid ||
      Boolean(roomModeratorIds.get(`video:${roomId}`)?.has(member.uid)) ||
      Boolean(roomModeratorIds.get(`live:${roomId}`)?.has(member.uid));
    const isHost = Boolean(
      admin ||
        (knownRoom && knownRoom.hostId === member.uid) ||
        (!knownRoom && (isTrackedHost || (await checkRoomModeratorPermission(roomId, member, rawToken))))
    );

    if (!isHost) {
      // Allow non-host sender to remove ONLY their own messages from room chat history
      for (const prefix of ['video:', 'live:']) {
        const key = `${prefix}${roomId}`;
        const existingMsgs = roomChatHistory.get(key) || [];
        const remaining = existingMsgs.filter((m) => m.senderId !== member.uid);
        roomChatHistory.set(key, remaining);
      }
      res.json({ ok: true, scope: 'own' });
      return;
    }

    roomChatHistory.delete(`video:${roomId}`);
    roomChatHistory.delete(`live:${roomId}`);
    broadcastRoomEvent(`video:${roomId}`, { type: 'room:chat-cleared', roomId });
    broadcastRoomEvent(`live:${roomId}`, { type: 'room:chat-cleared', roomId });
    res.json({ ok: true, scope: 'all' });
  });

  app.delete('/api/rooms/:roomId/messages/:messageId', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const roomId = String(req.params.roomId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const messageId = String(req.params.messageId || '').slice(0, 128);
    if (!roomId || !messageId) {
      res.status(400).json({ error: 'Invalid room or message ID.' });
      return;
    }
    const knownRoom =
      guestRooms.get(roomId) ||
      endedRoomsHistory.find((r) => r.id === roomId) ||
      guestLiveSessions.get(roomId);
    const admin = isAdminMember(member);
    const rawToken = getRequestAuthToken(req);
    const isTrackedHost =
      roomHostIds.get(`video:${roomId}`) === member.uid ||
      roomHostIds.get(`live:${roomId}`) === member.uid ||
      Boolean(roomModeratorIds.get(`video:${roomId}`)?.has(member.uid)) ||
      Boolean(roomModeratorIds.get(`live:${roomId}`)?.has(member.uid));
    const isHost = Boolean(
      admin ||
        (knownRoom && knownRoom.hostId === member.uid) ||
        (!knownRoom && (isTrackedHost || (await checkRoomModeratorPermission(roomId, member, rawToken))))
    );

    let foundTarget = false;
    for (const prefix of ['video:', 'live:']) {
      const key = `${prefix}${roomId}`;
      const list = roomChatHistory.get(key);
      if (!list) continue;
      const target = list.find((m) => m.id === messageId);
      if (!target) continue;
      foundTarget = true;
      if (!admin && !isHost && target.senderId !== member.uid) {
        res.status(403).json({ error: 'You can only remove your own chat messages.' });
        return;
      }
      roomChatHistory.set(
        key,
        list.filter((m) => m.id !== messageId)
      );
      broadcastRoomEvent(key, { type: 'room:chat-deleted', roomId, messageId });
    }

    res.json({ ok: true, removed: foundTarget });
  });

  app.get('/api/live-sessions', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Log in or register an account to view live broadcasts.' });
      return;
    }
    pruneExpiredGuestRooms();
    const sessions = Array.from(guestLiveSessions.values())
      .filter((s) => s.status === 'live')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ sessions });
  });

  app.get('/api/live-sessions/:sessionId', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Log in or register an account to join this live broadcast.' });
      return;
    }
    pruneExpiredGuestRooms();
    const sessionId = String(req.params.sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const session = guestLiveSessions.get(sessionId);
    if (!session || session.status !== 'live') {
      res.status(404).json({ error: 'Live broadcast not found or has ended.' });
      return;
    }
    res.json({ session });
  });

  app.post('/api/live-sessions', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Only registered members can go live. Please log in or register.' });
      return;
    }
    pruneExpiredGuestRooms();
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const rawTopic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const requestedId =
      typeof req.body?.id === 'string'
        ? req.body.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';

    if (!rawTitle) {
      res.status(400).json({ error: 'Broadcast title is required.' });
      return;
    }

    const id = requestedId || `live_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const session: GuestLiveSessionRecord = {
      id,
      title: rawTitle.slice(0, 100),
      topic: rawTopic.slice(0, 60),
      hostId: member.uid,
      hostName: member.displayName,
      hostInitials: member.initials,
      status: 'live',
      participantCount: 1,
      spectatorCount: 0,
      createdAtMs: Date.now(),
    };
    guestLiveSessions.set(id, session);
    saveRoomsStateToDisk();
    res.status(201).json({ session });
  });

  app.post('/api/live-sessions/:sessionId/end', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const sessionId = String(req.params.sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const existing = guestLiveSessions.get(sessionId);
    if (!existing) {
      res.json({ ok: true });
      return;
    }
    if (existing.hostId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'Only the broadcast host or admin can end this stream.' });
      return;
    }
    existing.status = 'ended';
    guestLiveSessions.delete(sessionId);
    saveRoomsStateToDisk();
    res.json({ ok: true });
  });

  app.delete('/api/live-sessions/:sessionId', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const sessionId = String(req.params.sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (!sessionId) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const existing = guestLiveSessions.get(sessionId);
    const admin = isAdminMember(member);
    const rawToken = getRequestAuthToken(req);
    const hasFirestoreMod =
      !existing && !admin ? await checkRoomModeratorPermission(sessionId, member, rawToken) : false;
    if ((existing && existing.hostId !== member.uid && !admin) || (!existing && !admin && !hasFirestoreMod)) {
      res.status(403).json({ error: 'Only the broadcast host or admin can remove this stream.' });
      return;
    }
    if (existing) guestLiveSessions.delete(sessionId);
    roomChatHistory.delete(`live:${sessionId}`);
    broadcastRoomEvent(`live:${sessionId}`, { type: 'room:deleted', roomId: sessionId });
    dropRoomPeers(`live:${sessionId}`);
    saveRoomsStateToDisk();
    res.json({ ok: true, sessionId });
  });

  app.get('/api/lounge-messages', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Log in or register an account to read member lounge messages.' });
      return;
    }
    res.json({ messages: guestLoungeMessages.slice(-80) });
  });

  app.post('/api/lounge-messages', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Only registered members can send messages.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 400) : '';
    if (!text) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    const message: GuestLoungeMessageRecord = {
      id: `lounge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      senderId: member.uid,
      senderName: member.displayName,
      text,
      createdAtMs: Date.now(),
    };
    guestLoungeMessages.push(message);
    if (guestLoungeMessages.length > 120) {
      guestLoungeMessages.splice(0, guestLoungeMessages.length - 120);
    }
    saveRoomsStateToDisk();
    res.status(201).json({ message });
  });

  app.delete('/api/lounge-messages', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const admin = isAdminMember(member);
    let removedCount = 0;
    for (let i = guestLoungeMessages.length - 1; i >= 0; i -= 1) {
      if (admin || guestLoungeMessages[i].senderId === member.uid) {
        guestLoungeMessages.splice(i, 1);
        removedCount += 1;
      }
    }
    if (removedCount > 0) saveRoomsStateToDisk();
    res.json({ ok: true, removedCount, scope: admin ? 'all' : 'own' });
  });

  app.delete('/api/lounge-messages/:messageId', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const messageId = String(req.params.messageId || '').slice(0, 128);
    const idx = guestLoungeMessages.findIndex((m) => m.id === messageId);
    if (idx === -1) {
      res.json({ ok: true, removed: false });
      return;
    }
    if (guestLoungeMessages[idx].senderId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'You can only remove your own lounge messages.' });
      return;
    }
    guestLoungeMessages.splice(idx, 1);
    saveRoomsStateToDisk();
    res.json({ ok: true, removed: true });
  });

  app.get('/api/search', async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQuery) {
      res.status(400).json({ error: 'Query parameter q is required.' });
      return;
    }

    const q = rawQuery.slice(0, 140);
    const encoded = encodeURIComponent(q);

    const [wikiData, ddgData] = await Promise.all([
      fetchWithTimeout(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&utf8=&format=json&srlimit=6`
      ),
      fetchWithTimeout(
        `https://api.duckduckgo.com/?q=${encoded}&format=json&no_html=1&skip_disambig=1`
      ),
    ]);

    const results: SearchResultItem[] = [];

    if (ddgData && typeof ddgData.AbstractText === 'string' && ddgData.AbstractText.trim()) {
      results.push({
        id: 'ddg-abstract',
        source: 'Web',
        platform: ddgData.AbstractSource || 'Web',
        title: ddgData.Heading || q,
        subtitle: ddgData.AbstractSource || 'Instant Answer',
        snippet: ddgData.AbstractText.trim(),
        url: validateSafeHttpUrl(
          typeof ddgData.AbstractURL === 'string' ? ddgData.AbstractURL : '',
          `https://www.google.com/search?q=${encoded}`
        ),
      });
    }

    if (wikiData?.query?.search && Array.isArray(wikiData.query.search)) {
      for (const item of wikiData.query.search) {
        const cleanSnippet = String(item.snippet || '')
          .replace(/<[^>]+>/g, '')
          .replace(/&quot;/g, '"')
          .replace(/&#039;/g, "'")
          .replace(/&amp;/g, '&');
        results.push({
          id: `wiki-${item.pageid}`,
          source: 'Web',
          platform: 'Wikipedia',
          title: String(item.title || q),
          subtitle: 'Wikipedia',
          snippet: cleanSnippet,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`,
        });
      }
    }

    res.json({
      query: q,
      googleUrl: `https://www.google.com/search?q=${encoded}`,
      results,
    });
  });

  // ================= BIBLICAL SCRIPTURE PROXY & CACHE API =================
  const BIBLE_CACHE_DIR = path.join(DATA_DIR, 'bible-cache');
  const ALLOWED_BIBLE_TRANSLATIONS: Record<string, string> = {
    kjv: 'King James Version',
    web: 'World English Bible',
    asv: 'American Standard Version',
    bbe: 'Bible in Basic English',
  };

  interface CachedBibleVerse {
    bookId: string;
    bookName: string;
    chapter: number;
    verse: number;
    text: string;
  }

  interface CachedBiblePassage {
    reference: string;
    bookName: string;
    chapter: number;
    translationId: 'kjv' | 'web' | 'asv' | 'bbe';
    translationName: string;
    verses: CachedBibleVerse[];
    source: 'api' | 'cache';
  }

  const fetchOrCacheBiblePassage = async (
    passageQuery: string,
    translationId: 'kjv' | 'web' | 'asv' | 'bbe'
  ): Promise<CachedBiblePassage | null> => {
    const cleanQuery = passageQuery
      .replace(/[^a-zA-Z0-9\s:,-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    if (!cleanQuery) return null;

    const cacheKey = `${translationId}_${cleanQuery.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const cacheFile = path.resolve(BIBLE_CACHE_DIR, `${cacheKey}.json`);
    const resolvedBase = path.resolve(BIBLE_CACHE_DIR);

    if (cacheFile.startsWith(resolvedBase + path.sep) && fs.existsSync(cacheFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as CachedBiblePassage;
        if (parsed && Array.isArray(parsed.verses) && parsed.verses.length > 0) {
          return { ...parsed, source: 'cache' };
        }
      } catch {
        // Re-fetch if cache file is malformed
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const apiUrl = `https://bible-api.com/${encodeURIComponent(cleanQuery)}?translation=${encodeURIComponent(translationId)}`;
      const upstream = await fetch(apiUrl, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'VibeLife-Bible/1.0',
        },
      });
      if (!upstream.ok) return null;
      const json = (await upstream.json().catch(() => null)) as {
        reference?: string;
        translation_id?: string;
        translation_name?: string;
        verses?: Array<{
          book_id?: string;
          book_name?: string;
          chapter?: number;
          verse?: number;
          text?: string;
        }>;
      } | null;

      if (!json || !Array.isArray(json.verses) || json.verses.length === 0) {
        return null;
      }

      const verses: CachedBibleVerse[] = json.verses
        .map((v) => ({
          bookId: String(v.book_id || '').toLowerCase(),
          bookName: String(v.book_name || cleanQuery),
          chapter: Number(v.chapter || 1),
          verse: Number(v.verse || 1),
          text: String(v.text || '').replace(/\s+/g, ' ').trim(),
        }))
        .filter((v) => v.text.length > 0);

      if (verses.length === 0) return null;

      const normalized: CachedBiblePassage = {
        reference: String(json.reference || cleanQuery),
        bookName: verses[0].bookName,
        chapter: verses[0].chapter,
        translationId,
        translationName:
          String(json.translation_name || ALLOWED_BIBLE_TRANSLATIONS[translationId] || 'Bible'),
        verses,
        source: 'api',
      };

      try {
        if (!fs.existsSync(resolvedBase)) {
          fs.mkdirSync(resolvedBase, { recursive: true });
        }
        if (cacheFile.startsWith(resolvedBase + path.sep)) {
          fs.writeFileSync(cacheFile, JSON.stringify(normalized), 'utf8');
        }
      } catch {
        // Safe to continue if cache write fails
      }

      return normalized;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  app.get('/api/bible/passage', async (req: Request, res: Response) => {
    const rawTranslation =
      typeof req.query.translation === 'string' ? req.query.translation.trim().toLowerCase() : 'web';
    const translationId: 'kjv' | 'web' | 'asv' | 'bbe' =
      rawTranslation === 'kjv' ||
      rawTranslation === 'web' ||
      rawTranslation === 'asv' ||
      rawTranslation === 'bbe'
        ? rawTranslation
        : 'web';

    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawBook = typeof req.query.book === 'string' ? req.query.book.trim() : '';
    const rawChapter = typeof req.query.chapter === 'string' ? req.query.chapter.trim() : '';

    let passageQuery = rawQ;
    if (!passageQuery && rawBook) {
      const chapNum = Math.max(1, Math.min(150, Number.parseInt(rawChapter || '1', 10) || 1));
      passageQuery = `${rawBook} ${chapNum}`;
    }

    if (!passageQuery) {
      res.status(400).json({ error: 'Provide either q or book and chapter parameters.' });
      return;
    }

    const passage = await fetchOrCacheBiblePassage(passageQuery, translationId);
    if (!passage) {
      res.status(404).json({
        error: `Could not load passage "${passageQuery}" in ${translationId.toUpperCase()}.`,
      });
      return;
    }

    res.json(passage);
  });

  app.get('/api/bible/search', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const rawTranslation =
      typeof req.query.translation === 'string' ? req.query.translation.trim().toLowerCase() : 'web';
    const translationId: 'kjv' | 'web' | 'asv' | 'bbe' =
      rawTranslation === 'kjv' ||
      rawTranslation === 'web' ||
      rawTranslation === 'asv' ||
      rawTranslation === 'bbe'
        ? rawTranslation
        : 'web';

    if (!rawQ) {
      res.status(400).json({ error: 'Query parameter q is required.' });
      return;
    }

    // Attempt direct Scripture reference lookup first (e.g. "John 3:16", "Psalm 23", "1 Cor 13")
    const looksLikeRef = /^(?:[1-3]\s*)?[a-zA-Z][a-zA-Z\s]{1,22}\s+\d{1,3}(?::\d{1,3}(?:-\d{1,3})?)?$/.test(
      rawQ
    );
    const passage = looksLikeRef ? await fetchOrCacheBiblePassage(rawQ, translationId) : null;

    const verseMatches: Array<{
      reference: string;
      bookName: string;
      chapter: number;
      verse: number;
      text: string;
      translationId: string;
    }> = [];

    try {
      const needle = rawQ.toLowerCase();
      if (!looksLikeRef && needle.length >= 3 && fs.existsSync(BIBLE_CACHE_DIR)) {
        const files = fs
          .readdirSync(BIBLE_CACHE_DIR)
          .filter((name) => name.startsWith(`${translationId}_`) && name.endsWith('.json'))
          .slice(0, 120);
        for (const fileName of files) {
          if (verseMatches.length >= 24) break;
          const fullPath = path.resolve(BIBLE_CACHE_DIR, fileName);
          if (!fullPath.startsWith(path.resolve(BIBLE_CACHE_DIR) + path.sep)) continue;
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as CachedBiblePassage;
          for (const v of parsed.verses || []) {
            if (v.text.toLowerCase().includes(needle)) {
              verseMatches.push({
                reference: `${v.bookName} ${v.chapter}:${v.verse}`,
                bookName: v.bookName,
                chapter: v.chapter,
                verse: v.verse,
                text: v.text,
                translationId: parsed.translationId,
              });
              if (verseMatches.length >= 24) break;
            }
          }
        }
      }
    } catch {
      // Safe fallback to passage-only search
    }

    res.json({
      query: rawQ,
      translationId,
      passage,
      verseMatches,
    });
  });

  // ================= TRUSTED SERVER-VERIFIED BIBLE TRIVIA SCORING =================
  const TRIVIA_SCORES_DB_FILE = path.join(DATA_DIR, 'bible-trivia-scores.json');

  interface ServerTriviaScoreRecord {
    id: string;
    userId: string;
    userName: string;
    userInitials: string;
    category: string;
    difficulty: string;
    score: number;
    totalQuestions: number;
    streakBest: number;
    visibility: 'public';
    verifiedByServer: true;
    createdAtMs: number;
  }

  interface ServerTriviaRoundState {
    id: string;
    userId: string;
    userName: string;
    userInitials: string;
    category: string;
    difficulty: string;
    questionIds: string[];
    answeredIndices: Record<string, number>;
    score: number;
    currentStreak: number;
    bestStreak: number;
    finished: boolean;
    createdAtMs: number;
    expiresAtMs: number;
  }

  const activeTriviaRounds = new Map<string, ServerTriviaRoundState>();
  const triviaQuestionBank = new Map(BIBLE_TRIVIA_QUESTIONS.map((q) => [q.id, q]));

  const readServerTriviaScores = (): ServerTriviaScoreRecord[] => {
    try {
      if (!fs.existsSync(TRIVIA_SCORES_DB_FILE)) return [];
      const parsed = JSON.parse(fs.readFileSync(TRIVIA_SCORES_DB_FILE, 'utf8'));
      return Array.isArray(parsed) ? (parsed as ServerTriviaScoreRecord[]) : [];
    } catch {
      return [];
    }
  };

  const writeServerTriviaScores = (items: ServerTriviaScoreRecord[]) => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${TRIVIA_SCORES_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items.slice(0, 200), null, 2), 'utf8');
      fs.renameSync(tmp, TRIVIA_SCORES_DB_FILE);
    } catch {
      // Ignore write error in read-only runtimes
    }
  };

  const pruneExpiredTriviaRounds = () => {
    const now = Date.now();
    for (const [id, r] of activeTriviaRounds.entries()) {
      if (r.expiresAtMs <= now) activeTriviaRounds.delete(id);
    }
  };

  app.get('/api/bible/trivia/leaderboard', (_req: Request, res: Response) => {
    const scores = readServerTriviaScores().sort((a, b) => {
      const pctA = a.totalQuestions > 0 ? a.score / a.totalQuestions : 0;
      const pctB = b.totalQuestions > 0 ? b.score / b.totalQuestions : 0;
      if (pctB !== pctA) return pctB - pctA;
      if (b.score !== a.score) return b.score - a.score;
      return b.streakBest - a.streakBest;
    });
    res.json({ scores: scores.slice(0, 80) });
  });

  app.post('/api/bible/trivia/start', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to start a verified Bible Trivia round.' });
      return;
    }
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Too many trivia requests. Wait a moment and try again.' });
      return;
    }
    pruneExpiredTriviaRounds();

    const category = String(req.body?.category || 'All').trim().slice(0, 60) || 'All';
    const difficulty = String(req.body?.difficulty || 'All').trim().slice(0, 30) || 'All';
    const matching = BIBLE_TRIVIA_QUESTIONS.filter((q) => {
      if (category !== 'All' && q.category !== category) return false;
      if (difficulty !== 'All' && q.difficulty !== difficulty) return false;
      return true;
    });
    const source = matching.length > 0 ? [...matching] : [...BIBLE_TRIVIA_QUESTIONS];
    for (let i = source.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      [source[i], source[j]] = [source[j], source[i]];
    }
    const selected = source.slice(0, Math.min(10, source.length));
    const roundId = `bround_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const now = Date.now();
    activeTriviaRounds.set(roundId, {
      id: roundId,
      userId: member.uid,
      userName: member.displayName,
      userInitials: member.initials,
      category,
      difficulty,
      questionIds: selected.map((q) => q.id),
      answeredIndices: {},
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
      finished: false,
      createdAtMs: now,
      expiresAtMs: now + 60 * 60 * 1000,
    });

    // Never expose correctIndex in /start payload so answers cannot be scraped from the network response
    res.status(201).json({
      roundId,
      totalQuestions: selected.length,
      questions: selected.map((q) => ({
        id: q.id,
        category: q.category,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        reference: q.reference,
        book: q.book,
        chapter: q.chapter,
      })),
    });
  });

  app.post('/api/bible/trivia/answer', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    pruneExpiredTriviaRounds();

    const roundId = String(req.body?.roundId || '').trim();
    const questionId = String(req.body?.questionId || '').trim();
    const selectedIndex = Number(req.body?.selectedIndex);
    const round = activeTriviaRounds.get(roundId);
    if (!round || round.userId !== member.uid) {
      res.status(404).json({ error: 'Active trivia round not found.' });
      return;
    }
    if (round.finished) {
      res.status(409).json({ error: 'This trivia round has already finished.' });
      return;
    }
    if (!round.questionIds.includes(questionId)) {
      res.status(400).json({ error: 'Question does not belong to this trivia round.' });
      return;
    }
    if (Object.prototype.hasOwnProperty.call(round.answeredIndices, questionId)) {
      res.status(409).json({ error: 'This question has already been answered in this round.' });
      return;
    }
    if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
      res.status(400).json({ error: 'Select a valid answer choice (0-3).' });
      return;
    }
    const q = triviaQuestionBank.get(questionId);
    if (!q) {
      res.status(404).json({ error: 'Trivia question not found.' });
      return;
    }

    round.answeredIndices[questionId] = selectedIndex;
    const isCorrect = selectedIndex === q.correctIndex;
    if (isCorrect) {
      round.score += 1;
      round.currentStreak += 1;
      round.bestStreak = Math.max(round.bestStreak, round.currentStreak);
    } else {
      round.currentStreak = 0;
    }

    res.json({
      questionId,
      selectedIndex,
      correct: isCorrect,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      reference: q.reference,
      score: round.score,
      currentStreak: round.currentStreak,
      bestStreak: round.bestStreak,
      answeredCount: Object.keys(round.answeredIndices).length,
      totalQuestions: round.questionIds.length,
    });
  });

  app.post('/api/bible/trivia/finish', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    pruneExpiredTriviaRounds();

    const roundId = String(req.body?.roundId || '').trim();
    const round = activeTriviaRounds.get(roundId);
    if (!round || round.userId !== member.uid) {
      res.status(404).json({ error: 'Trivia round not found.' });
      return;
    }
    if (round.finished) {
      res.status(409).json({ error: 'Score already submitted for this trivia round.' });
      return;
    }

    round.finished = true;
    const totalQuestions = Math.max(1, round.questionIds.length);
    const record: ServerTriviaScoreRecord = {
      id: `bscore_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      userId: member.uid,
      userName: member.displayName,
      userInitials: member.initials,
      category: round.category,
      difficulty: round.difficulty,
      score: Math.max(0, Math.min(totalQuestions, round.score)),
      totalQuestions,
      streakBest: Math.max(0, Math.min(totalQuestions, round.bestStreak)),
      visibility: 'public',
      verifiedByServer: true,
      createdAtMs: Date.now(),
    };
    const existing = readServerTriviaScores();
    writeServerTriviaScores([record, ...existing]);
    activeTriviaRounds.delete(roundId);
    res.status(201).json({ record });
  });

  // ================= X-STYLE LIVE TRENDING STORIES API =================
  interface ServerTrendingStory {
    id: string;
    rank: number;
    category: 'For You' | 'Trending' | 'News' | 'Entertainment' | 'Sports' | 'Business';
    regionLabel: string;
    headline: string;
    summary: string;
    hashtag: string;
    postsCount: number;
    sourceLabel?: string;
    externalUrl?: string;
    createdAtMs: number;
  }

  let cachedNewsHeadlines: { fetchedAtMs: number; items: ServerTrendingStory[] } | null = null;

  const fetchLiveNewsHeadlines = async (): Promise<ServerTrendingStory[]> => {
    const nowMs = Date.now();
    if (cachedNewsHeadlines && nowMs - cachedNewsHeadlines.fetchedAtMs < 5 * 60 * 1000) {
      return cachedNewsHeadlines.items;
    }
    const items: ServerTrendingStory[] = [];
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2800);
      const res = await fetch(
        'https://news.google.com/rss?hl=en-ZA&gl=ZA&ceid=ZA:en',
        {
          signal: controller.signal,
          headers: { 'User-Agent': 'VibeLife/1.0' },
        }
      ).finally(() => clearTimeout(timer));

      if (res.ok) {
        const xml = await res.text();
        const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
        const decodeEntities = (s: string) =>
          s
            .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim();

        for (let i = 0; i < Math.min(6, itemMatches.length); i += 1) {
          const block = itemMatches[i];
          const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '';
          const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '';
          const sourceRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || 'World & SA News';
          const cleanTitle = decodeEntities(titleRaw).replace(/\s+-\s+[^-]+$/, '').slice(0, 110);
          const cleanSource = decodeEntities(sourceRaw).slice(0, 48);
          const cleanLink = decodeEntities(linkRaw);
          if (!cleanTitle) continue;
          const lower = cleanTitle.toLowerCase();
          const cat: ServerTrendingStory['category'] =
            /\b(match|fc|cup|goal|springbok|proteas|bafana|cricket|rugby|soccer|nba|f1)\b/.test(lower)
              ? 'Sports'
              : /\b(rand|market|economy|bank|business|startup|oil|gold|shares|price)\b/.test(lower)
              ? 'Business'
              : /\b(music|film|album|concert|festival|award|amapiano|actor|celebrity)\b/.test(lower)
              ? 'Entertainment'
              : 'News';
          const words = cleanTitle
            .replace(/[^a-zA-Z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length > 3)
            .slice(0, 2)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
          const hashtag = `#${words.join('') || 'BreakingNews'}`;
          items.push({
            id: `news_trend_${i + 1}`,
            rank: i + 1,
            category: cat,
            regionLabel: `${cat} · South Africa`,
            headline: cleanTitle,
            summary: `Live headline via ${cleanSource}. Join the conversation on VibeLife.`,
            hashtag,
            postsCount: Math.max(420, 4800 - i * 520),
            sourceLabel: cleanSource,
            externalUrl: /^https?:\/\//i.test(cleanLink) ? cleanLink : undefined,
            createdAtMs: nowMs - i * 180000,
          });
        }
      }
    } catch {
      // Safe fallback when offline or DNS restricted
    }
    cachedNewsHeadlines = { fetchedAtMs: nowMs, items };
    return items;
  };

  app.get('/api/trending', async (_req: Request, res: Response) => {
    const nowMs = Date.now();
    const vibes = readJsonArray<{
      id: string;
      caption: string;
      hashtags: string[];
      category: string;
      viewsCount: number;
      likesCount: number;
      createdAtMs: number;
    }>(VIBES_DB_FILE);

    const tagMetrics = new Map<
      string,
      { count: number; engagement: number; sampleCaption: string; category: string }
    >();
    for (const v of vibes) {
      const score = (v.viewsCount || 1) + (v.likesCount || 0) * 8;
      for (const rawTag of Array.isArray(v.hashtags) ? v.hashtags : []) {
        const tag = String(rawTag || '').trim();
        if (!tag) continue;
        const prev = tagMetrics.get(tag) || {
          count: 0,
          engagement: 0,
          sampleCaption: v.caption,
          category: v.category,
        };
        tagMetrics.set(tag, {
          count: prev.count + 1,
          engagement: prev.engagement + score,
          sampleCaption: prev.sampleCaption || v.caption,
          category: prev.category || v.category,
        });
      }
    }

    const communityStories: ServerTrendingStory[] = Array.from(tagMetrics.entries())
      .sort((a, b) => b[1].engagement - a[1].engagement)
      .slice(0, 6)
      .map(([tag, info], idx) => ({
        id: `vibe_trend_${idx}_${tag.replace(/[^a-zA-Z0-9]/g, '')}`,
        rank: idx + 1,
        category:
          info.category === 'Business'
            ? 'Business'
            : info.category === 'Music' || info.category === 'Dance' || info.category === 'Comedy'
            ? 'Entertainment'
            : 'Trending',
        regionLabel: `Trending on VibeLife · ${info.category}`,
        headline: tag,
        summary: info.sampleCaption.slice(0, 140),
        hashtag: tag,
        postsCount: Math.max(120, info.engagement),
        sourceLabel: 'VibeLife Vibes',
        createdAtMs: nowMs - idx * 120000,
      }));

    const liveNews = await fetchLiveNewsHeadlines();
    const combined = [...communityStories, ...liveNews]
      .slice(0, 14)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    res.json({ stories: combined });
  });

  // ================= META / FACEBOOK OAUTH, FRIENDS SEARCH & AD CAMPAIGN API =================
  const DEV_APP_ORIGIN = CONFIGURED_APP_URL;
  const SHARED_APP_ORIGIN = CONFIGURED_APP_BASE_URL;
  const PRIMARY_CLOUDFLARE_HOST = 'vibelife-life.sibusisozungou.workers.dev';
  const PRIMARY_CLOUDFLARE_ORIGIN = `https://${PRIMARY_CLOUDFLARE_HOST}`;
  const PRIMARY_CLOUDFLARE_APP_URL = `${PRIMARY_CLOUDFLARE_ORIGIN}/app/`;
  const DEV_FB_CALLBACK_URL = DEV_APP_ORIGIN
    ? `${DEV_APP_ORIGIN}/auth/facebook/callback`
    : '/auth/facebook/callback';
  const SHARED_FB_CALLBACK_URL = SHARED_APP_ORIGIN
    ? `${SHARED_APP_ORIGIN}/auth/facebook/callback`
    : '/auth/facebook/callback';
  const META_GRAPH_VERSION =
    (process.env.META_GRAPH_VERSION || 'v21.0').replace(/[^a-zA-Z0-9._-]/g, '') || 'v21.0';
  const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

  const SOCIAL_CROSSPOST_DB_FILE = path.join(DATA_DIR, 'social-crosspost.json');
  const PUBLIC_MEDIA_DIR = path.join(DATA_DIR, 'public-media');

  interface MetaIgAccountRecord {
    id: string;
    username: string;
    name?: string;
    profilePictureUrl?: string;
  }

  interface MetaPageRecord {
    id: string;
    name: string;
    pictureUrl?: string;
    accessToken: string;
    igAccount?: MetaIgAccountRecord | null;
  }

  interface MetaSessionRecord {
    sessionToken: string;
    accessToken: string;
    pageTokens: Map<string, string>;
    pages: MetaPageRecord[];
    profile: {
      id: string;
      name: string;
      pictureUrl?: string;
    };
    grantedScopes: string[];
    createdAtMs: number;
    expiresAtMs: number;
  }

  interface StoredSocialPageRecord {
    id: string;
    name: string;
    pictureUrl?: string;
    encryptedPageToken: string;
    igAccount?: MetaIgAccountRecord | null;
  }

  interface StoredCrosspostLog {
    id: string;
    createdAtMs: number;
    postExcerpt: string;
    hasImage: boolean;
    facebookPageName?: string;
    facebookStatus: 'published' | 'skipped' | 'failed';
    facebookPostUrl?: string;
    facebookError?: string;
    instagramUsername?: string;
    instagramStatus: 'published' | 'skipped' | 'failed';
    instagramError?: string;
  }

  interface ScheduledCrosspostIntent {
    targetFacebook: boolean;
    targetInstagram: boolean;
    targetProfileShare: boolean;
    includeVibeLifeLink: boolean;
    customShareUrl?: string;
    createdAtMs: number;
  }

  const DEFAULT_PERSONAL_FACEBOOK_PROFILE_URL = 'https://www.facebook.com/share/1E8k3rzBwi/';

  interface StoredUserSocialLink {
    uid: string;
    encryptedUserToken: string;
    fbProfile: {
      id: string;
      name: string;
      pictureUrl?: string;
    } | null;
    fbProfileUrl?: string;
    grantedScopes: string[];
    pages: StoredSocialPageRecord[];
    selectedPageId: string;
    autoCrosspostFacebook: boolean;
    autoCrosspostInstagram: boolean;
    autoPromptProfileShare: boolean;
    includeVibeLifeLink: boolean;
    instagramTextFallbackCard: boolean;
    vibeLifeShareUrl: string;
    enabledPlatforms?: string[];
    recentLogs: StoredCrosspostLog[];
    scheduledIntents: Record<string, ScheduledCrosspostIntent>;
    updatedAtMs: number;
  }

  const metaOAuthStates = new Map<
    string,
    { createdAtMs: number; redirectUri: string; openerOrigin?: string }
  >();
  const metaSessions = new Map<string, MetaSessionRecord>();
  const META_STATE_TTL_MS = 10 * 60 * 1000;
  const META_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

  const pruneMetaStores = () => {
    const now = Date.now();
    for (const [key, item] of metaOAuthStates.entries()) {
      if (now - item.createdAtMs > META_STATE_TTL_MS) {
        metaOAuthStates.delete(key);
      }
    }
    for (const [key, sess] of metaSessions.entries()) {
      if (now > sess.expiresAtMs) {
        metaSessions.delete(key);
      }
    }
  };

  const getMetaConfig = () => {
    const appId = (process.env.FACEBOOK_APP_ID || '').trim();
    const appSecret = (process.env.FACEBOOK_APP_SECRET || '').trim();
    return {
      appId,
      appSecret,
      configured: Boolean(appId && appSecret),
    };
  };

  const deriveMetaStorageKey = (): Buffer | null => {
    const secret = (process.env.FACEBOOK_APP_SECRET || '').trim();
    if (!secret) return null;
    return crypto.createHash('sha256').update(`vibelife-meta-v1:${secret}`).digest();
  };

  const encryptMetaToken = (plainToken: string): string => {
    const key = deriveMetaStorageKey();
    if (!key || !plainToken) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainToken, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  };

  const decryptMetaToken = (cipherText: string): string => {
    const key = deriveMetaStorageKey();
    if (!key || !cipherText || !cipherText.startsWith('v1:')) return '';
    try {
      const parts = cipherText.split(':');
      if (parts.length !== 4) return '';
      const iv = Buffer.from(parts[1], 'hex');
      const authTag = Buffer.from(parts[2], 'hex');
      const encrypted = Buffer.from(parts[3], 'hex');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
      return plain.toString('utf8');
    } catch {
      return '';
    }
  };

  const loadSocialLinksStore = (): Record<string, StoredUserSocialLink> => {
    try {
      if (!fs.existsSync(SOCIAL_CROSSPOST_DB_FILE)) return {};
      const parsed = JSON.parse(fs.readFileSync(SOCIAL_CROSSPOST_DB_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, StoredUserSocialLink>;
      }
      return {};
    } catch {
      return {};
    }
  };

  const saveSocialLinksStore = (store: Record<string, StoredUserSocialLink>) => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(SOCIAL_CROSSPOST_DB_FILE, JSON.stringify(store, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only runtimes
    }
  };

  const createEmptyUserSocialLink = (uid: string): StoredUserSocialLink => ({
    uid,
    encryptedUserToken: '',
    fbProfile: null,
    fbProfileUrl: DEFAULT_PERSONAL_FACEBOOK_PROFILE_URL,
    grantedScopes: [],
    pages: [],
    selectedPageId: '',
    autoCrosspostFacebook: true,
    autoCrosspostInstagram: true,
    autoPromptProfileShare: true,
    includeVibeLifeLink: true,
    instagramTextFallbackCard: true,
    vibeLifeShareUrl: PRIMARY_CLOUDFLARE_APP_URL,
    enabledPlatforms: ['facebook', 'instagram', 'whatsapp', 'x', 'linkedin', 'telegram', 'threads'],
    recentLogs: [],
    scheduledIntents: {},
    updatedAtMs: Date.now(),
  });

  const prunePublicMediaFiles = () => {
    try {
      if (!fs.existsSync(PUBLIC_MEDIA_DIR)) return;
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const entries = fs.readdirSync(PUBLIC_MEDIA_DIR);
      for (const entry of entries) {
        const resolved = path.resolve(PUBLIC_MEDIA_DIR, entry);
        if (!resolved.startsWith(path.resolve(PUBLIC_MEDIA_DIR) + path.sep)) continue;
        const stat = fs.statSync(resolved);
        if (stat.isFile() && stat.mtimeMs < cutoff) {
          fs.unlinkSync(resolved);
        }
      }
    } catch {
      // Ignore cleanup errors
    }
  };

  const validateSafeHttpUrl = (raw: string, fallback: string): string => {
    const trimmed = raw.trim().slice(0, 500);
    if (!trimmed) return fallback;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // Fall through to fallback
    }
    return fallback;
  };

  const parseImageDataUrl = (
    imageDataUrl: string
  ): { mimeType: string; ext: 'png' | 'jpg' | 'webp'; buffer: Buffer } | null => {
    const match = imageDataUrl.trim().match(
      /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i
    );
    if (!match) return null;
    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const ext: 'png' | 'jpg' | 'webp' =
      mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length === 0 || buffer.length > 5.5 * 1024 * 1024) {
      return null;
    }
    return { mimeType, ext, buffer };
  };

  const savePublicMediaImage = (parsed: {
    ext: 'png' | 'jpg' | 'webp';
    buffer: Buffer;
  }): string | null => {
    try {
      prunePublicMediaFiles();
      const baseDir = path.resolve(PUBLIC_MEDIA_DIR);
      if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
      }
      const fileName = `vibe_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${parsed.ext}`;
      const resolved = path.resolve(baseDir, fileName);
      if (!resolved.startsWith(baseDir + path.sep)) return null;
      fs.writeFileSync(resolved, parsed.buffer);
      return fileName;
    } catch {
      return null;
    }
  };

  const getMetaRedirectUri = (req: Request): string => {
    if (CONFIGURED_APP_BASE_URL) {
      return `${CONFIGURED_APP_BASE_URL}/auth/facebook/callback`;
    }
    const rawProto = Array.isArray(req.headers['x-forwarded-proto'])
      ? req.headers['x-forwarded-proto'][0]
      : req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const proto = String(rawProto).split(',')[0].trim() === 'http' ? 'http' : 'https';
    const rawHost = Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
    const host = String(rawHost)
      .split(',')[0]
      .trim()
      .replace(/[^a-zA-Z0-9.:-]/g, '');
    return `${proto}://${host || 'localhost:3000'}/auth/facebook/callback`;
  };

  const getMetaSessionFromRequest = (req: Request): MetaSessionRecord | null => {
    pruneMetaStores();
    const headerSession = (req.get('x-meta-session') || '').trim();
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+([a-f0-9]{32,128})$/i);
    const candidate = /^[a-f0-9]{32,128}$/i.test(headerSession)
      ? headerSession
      : bearerMatch?.[1] || '';
    if (!candidate) return null;
    const session = metaSessions.get(candidate);
    if (!session || Date.now() > session.expiresAtMs) {
      if (session) metaSessions.delete(candidate);
      return null;
    }
    return session;
  };

  const callMetaGraph = async <T = any>(
    endpointPath: string,
    accessToken: string,
    options: { method?: 'GET' | 'POST'; body?: URLSearchParams } = {}
  ): Promise<{ ok: boolean; status: number; data: T | null; errorMessage?: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const url = `${META_GRAPH_BASE}${endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`}`;
      const res = await fetch(url, {
        method: options.method || 'GET',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          ...(options.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(options.body ? { body: options.body.toString() } : {}),
      });
      const json = (await res.json().catch(() => null)) as any;
      if (!res.ok || json?.error) {
        const msg =
          typeof json?.error?.error_user_msg === 'string' && json.error.error_user_msg
            ? json.error.error_user_msg
            : typeof json?.error?.message === 'string'
              ? json.error.message
              : `Meta Graph API returned HTTP ${res.status}`;
        return { ok: false, status: res.status || 400, data: json, errorMessage: msg };
      }
      return { ok: true, status: res.status, data: json as T };
    } catch {
      return { ok: false, status: 502, data: null, errorMessage: 'Unable to reach Meta Graph API.' };
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchMetaManagedPages = async (accessToken: string): Promise<MetaPageRecord[]> => {
    const pagesRes = await callMetaGraph<{
      data?: Array<{
        id: string;
        name?: string;
        access_token?: string;
        picture?: { data?: { url?: string } };
        instagram_business_account?: {
          id: string;
          username?: string;
          name?: string;
          profile_picture_url?: string;
        };
      }>;
    }>(
      '/me/accounts?fields=id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}&limit=25',
      accessToken
    );

    if (!pagesRes.ok || !Array.isArray(pagesRes.data?.data)) {
      return [];
    }

    return pagesRes.data.data
      .filter((p) => typeof p.id === 'string' && p.id)
      .map((p) => ({
        id: String(p.id),
        name: String(p.name || 'Facebook Page'),
        ...(p.picture?.data?.url ? { pictureUrl: String(p.picture.data.url) } : {}),
        accessToken: typeof p.access_token === 'string' ? p.access_token : '',
        igAccount: p.instagram_business_account?.id
          ? {
              id: String(p.instagram_business_account.id),
              username: String(
                p.instagram_business_account.username ||
                  p.instagram_business_account.name ||
                  'instagram_page'
              ),
              ...(p.instagram_business_account.name
                ? { name: String(p.instagram_business_account.name) }
                : {}),
              ...(p.instagram_business_account.profile_picture_url
                ? { profilePictureUrl: String(p.instagram_business_account.profile_picture_url) }
                : {}),
            }
          : null,
      }));
  };

  const buildPublicSocialLinkState = (
    record: StoredUserSocialLink | null,
    ephemeralSession: MetaSessionRecord | null = null
  ) => {
    const cfg = getMetaConfig();
    const hasPersistentPages = Boolean(record && record.pages.length > 0 && record.fbProfile);
    const hasPersistentConnection = Boolean(record && record.fbProfile && (record.encryptedUserToken || hasPersistentPages));

    const effectivePages =
      hasPersistentPages && record
        ? record.pages.map((p) => ({
            id: p.id,
            name: p.name,
            ...(p.pictureUrl ? { pictureUrl: p.pictureUrl } : {}),
            igAccount: p.igAccount || null,
          }))
        : ephemeralSession
          ? ephemeralSession.pages.map((p) => ({
              id: p.id,
              name: p.name,
              ...(p.pictureUrl ? { pictureUrl: p.pictureUrl } : {}),
              igAccount: p.igAccount || null,
            }))
          : [];

    const selectedPageId =
      record?.selectedPageId && effectivePages.some((p) => p.id === record.selectedPageId)
        ? record.selectedPageId
        : effectivePages[0]?.id || '';
    const selectedPage = effectivePages.find((p) => p.id === selectedPageId) || null;

    return {
      configured: cfg.configured,
      storageProtected: Boolean(deriveMetaStorageKey()),
      fbConnected: hasPersistentConnection || Boolean(ephemeralSession),
      fbProfile: record?.fbProfile || ephemeralSession?.profile || null,
      fbProfileUrl: record?.fbProfileUrl || DEFAULT_PERSONAL_FACEBOOK_PROFILE_URL,
      grantedScopes:
        record && record.grantedScopes.length > 0
          ? record.grantedScopes
          : ephemeralSession?.grantedScopes || [],
      pages: effectivePages,
      selectedPageId: selectedPage?.id || '',
      selectedPageName: selectedPage?.name || '',
      selectedIgId: selectedPage?.igAccount?.id || '',
      selectedIgUsername: selectedPage?.igAccount?.username || '',
      autoCrosspostFacebook: record ? record.autoCrosspostFacebook : true,
      autoCrosspostInstagram: record ? record.autoCrosspostInstagram : Boolean(selectedPage?.igAccount),
      autoPromptProfileShare: record ? record.autoPromptProfileShare : true,
      includeVibeLifeLink: record ? record.includeVibeLifeLink : true,
      instagramTextFallbackCard: record ? record.instagramTextFallbackCard : true,
      vibeLifeShareUrl: record?.vibeLifeShareUrl || PRIMARY_CLOUDFLARE_APP_URL,
      enabledPlatforms: Array.isArray(record?.enabledPlatforms) && record.enabledPlatforms.length > 0
        ? record.enabledPlatforms
        : ['facebook', 'instagram', 'whatsapp', 'x', 'linkedin', 'telegram', 'threads'],
      recentLogs: (record?.recentLogs || []).slice(0, 20),
      devCallbackUrl: DEV_FB_CALLBACK_URL,
      sharedCallbackUrl: SHARED_FB_CALLBACK_URL,
    };
  };

  const renderOAuthCallbackHtml = (
    payload: Record<string, unknown>,
    title: string,
    heading: string,
    detail: string,
    targetOrigin?: string
  ) => {
    const safeTitle = title.replace(/[<>&"]/g, '');
    const safeHeading = heading.replace(/[<>&"]/g, '');
    const safeDetail = detail.replace(/[<>&"]/g, '');
    const serializedPayload = JSON.stringify(payload).replace(/</g, '\\u003c');
    const serializedOrigin = JSON.stringify(
      targetOrigin && isTrustedExternalOrigin(targetOrigin) ? targetOrigin : ''
    ).replace(/</g, '\\u003c');
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #07090f; color: #f4f6fb; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    .card { max-width: 420px; width: 100%; background: #101420; border: 1px solid #21293e; border-radius: 16px; padding: 24px; text-align: center; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #93a0ba; line-height: 1.5; margin: 0 0 16px; }
    button { background: #00d2ff; color: #050811; border: 0; border-radius: 10px; padding: 10px 18px; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeHeading}</h1>
    <p>${safeDetail}</p>
    <button type="button" onclick="window.close()">Close Window</button>
  </div>
  <script>
    (function() {
      var msg = ${serializedPayload};
      var targetOrigin = ${serializedOrigin} || window.location.origin;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, targetOrigin);
          setTimeout(function() { window.close(); }, 350);
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>`;
  };

  app.get('/api/facebook/status', (req: Request, res: Response) => {
    const cfg = getMetaConfig();
    const session = getMetaSessionFromRequest(req);
    const redirectUri = getMetaRedirectUri(req);
    res.json({
      configured: cfg.configured,
      connected: Boolean(session),
      profile: session ? session.profile : null,
      grantedScopes: session ? session.grantedScopes : [],
      pages: session
        ? session.pages.map((p) => ({
            id: p.id,
            name: p.name,
            ...(p.pictureUrl ? { pictureUrl: p.pictureUrl } : {}),
            igAccount: p.igAccount || null,
          }))
        : [],
      graphVersion: META_GRAPH_VERSION,
      redirectUri,
      devCallbackUrl: DEV_FB_CALLBACK_URL,
      sharedCallbackUrl: SHARED_FB_CALLBACK_URL,
    });
  });

  app.get('/api/facebook/auth/url', (req: Request, res: Response) => {
    pruneMetaStores();
    const cfg = getMetaConfig();
    const redirectUri = getMetaRedirectUri(req);
    if (!cfg.configured) {
      res.status(400).json({
        configured: false,
        error:
          'Meta / Facebook App credentials (FACEBOOK_APP_ID and FACEBOOK_APP_SECRET) are not configured in Settings > Secrets yet.',
        redirectUri,
        devCallbackUrl: DEV_FB_CALLBACK_URL,
        sharedCallbackUrl: SHARED_FB_CALLBACK_URL,
      });
      return;
    }

    const includeIg = req.query.includeIg !== '0';
    const scopes = [
      'public_profile',
      'user_friends',
      'ads_management',
      'pages_show_list',
      'pages_read_engagement',
      'pages_manage_posts',
      ...(includeIg ? ['instagram_basic', 'instagram_content_publish'] : []),
    ];

    const state = crypto.randomBytes(24).toString('hex');
    const reqOrigin = req.get('origin') || '';
    const openerOrigin = isTrustedExternalOrigin(reqOrigin) ? reqOrigin : undefined;
    metaOAuthStates.set(state, { createdAtMs: Date.now(), redirectUri, openerOrigin });

    const params = new URLSearchParams({
      client_id: cfg.appId,
      redirect_uri: redirectUri,
      state,
      response_type: 'code',
      scope: scopes.join(','),
    });

    res.json({
      configured: true,
      url: `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth?${params.toString()}`,
      redirectUri,
      includeIg,
    });
  });

  const handleFacebookOAuthCallback = async (req: Request, res: Response) => {
    pruneMetaStores();
    const errorParam = typeof req.query.error_description === 'string'
      ? req.query.error_description
      : typeof req.query.error === 'string'
        ? req.query.error
        : '';

    if (errorParam) {
      res
        .status(400)
        .send(
          renderOAuthCallbackHtml(
            { type: 'FACEBOOK_OAUTH_ERROR', error: errorParam.slice(0, 240) },
            'Facebook Connection Cancelled',
            'Facebook authorization was cancelled',
            errorParam.slice(0, 240)
          )
        );
      return;
    }

    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateRecord = state ? metaOAuthStates.get(state) : undefined;
    if (state) metaOAuthStates.delete(state);

    if (!stateRecord || !code) {
      res
        .status(400)
        .send(
          renderOAuthCallbackHtml(
            { type: 'FACEBOOK_OAUTH_ERROR', error: 'Invalid or expired Facebook OAuth state.' },
            'Facebook Auth Error',
            'Session Verification Failed',
            'Please close this popup and click Connect Facebook Account again.'
          )
        );
      return;
    }

    const cfg = getMetaConfig();
    if (!cfg.configured) {
      res
        .status(400)
        .send(
          renderOAuthCallbackHtml(
            { type: 'FACEBOOK_OAUTH_ERROR', error: 'FACEBOOK_APP_ID / FACEBOOK_APP_SECRET missing.' },
            'Facebook Not Configured',
            'Server Configuration Incomplete',
            'FACEBOOK_APP_ID and FACEBOOK_APP_SECRET must be set in Settings > Secrets.'
          )
        );
      return;
    }

    try {
      const tokenParams = new URLSearchParams({
        client_id: cfg.appId,
        client_secret: cfg.appSecret,
        redirect_uri: stateRecord.redirectUri,
        code,
      });

      const tokenRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${tokenParams.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const tokenJson = (await tokenRes.json().catch(() => null)) as any;

      if (!tokenRes.ok || !tokenJson?.access_token) {
        const msg = tokenJson?.error?.message || 'Failed to exchange Facebook authorization code.';
        res
          .status(400)
          .send(
            renderOAuthCallbackHtml(
              { type: 'FACEBOOK_OAUTH_ERROR', error: msg },
              'Facebook Auth Error',
              'Could Not Complete Facebook Login',
              msg,
              stateRecord.openerOrigin
            )
          );
        return;
      }

      let accessToken = String(tokenJson.access_token);
      let expiresInSec =
        typeof tokenJson.expires_in === 'number' && tokenJson.expires_in > 60
          ? tokenJson.expires_in
          : 3600;

      // Upgrade to 60-day long-lived token so /me/accounts issues non-expiring Page access tokens
      try {
        const exchangeParams = new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: cfg.appId,
          client_secret: cfg.appSecret,
          fb_exchange_token: accessToken,
        });
        const llRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${exchangeParams.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        const llJson = (await llRes.json().catch(() => null)) as any;
        if (llRes.ok && typeof llJson?.access_token === 'string' && llJson.access_token) {
          accessToken = llJson.access_token;
          if (typeof llJson.expires_in === 'number' && llJson.expires_in > expiresInSec) {
            expiresInSec = llJson.expires_in;
          }
        }
      } catch {
        // Keep short-lived token if long-lived exchange fails
      }

      const [meResult, permsResult, pages] = await Promise.all([
        callMetaGraph<{ id: string; name: string; picture?: { data?: { url?: string } } }>(
          '/me?fields=id,name,picture.width(120).height(120)',
          accessToken
        ),
        callMetaGraph<{ data?: Array<{ permission: string; status: string }> }>(
          '/me/permissions',
          accessToken
        ),
        fetchMetaManagedPages(accessToken),
      ]);

      if (!meResult.ok || !meResult.data?.id) {
        const msg = meResult.errorMessage || 'Failed to load Facebook profile.';
        res
          .status(400)
          .send(
            renderOAuthCallbackHtml(
              { type: 'FACEBOOK_OAUTH_ERROR', error: msg },
              'Facebook Auth Error',
              'Profile Fetch Failed',
              msg,
              stateRecord.openerOrigin
            )
          );
        return;
      }

      const grantedScopes = Array.isArray(permsResult.data?.data)
        ? permsResult.data.data
            .filter((item) => item.status === 'granted' && typeof item.permission === 'string')
            .map((item) => item.permission)
        : [];

      const profile = {
        id: String(meResult.data.id),
        name: String(meResult.data.name || 'Facebook Member'),
        ...(meResult.data.picture?.data?.url ? { pictureUrl: String(meResult.data.picture.data.url) } : {}),
      };

      const pageTokens = new Map<string, string>();
      const pagesSummary = pages.map((p) => {
        if (p.accessToken) {
          pageTokens.set(p.id, p.accessToken);
        }
        return {
          id: p.id,
          name: p.name,
          ...(p.pictureUrl ? { pictureUrl: p.pictureUrl } : {}),
          igAccount: p.igAccount || null,
        };
      });

      const sessionToken = crypto.randomBytes(32).toString('hex');
      metaSessions.set(sessionToken, {
        sessionToken,
        accessToken,
        pageTokens,
        pages,
        profile,
        grantedScopes,
        createdAtMs: Date.now(),
        expiresAtMs: Date.now() + Math.min(expiresInSec * 1000, META_SESSION_TTL_MS),
      });

      res.send(
        renderOAuthCallbackHtml(
          {
            type: 'FACEBOOK_OAUTH_SUCCESS',
            sessionToken,
            profile,
            grantedScopes,
            pages: pagesSummary,
          },
          'Facebook Connected',
          'Facebook Connected to VibeLife',
          'Authorization complete. Returning to VibeLife...',
          stateRecord.openerOrigin
        )
      );
    } catch {
      res
        .status(500)
        .send(
          renderOAuthCallbackHtml(
            { type: 'FACEBOOK_OAUTH_ERROR', error: 'Unexpected error during Facebook OAuth exchange.' },
            'Facebook Auth Error',
            'Connection Failed',
            'Please close this window and try again.',
            stateRecord.openerOrigin
          )
        );
    }
  };

  app.get(['/auth/facebook/callback', '/auth/facebook/callback/'], handleFacebookOAuthCallback);

  app.post('/api/facebook/logout', (req: Request, res: Response) => {
    const authHeader = req.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+([a-f0-9]{32,128})$/i);
    if (match) {
      metaSessions.delete(match[1]);
    }
    res.json({ ok: true });
  });

  app.get('/api/facebook/friends', async (req: Request, res: Response) => {
    const session = getMetaSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Facebook account first.' });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const fbRes = await callMetaGraph<{
      data?: Array<{ id: string; name: string; picture?: { data?: { url?: string } } }>;
      summary?: { total_count?: number };
    }>('/me/friends?fields=id,name,picture.width(120).height(120)&limit=100', session.accessToken);

    if (!fbRes.ok || !fbRes.data) {
      res.status(fbRes.status === 401 ? 401 : 400).json({
        error:
          fbRes.errorMessage ||
          'Unable to fetch Facebook friends. Confirm user_friends permission is granted.',
      });
      return;
    }

    const rawFriends = Array.isArray(fbRes.data.data) ? fbRes.data.data : [];
    const normalized = rawFriends.map((f) => ({
      id: String(f.id),
      name: String(f.name || 'Facebook Friend'),
      pictureUrl: f.picture?.data?.url ? String(f.picture.data.url) : undefined,
    }));

    const filtered = q
      ? normalized.filter((f) => f.name.toLowerCase().includes(q))
      : normalized;

    res.json({
      friends: filtered,
      returnedCount: normalized.length,
      totalCount:
        typeof fbRes.data.summary?.total_count === 'number'
          ? fbRes.data.summary.total_count
          : normalized.length,
      query: q,
    });
  });

  app.get('/api/facebook/ad-accounts', async (req: Request, res: Response) => {
    const session = getMetaSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Facebook account first.' });
      return;
    }

    const [accountsRes, managedPages] = await Promise.all([
      callMetaGraph<{
        data?: Array<{
          id: string;
          account_id?: string;
          name?: string;
          currency?: string;
          account_status?: number;
        }>;
      }>('/me/adaccounts?fields=id,account_id,name,currency,account_status&limit=25', session.accessToken),
      fetchMetaManagedPages(session.accessToken),
    ]);

    if (!accountsRes.ok) {
      res.status(accountsRes.status === 401 ? 401 : 400).json({
        error:
          accountsRes.errorMessage ||
          'Unable to read Meta Ad Accounts. Make sure ads_management permission was granted.',
      });
      return;
    }

    const adAccounts = (accountsRes.data?.data || []).map((acc) => ({
      id: String(acc.id),
      accountId: String(acc.account_id || acc.id.replace(/^act_/, '')),
      name: String(acc.name || acc.id),
      currency: String(acc.currency || 'USD'),
      accountStatus: Number(acc.account_status || 1),
    }));

    session.pages = managedPages;
    const pages = managedPages.map((p) => {
      if (p.accessToken) {
        session.pageTokens.set(p.id, p.accessToken);
      }
      return {
        id: p.id,
        name: p.name,
        ...(p.pictureUrl ? { pictureUrl: p.pictureUrl } : {}),
        igAccount: p.igAccount || null,
      };
    });

    res.json({ adAccounts, pages });
  });

  app.post('/api/facebook/page/post-photo', async (req: Request, res: Response) => {
    const session = getMetaSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Facebook account first.' });
      return;
    }

    const pageId = typeof req.body?.pageId === 'string' ? req.body.pageId.trim() : '';
    if (!/^[0-9]{1,32}$/.test(pageId)) {
      res.status(400).json({ error: 'Select a valid Facebook Page you manage.' });
      return;
    }

    const caption =
      typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 2000) : '';
    const imageDataUrl =
      typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';

    const parsedImage = parseImageDataUrl(imageDataUrl);
    if (!parsedImage) {
      res.status(400).json({ error: 'Commercial photo must be a valid PNG, JPEG, or WebP image under 5.5 MB.' });
      return;
    }

    let pageToken = session.pageTokens.get(pageId) || '';
    if (!pageToken) {
      const pagesLookup = await fetchMetaManagedPages(session.accessToken);
      const found = pagesLookup.find((p) => p.id === pageId);
      if (found?.accessToken) {
        pageToken = found.accessToken;
        session.pageTokens.set(pageId, pageToken);
      }
    }

    if (!pageToken) {
      res.status(403).json({
        error:
          'Page posting token not available. Reconnect Facebook and grant pages_manage_posts and pages_show_list for your Page.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const form = new FormData();
      form.append(
        'source',
        new Blob([new Uint8Array(parsedImage.buffer)], { type: parsedImage.mimeType }),
        `vibelife-commercial.${parsedImage.ext}`
      );
      if (caption) {
        form.append('caption', caption);
      }
      form.append('published', 'true');

      const fbUploadRes = await fetch(`${META_GRAPH_BASE}/${pageId}/photos`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${pageToken}`,
          Accept: 'application/json',
        },
        body: form,
      });
      const fbJson = (await fbUploadRes.json().catch(() => null)) as any;
      if (!fbUploadRes.ok || fbJson?.error) {
        const msg =
          fbJson?.error?.error_user_msg ||
          fbJson?.error?.message ||
          `Meta Graph API returned HTTP ${fbUploadRes.status}`;
        res.status(400).json({ error: msg });
        return;
      }

      res.status(201).json({
        photoId: String(fbJson?.id || ''),
        postId: String(fbJson?.post_id || fbJson?.id || ''),
        pageUrl: `https://www.facebook.com/${encodeURIComponent(pageId)}`,
      });
    } catch {
      res.status(502).json({ error: 'Unable to upload commercial photo to Facebook Page.' });
    } finally {
      clearTimeout(timer);
    }
  });

  // Public temporary media route so Instagram Graph API can pull uploaded VibeLife post images
  app.get('/api/public-media/:fileName', (req: Request, res: Response) => {
    const fileName = String(req.params.fileName || '').trim();
    if (!/^[a-zA-Z0-9_-]{8,80}\.(png|jpe?g|webp)$/i.test(fileName)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }
    const baseDir = path.resolve(PUBLIC_MEDIA_DIR);
    const resolved = path.resolve(baseDir, fileName);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Media not found or expired.' });
      return;
    }
    const lower = fileName.toLowerCase();
    const contentType = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(resolved);
  });

  // Member-bound persistent Facebook Page + Instagram cross-posting routes
  app.get('/api/social-links/status', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    const metaSession = getMetaSessionFromRequest(req);
    if (!member) {
      res.json(buildPublicSocialLinkState(null, metaSession));
      return;
    }
    const store = loadSocialLinksStore();
    const record = store[member.uid] || null;
    res.json(buildPublicSocialLinkState(record, metaSession));
  });

  app.post('/api/social-links/bind', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Blocked cross-site request.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to VibeLife before linking your Facebook Page.' });
      return;
    }

    const tokenInput =
      typeof req.body?.metaSessionToken === 'string' ? req.body.metaSessionToken.trim() : '';
    const session = /^[a-f0-9]{32,128}$/i.test(tokenInput)
      ? metaSessions.get(tokenInput) || null
      : getMetaSessionFromRequest(req);

    if (!session || Date.now() > session.expiresAtMs) {
      res.status(400).json({ error: 'Facebook authorization session expired. Please connect again.' });
      return;
    }

    let pages = session.pages;
    if (pages.length === 0) {
      pages = await fetchMetaManagedPages(session.accessToken);
      session.pages = pages;
      for (const p of pages) {
        if (p.accessToken) session.pageTokens.set(p.id, p.accessToken);
      }
    }

    const store = loadSocialLinksStore();
    const existing = store[member.uid] || createEmptyUserSocialLink(member.uid);

    const requestedPageId =
      typeof req.body?.selectedPageId === 'string' ? req.body.selectedPageId.trim() : '';
    const nextSelectedPageId =
      requestedPageId && pages.some((p) => p.id === requestedPageId)
        ? requestedPageId
        : existing.selectedPageId && pages.some((p) => p.id === existing.selectedPageId)
          ? existing.selectedPageId
          : pages[0]?.id || '';

    const selectedPage = pages.find((p) => p.id === nextSelectedPageId) || null;
    const nextShareUrl =
      typeof req.body?.vibeLifeShareUrl === 'string'
        ? validateSafeHttpUrl(req.body.vibeLifeShareUrl, existing.vibeLifeShareUrl)
        : existing.vibeLifeShareUrl;

    const updatedRecord: StoredUserSocialLink = {
      ...existing,
      uid: member.uid,
      encryptedUserToken: encryptMetaToken(session.accessToken),
      fbProfile: session.profile,
      grantedScopes: session.grantedScopes,
      pages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        ...(p.pictureUrl ? { pictureUrl: p.pictureUrl } : {}),
        encryptedPageToken: encryptMetaToken(p.accessToken),
        igAccount: p.igAccount || null,
      })),
      selectedPageId: nextSelectedPageId,
      autoCrosspostFacebook:
        typeof req.body?.autoCrosspostFacebook === 'boolean'
          ? req.body.autoCrosspostFacebook
          : pages.length > 0,
      autoCrosspostInstagram:
        typeof req.body?.autoCrosspostInstagram === 'boolean'
          ? req.body.autoCrosspostInstagram
          : Boolean(selectedPage?.igAccount),
      autoPromptProfileShare:
        typeof req.body?.autoPromptProfileShare === 'boolean'
          ? req.body.autoPromptProfileShare
          : existing.autoPromptProfileShare,
      includeVibeLifeLink:
        typeof req.body?.includeVibeLifeLink === 'boolean'
          ? req.body.includeVibeLifeLink
          : existing.includeVibeLifeLink,
      instagramTextFallbackCard:
        typeof req.body?.instagramTextFallbackCard === 'boolean'
          ? req.body.instagramTextFallbackCard
          : existing.instagramTextFallbackCard,
      vibeLifeShareUrl: nextShareUrl,
      updatedAtMs: Date.now(),
    };

    store[member.uid] = updatedRecord;
    saveSocialLinksStore(store);

    res.json({
      ok: true,
      state: buildPublicSocialLinkState(updatedRecord, session),
    });
  });

  app.put('/api/social-links/preferences', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Blocked cross-site request.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to VibeLife to update cross-post settings.' });
      return;
    }

    const store = loadSocialLinksStore();
    const existing = store[member.uid] || createEmptyUserSocialLink(member.uid);
    const metaSession = getMetaSessionFromRequest(req);

    let nextSelectedPageId = existing.selectedPageId;
    if (typeof req.body?.selectedPageId === 'string') {
      const candidateId = req.body.selectedPageId.trim();
      const validPage =
        existing.pages.some((p) => p.id === candidateId) ||
        Boolean(metaSession?.pages.some((p) => p.id === candidateId));
      if (validPage) {
        nextSelectedPageId = candidateId;
      }
    }

    const nextShareUrl =
      typeof req.body?.vibeLifeShareUrl === 'string'
        ? validateSafeHttpUrl(req.body.vibeLifeShareUrl, existing.vibeLifeShareUrl)
        : existing.vibeLifeShareUrl;

    const nextFbProfileUrl =
      typeof req.body?.fbProfileUrl === 'string'
        ? validateSafeHttpUrl(
            req.body.fbProfileUrl,
            existing.fbProfileUrl || DEFAULT_PERSONAL_FACEBOOK_PROFILE_URL
          )
        : existing.fbProfileUrl || DEFAULT_PERSONAL_FACEBOOK_PROFILE_URL;

    const updatedRecord: StoredUserSocialLink = {
      ...existing,
      fbProfileUrl: nextFbProfileUrl,
      selectedPageId: nextSelectedPageId,
      autoCrosspostFacebook:
        typeof req.body?.autoCrosspostFacebook === 'boolean'
          ? req.body.autoCrosspostFacebook
          : existing.autoCrosspostFacebook,
      autoCrosspostInstagram:
        typeof req.body?.autoCrosspostInstagram === 'boolean'
          ? req.body.autoCrosspostInstagram
          : existing.autoCrosspostInstagram,
      autoPromptProfileShare:
        typeof req.body?.autoPromptProfileShare === 'boolean'
          ? req.body.autoPromptProfileShare
          : existing.autoPromptProfileShare,
      includeVibeLifeLink:
        typeof req.body?.includeVibeLifeLink === 'boolean'
          ? req.body.includeVibeLifeLink
          : existing.includeVibeLifeLink,
      instagramTextFallbackCard:
        typeof req.body?.instagramTextFallbackCard === 'boolean'
          ? req.body.instagramTextFallbackCard
          : existing.instagramTextFallbackCard,
      vibeLifeShareUrl: nextShareUrl,
      enabledPlatforms: Array.isArray(req.body?.enabledPlatforms)
        ? req.body.enabledPlatforms.filter(
            (item: unknown): item is string =>
              typeof item === 'string' &&
              ['facebook', 'instagram', 'whatsapp', 'x', 'linkedin', 'telegram', 'threads'].includes(
                item
              )
          )
        : existing.enabledPlatforms,
      updatedAtMs: Date.now(),
    };

    store[member.uid] = updatedRecord;
    saveSocialLinksStore(store);

    res.json({
      ok: true,
      state: buildPublicSocialLinkState(updatedRecord, metaSession),
    });
  });

  app.delete('/api/social-links', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Blocked cross-site request.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }

    const store = loadSocialLinksStore();
    const existing = store[member.uid] || createEmptyUserSocialLink(member.uid);
    const metaSession = getMetaSessionFromRequest(req);
    if (metaSession) {
      metaSessions.delete(metaSession.sessionToken);
    }

    const clearedRecord: StoredUserSocialLink = {
      ...existing,
      encryptedUserToken: '',
      fbProfile: null,
      grantedScopes: [],
      pages: [],
      selectedPageId: '',
      updatedAtMs: Date.now(),
    };

    store[member.uid] = clearedRecord;
    saveSocialLinksStore(store);

    res.json({
      ok: true,
      state: buildPublicSocialLinkState(clearedRecord, null),
    });
  });

  app.post('/api/social-links/schedule-intent', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Blocked cross-site request.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const postId = typeof req.body?.postId === 'string' ? req.body.postId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(postId)) {
      res.status(400).json({ error: 'Valid scheduled postId is required.' });
      return;
    }

    const store = loadSocialLinksStore();
    const existing = store[member.uid] || createEmptyUserSocialLink(member.uid);
    const intents = { ...(existing.scheduledIntents || {}) };
    intents[postId] = {
      targetFacebook: Boolean(req.body?.targetFacebook),
      targetInstagram: Boolean(req.body?.targetInstagram),
      targetProfileShare: Boolean(req.body?.targetProfileShare),
      includeVibeLifeLink:
        typeof req.body?.includeVibeLifeLink === 'boolean'
          ? req.body.includeVibeLifeLink
          : existing.includeVibeLifeLink,
      ...(typeof req.body?.customShareUrl === 'string' && req.body.customShareUrl.trim()
        ? { customShareUrl: validateSafeHttpUrl(req.body.customShareUrl, existing.vibeLifeShareUrl) }
        : {}),
      createdAtMs: Date.now(),
    };

    // Keep at most 40 recent scheduled intents
    const trimmedEntries = Object.entries(intents)
      .sort((a, b) => b[1].createdAtMs - a[1].createdAtMs)
      .slice(0, 40);

    store[member.uid] = {
      ...existing,
      scheduledIntents: Object.fromEntries(trimmedEntries),
      updatedAtMs: Date.now(),
    };
    saveSocialLinksStore(store);
    res.json({ ok: true });
  });

  app.post('/api/social-links/crosspost', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Blocked cross-site request.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to VibeLife to cross-post to Facebook or Instagram.' });
      return;
    }

    const store = loadSocialLinksStore();
    const record = store[member.uid] || createEmptyUserSocialLink(member.uid);
    const metaSession = getMetaSessionFromRequest(req);

    const scheduledPostId =
      typeof req.body?.scheduledPostId === 'string' ? req.body.scheduledPostId.trim() : '';
    const savedIntent =
      scheduledPostId && record.scheduledIntents?.[scheduledPostId]
        ? record.scheduledIntents[scheduledPostId]
        : null;
    if (scheduledPostId && record.scheduledIntents?.[scheduledPostId]) {
      delete record.scheduledIntents[scheduledPostId];
    }

    const rawText = typeof req.body?.postText === 'string' ? req.body.postText.trim().slice(0, 2000) : '';
    const rawImageData = typeof req.body?.imageData === 'string' ? req.body.imageData.trim() : '';
    const parsedImage = rawImageData ? parseImageDataUrl(rawImageData) : null;

    if (!rawText && !parsedImage) {
      res.status(400).json({ error: 'Post text or image is required to cross-post.' });
      return;
    }

    const includeLink =
      typeof req.body?.includeVibeLifeLink === 'boolean'
        ? req.body.includeVibeLifeLink
        : savedIntent
          ? savedIntent.includeVibeLifeLink
          : record.includeVibeLifeLink;

    const targetFacebook =
      typeof req.body?.targetFacebook === 'boolean'
        ? req.body.targetFacebook
        : savedIntent
          ? savedIntent.targetFacebook
          : record.autoCrosspostFacebook;

    const targetInstagram =
      typeof req.body?.targetInstagram === 'boolean'
        ? req.body.targetInstagram
        : savedIntent
          ? savedIntent.targetInstagram
          : record.autoCrosspostInstagram;

    const customShareUrl =
      typeof req.body?.customShareUrl === 'string' && req.body.customShareUrl.trim()
        ? req.body.customShareUrl
        : savedIntent?.customShareUrl || '';

    const vibeLifeShareUrl = validateSafeHttpUrl(
      customShareUrl || record.vibeLifeShareUrl,
      PRIMARY_CLOUDFLARE_APP_URL
    );

    let sharedCaption = rawText;
    if (includeLink) {
      if (!sharedCaption) {
        sharedCaption = `Check this out on VibeLife — join our community: ${vibeLifeShareUrl}`;
      } else if (!sharedCaption.includes(vibeLifeShareUrl)) {
        sharedCaption = `${sharedCaption}\n\nJoin VibeLife: ${vibeLifeShareUrl}`;
      }
    }

    const profileShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
      vibeLifeShareUrl
    )}&quote=${encodeURIComponent(sharedCaption)}`;

    // Resolve active Page & decrypted Page token
    const requestedPageId =
      typeof req.body?.pageId === 'string' ? req.body.pageId.trim() : '';
    const targetPageId = requestedPageId || record.selectedPageId || metaSession?.pages[0]?.id || '';

    let resolvedPage: {
      id: string;
      name: string;
      pageToken: string;
      igAccount: MetaIgAccountRecord | null;
    } | null = null;

    const storedPage = record.pages.find((p) => p.id === targetPageId) || record.pages[0] || null;
    const sessionPage =
      metaSession?.pages.find((p) => p.id === targetPageId) || metaSession?.pages[0] || null;

    if (storedPage) {
      let pageToken = decryptMetaToken(storedPage.encryptedPageToken);
      if (!pageToken && sessionPage?.accessToken) {
        pageToken = sessionPage.accessToken;
      }
      resolvedPage = {
        id: storedPage.id,
        name: storedPage.name,
        pageToken,
        igAccount: storedPage.igAccount || sessionPage?.igAccount || null,
      };
    } else if (sessionPage) {
      resolvedPage = {
        id: sessionPage.id,
        name: sessionPage.name,
        pageToken: sessionPage.accessToken,
        igAccount: sessionPage.igAccount || null,
      };
    }

    // Fallback: refresh page token from stored encrypted user token if needed
    if (resolvedPage && !resolvedPage.pageToken && record.encryptedUserToken) {
      const userToken = decryptMetaToken(record.encryptedUserToken);
      if (userToken) {
        const refreshedPages = await fetchMetaManagedPages(userToken);
        const match = refreshedPages.find((p) => p.id === resolvedPage!.id);
        if (match?.accessToken) {
          resolvedPage.pageToken = match.accessToken;
          resolvedPage.igAccount = match.igAccount || resolvedPage.igAccount;
        }
      }
    }

    const facebookResult: {
      status: 'published' | 'skipped' | 'failed';
      postId?: string;
      postUrl?: string;
      error?: string;
      detail?: string;
    } = { status: 'skipped' };

    const instagramResult: {
      status: 'published' | 'skipped' | 'failed';
      mediaId?: string;
      error?: string;
      detail?: string;
    } = { status: 'skipped' };

    // 1. Cross-post to linked Facebook Page
    if (!targetFacebook) {
      facebookResult.detail = 'Facebook Page cross-post turned off for this post.';
    } else if (!resolvedPage || !resolvedPage.pageToken) {
      facebookResult.status = 'failed';
      facebookResult.error =
        'No Facebook Page connected yet. Open Link Facebook & Instagram to connect your Page.';
    } else if (parsedImage) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const form = new FormData();
        form.append(
          'source',
          new Blob([new Uint8Array(parsedImage.buffer)], { type: parsedImage.mimeType }),
          `vibelife-post.${parsedImage.ext}`
        );
        form.append('caption', sharedCaption);
        form.append('published', 'true');

        const fbUploadRes = await fetch(`${META_GRAPH_BASE}/${resolvedPage.id}/photos`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${resolvedPage.pageToken}`,
            Accept: 'application/json',
          },
          body: form,
        });
        const fbJson = (await fbUploadRes.json().catch(() => null)) as any;
        if (!fbUploadRes.ok || fbJson?.error) {
          facebookResult.status = 'failed';
          facebookResult.error =
            fbJson?.error?.error_user_msg ||
            fbJson?.error?.message ||
            `Meta returned HTTP ${fbUploadRes.status}`;
        } else {
          const postId = String(fbJson?.post_id || fbJson?.id || '');
          facebookResult.status = 'published';
          facebookResult.postId = postId;
          facebookResult.postUrl = postId
            ? `https://www.facebook.com/${encodeURIComponent(postId)}`
            : `https://www.facebook.com/${encodeURIComponent(resolvedPage.id)}`;
        }
      } catch {
        facebookResult.status = 'failed';
        facebookResult.error = 'Network error while posting image to Facebook Page.';
      } finally {
        clearTimeout(timer);
      }
    } else {
      const bodyParams = new URLSearchParams({
        message: sharedCaption,
      });
      if (includeLink) {
        bodyParams.set('link', vibeLifeShareUrl);
      }
      const fbPostRes = await callMetaGraph<{ id?: string }>(
        `/${resolvedPage.id}/feed`,
        resolvedPage.pageToken,
        { method: 'POST', body: bodyParams }
      );
      if (!fbPostRes.ok) {
        facebookResult.status = 'failed';
        facebookResult.error = fbPostRes.errorMessage || 'Facebook Page post failed.';
      } else {
        const postId = String(fbPostRes.data?.id || '');
        facebookResult.status = 'published';
        facebookResult.postId = postId;
        facebookResult.postUrl = postId
          ? `https://www.facebook.com/${encodeURIComponent(postId)}`
          : `https://www.facebook.com/${encodeURIComponent(resolvedPage.id)}`;
      }
    }

    // 2. Cross-post to linked Instagram Business / Creator account (if available & enabled)
    if (!targetInstagram) {
      instagramResult.detail = 'Instagram cross-post turned off for this post.';
    } else if (!resolvedPage?.igAccount || !resolvedPage.pageToken) {
      instagramResult.status = 'skipped';
      instagramResult.detail =
        'No Instagram Business/Creator account linked to the selected Facebook Page.';
    } else {
      const reqPublicOrigin = getPublicOriginFromRequest(req);
      const mediaOrigin =
        reqPublicOrigin &&
        !reqPublicOrigin.includes('localhost') &&
        !reqPublicOrigin.includes('127.0.0.1')
          ? reqPublicOrigin
          : SHARED_APP_ORIGIN &&
              !SHARED_APP_ORIGIN.includes('localhost') &&
              !SHARED_APP_ORIGIN.includes('127.0.0.1')
            ? SHARED_APP_ORIGIN
            : '';

      let igImageUrl = '';
      if (mediaOrigin) {
        if (parsedImage) {
          const savedFileName = savePublicMediaImage(parsedImage);
          if (savedFileName) {
            igImageUrl = `${mediaOrigin}/api/public-media/${encodeURIComponent(savedFileName)}`;
          }
        } else if (record.instagramTextFallbackCard) {
          igImageUrl = `${mediaOrigin}/og-cover.jpg`;
        }
      }

      if (!igImageUrl) {
        instagramResult.status = 'skipped';
        instagramResult.detail = mediaOrigin
          ? 'Instagram requires an image (or enable the VibeLife brand cover card for text-only posts).'
          : 'Configure a public HTTPS APP_BASE_URL so Instagram can fetch cross-posted media.';
      } else {
        const igUserId = resolvedPage.igAccount.id;
        const containerParams = new URLSearchParams({
          image_url: igImageUrl,
          caption: sharedCaption.slice(0, 2200),
        });
        const containerRes = await callMetaGraph<{ id?: string }>(
          `/${igUserId}/media`,
          resolvedPage.pageToken,
          { method: 'POST', body: containerParams }
        );

        if (!containerRes.ok || !containerRes.data?.id) {
          instagramResult.status = 'failed';
          instagramResult.error =
            containerRes.errorMessage || 'Failed to prepare Instagram media container.';
        } else {
          const creationId = String(containerRes.data.id);
          const publishParams = new URLSearchParams({ creation_id: creationId });
          let publishRes = await callMetaGraph<{ id?: string }>(
            `/${igUserId}/media_publish`,
            resolvedPage.pageToken,
            { method: 'POST', body: publishParams }
          );

          if (!publishRes.ok) {
            await new Promise((r) => setTimeout(r, 1500));
            publishRes = await callMetaGraph<{ id?: string }>(
              `/${igUserId}/media_publish`,
              resolvedPage.pageToken,
              { method: 'POST', body: publishParams }
            );
          }

          if (!publishRes.ok || !publishRes.data?.id) {
            instagramResult.status = 'failed';
            instagramResult.error =
              publishRes.errorMessage || 'Failed to publish post on Instagram.';
          } else {
            instagramResult.status = 'published';
            instagramResult.mediaId = String(publishRes.data.id);
          }
        }
      }
    }

    const logEntry: StoredCrosspostLog = {
      id: `cp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      createdAtMs: Date.now(),
      postExcerpt: (rawText || 'Photo / Flyer post').slice(0, 140),
      hasImage: Boolean(parsedImage),
      ...(resolvedPage ? { facebookPageName: resolvedPage.name } : {}),
      facebookStatus: facebookResult.status,
      ...(facebookResult.postUrl ? { facebookPostUrl: facebookResult.postUrl } : {}),
      ...(facebookResult.error ? { facebookError: facebookResult.error.slice(0, 200) } : {}),
      ...(resolvedPage?.igAccount ? { instagramUsername: resolvedPage.igAccount.username } : {}),
      instagramStatus: instagramResult.status,
      ...(instagramResult.error ? { instagramError: instagramResult.error.slice(0, 200) } : {}),
    };

    record.recentLogs = [logEntry, ...(record.recentLogs || [])].slice(0, 20);
    record.updatedAtMs = Date.now();
    store[member.uid] = record;
    saveSocialLinksStore(store);

    res.json({
      ok:
        facebookResult.status === 'published' ||
        instagramResult.status === 'published' ||
        (!targetFacebook && !targetInstagram),
      sharedCaption,
      vibeLifeShareUrl,
      profileShareUrl,
      facebook: facebookResult,
      instagram: instagramResult,
      state: buildPublicSocialLinkState(record, metaSession),
    });
  });

  app.get('/api/facebook/ads', async (req: Request, res: Response) => {
    const session = getMetaSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Facebook account first.' });
      return;
    }

    const rawAccount = typeof req.query.adAccountId === 'string' ? req.query.adAccountId.trim() : '';
    const match = rawAccount.match(/^(?:act_)?([0-9]{1,32})$/);
    if (!match) {
      res.status(400).json({ error: 'Valid numeric adAccountId is required.' });
      return;
    }
    const normalizedActId = `act_${match[1]}`;

    const campaignsRes = await callMetaGraph<{
      data?: Array<{
        id: string;
        name: string;
        status: string;
        objective?: string;
        daily_budget?: string;
        created_time?: string;
      }>;
    }>(
      `/${normalizedActId}/campaigns?fields=id,name,status,objective,daily_budget,created_time&limit=20`,
      session.accessToken
    );

    if (!campaignsRes.ok) {
      res.status(campaignsRes.status === 401 ? 401 : 400).json({
        error: campaignsRes.errorMessage || 'Failed to fetch Meta ad campaigns.',
      });
      return;
    }

    res.json({
      adAccountId: normalizedActId,
      campaigns: campaignsRes.data?.data || [],
    });
  });

  app.post('/api/facebook/ads/create', async (req: Request, res: Response) => {
    const session = getMetaSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Connect your Facebook account first.' });
      return;
    }

    const rawAccount = typeof req.body?.adAccountId === 'string' ? req.body.adAccountId.trim() : '';
    const actMatch = rawAccount.match(/^(?:act_)?([0-9]{1,32})$/);
    if (!actMatch) {
      res.status(400).json({ error: 'Please select a valid Meta Ad Account.' });
      return;
    }
    const actId = `act_${actMatch[1]}`;
    const rawNumericActId = actMatch[1];

    const pageIdRaw = typeof req.body?.pageId === 'string' ? req.body.pageId.trim() : '';
    if (pageIdRaw && !/^[0-9]{1,32}$/.test(pageIdRaw)) {
      res.status(400).json({ error: 'Invalid Facebook Page ID format.' });
      return;
    }

    const campaignName =
      typeof req.body?.campaignName === 'string' ? req.body.campaignName.trim().slice(0, 120) : '';
    const headline =
      typeof req.body?.headline === 'string' ? req.body.headline.trim().slice(0, 120) : '';
    const primaryText =
      typeof req.body?.primaryText === 'string' ? req.body.primaryText.trim().slice(0, 500) : '';
    const countryCode =
      typeof req.body?.countryCode === 'string'
        ? req.body.countryCode.trim().toUpperCase()
        : 'ZA';
    const rawDestUrl =
      typeof req.body?.destinationUrl === 'string' ? req.body.destinationUrl.trim() : '';
    const dailyBudgetMinor = Number(req.body?.dailyBudgetMinor);
    const minAge = Math.max(18, Math.min(65, Math.floor(Number(req.body?.minAge) || 18)));
    const maxAge = Math.max(minAge, Math.min(65, Math.floor(Number(req.body?.maxAge) || 45)));
    const status = req.body?.status === 'ACTIVE' ? 'ACTIVE' : 'PAUSED';
    const allowedCtas = new Set(['LEARN_MORE', 'SIGN_UP', 'WATCH_MORE']);
    const ctaType = allowedCtas.has(String(req.body?.callToAction || ''))
      ? String(req.body.callToAction)
      : 'LEARN_MORE';

    if (!campaignName || !headline || !primaryText) {
      res.status(400).json({ error: 'Campaign name, headline, and primary ad text are required.' });
      return;
    }
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      res.status(400).json({ error: 'Target country must be a 2-letter ISO code (e.g. ZA, US, NG).' });
      return;
    }
    if (!Number.isFinite(dailyBudgetMinor) || dailyBudgetMinor < 100 || dailyBudgetMinor > 100000000) {
      res.status(400).json({ error: 'Daily budget must be at least 1.00 in account currency.' });
      return;
    }

    let validDestUrl = '';
    try {
      const parsedDest = new URL(rawDestUrl);
      if (parsedDest.protocol !== 'https:' && parsedDest.protocol !== 'http:') {
        throw new Error('Invalid scheme');
      }
      validDestUrl = parsedDest.toString().slice(0, 500);
    } catch {
      res.status(400).json({ error: 'Destination invite URL must be a valid http(s) URL.' });
      return;
    }

    // 1. Create Campaign
    const campaignBody = new URLSearchParams({
      name: campaignName,
      objective: 'OUTCOME_TRAFFIC',
      status,
      special_ad_categories: '[]',
    });
    const campRes = await callMetaGraph<{ id: string }>(
      `/${actId}/campaigns`,
      session.accessToken,
      { method: 'POST', body: campaignBody }
    );
    if (!campRes.ok || !campRes.data?.id) {
      res.status(400).json({
        error: campRes.errorMessage || 'Meta rejected campaign creation.',
      });
      return;
    }
    const campaignId = campRes.data.id;

    // 2. Create Ad Set
    const adSetBody = new URLSearchParams({
      name: `${campaignName} · Friends Audience`.slice(0, 120),
      campaign_id: campaignId,
      daily_budget: String(Math.round(dailyBudgetMinor)),
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LINK_CLICKS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      targeting: JSON.stringify({
        geo_locations: { countries: [countryCode] },
        age_min: minAge,
        age_max: maxAge,
      }),
      status,
    });
    const adSetRes = await callMetaGraph<{ id: string }>(
      `/${actId}/adsets`,
      session.accessToken,
      { method: 'POST', body: adSetBody }
    );
    if (!adSetRes.ok || !adSetRes.data?.id) {
      res.status(400).json({
        campaignId,
        error: `Campaign (${campaignId}) was created, but Ad Set failed: ${adSetRes.errorMessage || 'Meta API error'}`,
      });
      return;
    }
    const adSetId = adSetRes.data.id;

    let creativeId: string | null = null;
    let adId: string | null = null;
    let partialNote: string | null = null;

    // 3. Create Ad Creative + Ad if Page ID was provided
    if (pageIdRaw) {
      const creativeBody = new URLSearchParams({
        name: `${campaignName} · Creative`.slice(0, 120),
        object_story_spec: JSON.stringify({
          page_id: pageIdRaw,
          link_data: {
            link: validDestUrl,
            message: primaryText,
            name: headline,
            call_to_action: {
              type: ctaType,
              value: { link: validDestUrl },
            },
          },
        }),
      });
      const creativeRes = await callMetaGraph<{ id: string }>(
        `/${actId}/adcreatives`,
        session.accessToken,
        { method: 'POST', body: creativeBody }
      );
      if (creativeRes.ok && creativeRes.data?.id) {
        creativeId = creativeRes.data.id;
        const adBody = new URLSearchParams({
          name: `${campaignName} · Invite Ad`.slice(0, 120),
          adset_id: adSetId,
          creative: JSON.stringify({ creative_id: creativeId }),
          status,
        });
        const adRes = await callMetaGraph<{ id: string }>(
          `/${actId}/ads`,
          session.accessToken,
          { method: 'POST', body: adBody }
        );
        if (adRes.ok && adRes.data?.id) {
          adId = adRes.data.id;
        } else {
          partialNote = `Campaign & Ad Set created, Creative saved, Ad creation failed: ${adRes.errorMessage || 'Unknown error'}`;
        }
      } else {
        partialNote = `Campaign & Ad Set created, Creative failed: ${creativeRes.errorMessage || 'Unknown error'}`;
      }
    } else {
      partialNote =
        'Campaign & Ad Set created on Meta. Select a Facebook Page to auto-publish the Link Ad Creative, or finish creative in Meta Ads Manager.';
    }

    res.status(201).json({
      adAccountId: actId,
      campaignId,
      adSetId,
      creativeId,
      adId,
      status,
      partialNote,
      adsManagerUrl: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(rawNumericActId)}`,
    });
  });

  app.get('/api/download/logo/:variant', async (req: Request, res: Response) => {
    const variant = String(req.params.variant || '').toLowerCase();
    const logoFiles: Record<string, { relPath: string; downloadName: string }> = {
      'brand-jpg': {
        relPath: 'src/assets/images/vibelife_brand_logo_1796141695427.jpg',
        downloadName: 'Vibe-Life-Official-Logo.jpg',
      },
      png: {
        relPath: 'public/pwa-512x512.png',
        downloadName: 'Vibelife-Logo-512x512.png',
      },
      svg: {
        relPath: 'public/icon.svg',
        downloadName: 'Vibelife-Vector-Logo.svg',
      },
      backdrop: {
        relPath: 'src/assets/images/vibelife_commercial_promo_1796141696476.jpg',
        downloadName: 'Vibelife-Commercial-Backdrop.jpg',
      },
    };

    if (variant === 'pack') {
      try {
        const zip = new JSZip();
        const addAsset = (relPath: string, zipName: string) => {
          const full = path.resolve(__dirname, relPath);
          if (fs.existsSync(full)) {
            zip.file(zipName, fs.readFileSync(full));
          }
        };
        addAsset('src/assets/images/vibelife_brand_logo_1796141695427.jpg', 'Vibe-Life-Official-Logo.jpg');
        addAsset('public/icon.svg', 'Vibelife-Vector-Logo.svg');
        addAsset('public/pwa-512x512.png', 'Vibelife-Logo-512x512.png');
        addAsset('public/pwa-192x192.png', 'Vibelife-Logo-192x192.png');
        addAsset('src/assets/images/vibelife_commercial_promo_1796141696476.jpg', 'Vibelife-Commercial-Backdrop.jpg');
        addAsset('src/assets/images/vibelife_fb_ad_feed_v2_1795640495100.jpg', 'Vibelife-Old-Advert-Square.jpg');
        addAsset('src/assets/images/vibelife_fb_ad_banner_1795640481094.jpg', 'Vibelife-Old-Advert-Banner.jpg');
        zip.file(
          'Facebook-Page-Setup-Guide.txt',
          [
            'VIBE LIFE FACEBOOK PAGE SETUP GUIDE',
            '====================================',
            '',
            '1. Open https://www.facebook.com/pages/creation/',
            '2. Page Name: Vibe Life',
            '3. Category: Social Media Agency / Mobile App / Community',
            '4. Bio: Real-time social feeds, group video rooms with screen sharing, private 1-on-1 calls, live broadcasts & chat — free on mobile & web.',
            `5. Website: ${SHARED_APP_ORIGIN || PRIMARY_CLOUDFLARE_ORIGIN}/app`,
            '6. Profile Picture: Upload Vibe-Life-Official-Logo.jpg or Vibelife-Logo-512x512.png',
            '7. Cover Photo / First Post: Upload your exported Commercial Photo PNG from Vibelife.',
          ].join('\n')
        );

        const buf = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="Vibe-Life-Logo-And-Page-Kit.zip"');
        res.setHeader('Content-Length', String(buf.length));
        res.send(buf);
      } catch {
        res.status(500).json({ error: 'Failed to package Vibe Life logo kit.' });
      }
      return;
    }

    const entry = logoFiles[variant];
    if (!entry) {
      res.status(404).json({ error: 'Logo download variant not found.' });
      return;
    }
    const fullPath = path.resolve(__dirname, entry.relPath);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Logo asset not found on disk.' });
      return;
    }
    res.download(fullPath, entry.downloadName);
  });

  const resolveSafeLauncherBaseUrl = (req: Request): string => {
    const rawProto = Array.isArray(req.headers['x-forwarded-proto'])
      ? req.headers['x-forwarded-proto'][0]
      : req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const proto = String(rawProto).split(',')[0].trim().toLowerCase() === 'http' ? 'http' : 'https';
    const rawHost = Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host'] || req.get('host') || '';
    const candidateHost = String(rawHost).split(',')[0].trim();
    if (/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(candidateHost)) {
      const candidate = parseValidatedBaseUrl(`${proto}://${candidateHost}`);
      if (candidate) return candidate;
    }
    return CONFIGURED_APP_BASE_URL || PRIMARY_CLOUDFLARE_ORIGIN || 'http://localhost:3000';
  };

  const escapeHtmlAttr = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  app.get('/api/download/launcher', (req: Request, res: Response) => {
    const baseUrl = resolveSafeLauncherBaseUrl(req);
    const targetUrl = `${baseUrl}/app`;
    const iconUrl = `${baseUrl}/pwa-192x192.png`;
    const safeAttrUrl = escapeHtmlAttr(targetUrl);
    const safeIconUrl = escapeHtmlAttr(iconUrl);
    const safeScriptTarget = JSON.stringify(targetUrl).replace(/</g, '\\u003c');
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="refresh" content="0;url=${safeAttrUrl}" />
  <title>Launching VibeLife...</title>
  <link rel="icon" type="image/png" href="${safeIconUrl}" />
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #07090f; color: #f4f6fb; display: grid; place-items: center; min-height: 100vh; }
    a { color: #00d2ff; font-weight: 600; text-decoration: none; }
  </style>
</head>
<body>
  <p>Opening <strong>VibeLife</strong>... <a href="${safeAttrUrl}">Click here if not redirected</a></p>
  <script>window.location.replace(${safeScriptTarget});</script>
</body>
</html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="VibeLife-Home-Shortcut.html"');
    res.send(html);
  });

  app.get('/api/download/mobile/:target', (req: Request, res: Response) => {
    const target = String(req.params.target || '');
    const files: Record<string, { filePath: string; downloadName: string }> = {
      android: {
        filePath: path.resolve(__dirname, 'mobile/android/app/src/main/java/com/vibe/social/MainActivity.kt'),
        downloadName: 'Vibe-Android-Huawei-MainActivity.kt',
      },
      'android-manifest': {
        filePath: path.resolve(__dirname, 'mobile/android/app/src/main/AndroidManifest.xml'),
        downloadName: 'Vibe-AndroidManifest.xml',
      },
      ios: {
        filePath: path.resolve(__dirname, 'mobile/ios/VibeApp.swift'),
        downloadName: 'Vibe-iOS-VibeApp.swift',
      },
      'ios-plist': {
        filePath: path.resolve(__dirname, 'mobile/ios/Info.plist'),
        downloadName: 'Vibe-iOS-Info.plist',
      },
      capacitor: {
        filePath: path.resolve(__dirname, 'capacitor.config.json'),
        downloadName: 'capacitor.config.json',
      },
    };
    const entry = files[target];
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({ error: 'Download target not found.' });
      return;
    }
    res.download(entry.filePath, entry.downloadName);
  });

  app.get('/api/download/bundle', async (req: Request, res: Response) => {
    try {
      const baseUrl = resolveSafeLauncherBaseUrl(req);
      const targetUrl = `${baseUrl}/app`;
      const safeAttrUrl = escapeHtmlAttr(targetUrl);
      const safeScriptTarget = JSON.stringify(targetUrl).replace(/</g, '\\u003c');

      const zip = new JSZip();

      const addFileIfExists = (diskRelPath: string, zipPath: string) => {
        const fullPath = path.resolve(__dirname, diskRelPath);
        if (fs.existsSync(fullPath)) {
          zip.file(zipPath, fs.readFileSync(fullPath));
        }
      };

      addFileIfExists('mobile/README.md', 'README.md');
      addFileIfExists('capacitor.config.json', 'capacitor/capacitor.config.json');

      // Complete Android & Huawei AppGallery project structure
      addFileIfExists('mobile/android/settings.gradle.kts', 'android-huawei/settings.gradle.kts');
      addFileIfExists('mobile/android/build.gradle.kts', 'android-huawei/build.gradle.kts');
      addFileIfExists('mobile/android/gradle.properties', 'android-huawei/gradle.properties');
      addFileIfExists('mobile/android/app/build.gradle.kts', 'android-huawei/app/build.gradle.kts');
      addFileIfExists('mobile/android/app/proguard-rules.pro', 'android-huawei/app/proguard-rules.pro');
      addFileIfExists('mobile/android/app/src/main/AndroidManifest.xml', 'android-huawei/app/src/main/AndroidManifest.xml');
      addFileIfExists('mobile/android/app/src/main/java/com/vibe/social/MainActivity.kt', 'android-huawei/app/src/main/java/com/vibe/social/MainActivity.kt');
      addFileIfExists('mobile/android/app/src/main/res/values/strings.xml', 'android-huawei/app/src/main/res/values/strings.xml');
      addFileIfExists('mobile/android/app/src/main/res/values/colors.xml', 'android-huawei/app/src/main/res/values/colors.xml');
      addFileIfExists('mobile/android/app/src/main/res/drawable/ic_vibelife.xml', 'android-huawei/app/src/main/res/drawable/ic_vibelife.xml');
      addFileIfExists('mobile/android/README.md', 'android-huawei/README.md');
      addFileIfExists('.github/workflows/build-apk.yml', 'android-huawei/.github/workflows/build-apk.yml');

      // iOS Xcode SwiftUI wrapper
      addFileIfExists('mobile/ios/VibeApp.swift', 'ios/VibeApp/VibeApp.swift');
      addFileIfExists('mobile/ios/Info.plist', 'ios/VibeApp/Info.plist');
      addFileIfExists('mobile/ios/VibeApp.entitlements', 'ios/VibeApp/VibeApp.entitlements');
      addFileIfExists('mobile/ios/LaunchScreen.storyboard', 'ios/VibeApp/LaunchScreen.storyboard');
      addFileIfExists('mobile/ios/project.yml', 'ios/project.yml');
      addFileIfExists('mobile/ios/README.md', 'ios/README.md');

      // App Icons
      addFileIfExists('public/icon.svg', 'icons/icon.svg');
      addFileIfExists('public/pwa-192x192.png', 'icons/pwa-192x192.png');
      addFileIfExists('public/pwa-512x512.png', 'icons/pwa-512x512.png');
      addFileIfExists('public/apple-touch-icon.png', 'icons/apple-touch-icon.png');

      // Direct Web/Desktop Launcher
      zip.file(
        'VibeLife-Launcher.html',
        `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="refresh" content="0;url=${safeAttrUrl}" />
  <title>Launching VibeLife...</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #080E1A; color: #f4f6fb; display: grid; place-items: center; min-height: 100vh; }
    a { color: #3B82F6; font-weight: 600; text-decoration: none; }
  </style>
</head>
<body>
  <p>Opening <strong>VibeLife</strong>... <a href="${safeAttrUrl}">Click here if not redirected</a></p>
  <script>window.location.replace(${safeScriptTarget});</script>
</body>
</html>`
      );

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="VibeLife-Mobile-And-PWA-Bundle.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to generate app bundle.' });
    }
  });

  app.get('/api/download/android-app', async (_req: Request, res: Response) => {
    try {
      const zip = new JSZip();
      const addAndroidFile = (diskRelPath: string, zipPath: string) => {
        const fullPath = path.resolve(__dirname, diskRelPath);
        if (fs.existsSync(fullPath)) {
          zip.file(zipPath, fs.readFileSync(fullPath));
        }
      };

      addAndroidFile('mobile/android/settings.gradle.kts', 'settings.gradle.kts');
      addAndroidFile('mobile/android/build.gradle.kts', 'build.gradle.kts');
      addAndroidFile('mobile/android/gradle.properties', 'gradle.properties');
      addAndroidFile('mobile/android/app/build.gradle.kts', 'app/build.gradle.kts');
      addAndroidFile('mobile/android/app/proguard-rules.pro', 'app/proguard-rules.pro');
      addAndroidFile('mobile/android/app/src/main/AndroidManifest.xml', 'app/src/main/AndroidManifest.xml');
      addAndroidFile('mobile/android/app/src/main/java/com/vibe/social/MainActivity.kt', 'app/src/main/java/com/vibe/social/MainActivity.kt');
      addAndroidFile('mobile/android/app/src/main/res/values/strings.xml', 'app/src/main/res/values/strings.xml');
      addAndroidFile('mobile/android/app/src/main/res/values/colors.xml', 'app/src/main/res/values/colors.xml');
      addAndroidFile('mobile/android/app/src/main/res/drawable/ic_vibelife.xml', 'app/src/main/res/drawable/ic_vibelife.xml');
      addAndroidFile('mobile/android/README.md', 'README-GRADLE.md');
      zip.file(
        '.github/workflows/build-apk.yml',
        [
          'name: Build VibeLife Android APK',
          'on:',
          '  workflow_dispatch:',
          '  push:',
          '    branches: [ main, master ]',
          'permissions:',
          '  contents: read',
          'jobs:',
          '  build-apk:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - uses: actions/checkout@v4',
          '      - uses: actions/setup-java@v4',
          '        with:',
          '          distribution: temurin',
          '          java-version: 17',
          '      - uses: android-actions/setup-android@v3',
          '      - uses: gradle/actions/setup-gradle@v4',
          '        with:',
          '          gradle-version: 8.7',
          '      - name: Build Debug APK',
          '        run: gradle assembleDebug --no-daemon',
          '      - name: Upload VibeLife APK Artifact',
          '        uses: actions/upload-artifact@v4',
          '        with:',
          '          name: VibeLife-Android-APK',
          '          path: app/build/outputs/apk/debug/app-debug.apk',
          '',
        ].join('\n')
      );
      addAndroidFile('public/pwa-512x512.png', 'store-assets/vibelife-icon-512.png');

      zip.file(
        'README-ANDROID.md',
        [
          '# VibeLife Android & Huawei App (Kotlin + WebRTC WebView)',
          '',
          'This folder is a complete, ready-to-build Android Studio / Gradle project for VibeLife.',
          'Package ID: com.vibe.social | Min SDK: Android 7.0 (API 24) | Target SDK: Android 15 (API 35)',
          '',
          '## Included Features',
          '- Newsfeed, 24h Stories, vertical Vibes, Friends, Messenger & Marketplace',
          '- Holy Bible & Study Platform (66 Books, Biblical Materials, Bible Trivia & Studies)',
          '- Group Live Video Rooms, Private 1-on-1 Video Calls & Live Broadcasts',
          '- Camera, microphone & speakerphone communication audio routing for waiting-room music & calls',
          '- Deep-link support for /app, /bible, /today, /live, /install and /j/* room links',
          '- Zero Google Play Services required (works on Android & Huawei AppGallery / HarmonyOS)',
          '',
          '## Option A: Build APK Free in Android Studio (Windows / Mac / Linux)',
          '1. Unzip this folder and open it in free Android Studio.',
          '2. Wait for Gradle Sync to finish.',
          '3. Click Build > Build Bundle(s) / APK(s) > Build APK(s).',
          '4. Install app/build/outputs/apk/debug/app-debug.apk on any Android or Huawei phone.',
          '',
          '## Option B: Build APK Free in the Cloud via GitHub (Works From Phone, No PC Needed)',
          '1. Create a free repository on github.com and upload these unzipped files (including .github/workflows/build-apk.yml).',
          '2. Open the Actions tab in your GitHub repo and run "Build VibeLife Android APK".',
          '3. Download the generated VibeLife-Android-APK zip artifact containing app-debug.apk.',
        ].join('\n')
      );

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Vibelife-Android-App-Project.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to generate Android app project.' });
    }
  });

  app.get('/api/download/project', async (_req: Request, res: Response) => {
    try {
      const zip = new JSZip();
      const skipDirs = new Set([
        'node_modules',
        '.git',
        'dist',
        'dev-dist',
        '.vibe-data',
        '.vibe-backups',
        '.aistudio',
        'build',
        'coverage',
      ]);

      const shouldSkipFile = (name: string, relPath: string): boolean => {
        if (name === '.DS_Store' || name === 'DRAFT_firestore.rules' || name.endsWith('.log')) {
          return true;
        }
        if (name.startsWith('.env') && name !== '.env.example') {
          return true;
        }
        if (relPath.startsWith('public/assets/aistudio')) {
          return true;
        }
        return false;
      };

      const walkProject = (diskDir: string, relPrefix = '') => {
        if (!fs.existsSync(diskDir)) return;
        for (const entry of fs.readdirSync(diskDir, { withFileTypes: true })) {
          const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          const fullPath = path.join(diskDir, entry.name);
          if (entry.isDirectory()) {
            if (skipDirs.has(entry.name) || relPath === 'public/assets/aistudio') continue;
            walkProject(fullPath, relPath);
          } else if (entry.isFile()) {
            if (shouldSkipFile(entry.name, relPath)) continue;
            const stats = fs.statSync(fullPath);
            if (stats.size <= 15 * 1024 * 1024) {
              zip.file(relPath, fs.readFileSync(fullPath));
            }
          }
        }
      };

      walkProject(__dirname);

      zip.file(
        'README-PROJECT.md',
        [
          '# VibeLife — Full Stack Project Source',
          '',
          'Includes:',
          '- React 19 + TypeScript + Vite + Tailwind CSS + PWA frontend (`src/`)',
          '- Express + WebSocket + Bible API + App Packager backend (`server.ts`)',
          '- Native Android / Huawei Kotlin project (`mobile/android/`) & iOS SwiftUI shell (`mobile/ios/`)',
          '- Cloudflare Workers / Pages config (`wrangler.toml`, `functions/`)',
          '- Firebase config & hardened Firestore rules (`firebase.json`, `firestore.rules`, `firebase-blueprint.json`)',
          '',
          '## Quick Start',
          '```bash',
          'cp .env.example .env',
          'npm install',
          'npm run dev',
          '```',
          '',
          '## Production Build & Start',
          '```bash',
          'npm run build',
          'npm start',
          '```',
        ].join('\n')
      );

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 5 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="VibeLife-Full-Project.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to package full project archive.' });
    }
  });

  // ================= HOST & CO-HOST DOMAINS REGISTRY =================
  type FreeHostProvider =
    | 'cloudflare_pages'
    | 'firebase_hosting'
    | 'netlify'
    | 'github_pages'
    | 'cloud_run';

  interface HostDomainRecord {
    id: string;
    domain: string;
    role: 'primary_host' | 'cohost';
    provider: FreeHostProvider;
    dnsTarget: string;
    ownerId: string;
    ownerName: string;
    trustedForCors?: boolean;
    createdAtMs: number;
  }

  const readHostDomains = (): HostDomainRecord[] => {
    try {
      if (!fs.existsSync(HOST_DOMAINS_DB_FILE)) return [];
      const raw = JSON.parse(fs.readFileSync(HOST_DOMAINS_DB_FILE, 'utf8'));
      return Array.isArray(raw) ? (raw as HostDomainRecord[]) : [];
    } catch {
      return [];
    }
  };

  const writeHostDomains = (items: HostDomainRecord[]) => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${HOST_DOMAINS_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items.slice(0, 100), null, 2), 'utf8');
      fs.renameSync(tmp, HOST_DOMAINS_DB_FILE);
    } catch {
      // Ignore write error in read-only environments
    }
  };

  const normalizeDomainInput = (raw: string): string => {
    const stripped = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0]
      .split('?')[0]
      .split('#')[0]
      .split(':')[0]
      .replace(/\.+$/, '');
    return stripped;
  };

  const isValidPublicHostname = (host: string): boolean => {
    if (!host || host.length < 4 || host.length > 120) return false;
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
      return false;
    }
    if (host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal')) {
      return false;
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
    return true;
  };

  const getDnsTargetForProvider = (provider: FreeHostProvider): string => {
    switch (provider) {
      case 'firebase_hosting':
        return `${FIREBASE_PROJECT_ID}.web.app`;
      case 'netlify':
        return 'vibelife.netlify.app';
      case 'github_pages':
        return 'vibelife.github.io';
      case 'cloud_run':
        return 'ghs.googlehosted.com';
      case 'cloudflare_pages':
      default:
        return 'vibelife.pages.dev';
    }
  };

  app.get('/api/host-domains', (_req: Request, res: Response) => {
    res.json({ domains: readHostDomains() });
  });

  app.post('/api/host-domains', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Log in as a registered member or host to add a domain.' });
      return;
    }
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Too many requests. Wait a few minutes and try again.' });
      return;
    }

    const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    const domain = normalizeDomainInput(rawDomain);
    if (!isValidPublicHostname(domain)) {
      res.status(400).json({
        error: 'Enter a valid domain such as www.vibelife.com, vibelife.pages.dev, or cohost.example.org.',
      });
      return;
    }

    const rawRole = typeof req.body?.role === 'string' ? req.body.role : 'cohost';
    const role: HostDomainRecord['role'] =
      rawRole === 'primary_host' ? 'primary_host' : 'cohost';

    const rawProvider = typeof req.body?.provider === 'string' ? req.body.provider : 'cloudflare_pages';
    const provider: FreeHostProvider =
      rawProvider === 'firebase_hosting' ||
      rawProvider === 'netlify' ||
      rawProvider === 'github_pages' ||
      rawProvider === 'cloud_run'
        ? rawProvider
        : 'cloudflare_pages';

    const current = readHostDomains();
    if (current.some((d) => d.domain === domain)) {
      res.status(409).json({ error: `${domain} is already added.` });
      return;
    }

    const record: HostDomainRecord = {
      id: `dom_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      domain,
      role,
      provider,
      dnsTarget: getDnsTargetForProvider(provider),
      ownerId: member.uid,
      ownerName: member.displayName,
      ...(isAdminMember(member) ? { trustedForCors: true } : {}),
      createdAtMs: Date.now(),
    };
    writeHostDomains([record, ...current]);
    res.status(201).json({ domain: record });
  });

  app.delete('/api/host-domains/:id', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const current = readHostDomains();
    const target = current.find((d) => d.id === id);
    if (!target) {
      res.status(404).json({ error: 'Domain entry not found.' });
      return;
    }
    if (target.ownerId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'Only the domain owner or platform admin can remove this domain.' });
      return;
    }
    writeHostDomains(current.filter((d) => d.id !== id));
    res.json({ deletedId: id });
  });

  app.get('/api/download/cloudflare-assets', async (req: Request, res: Response) => {
    try {
      const origin = getPublicOriginFromRequest(req);
      const requestedDomainRaw = typeof req.query.domain === 'string' ? req.query.domain : '';
      const requestedDomain = normalizeDomainInput(requestedDomainRaw);
      const validCustomDomain = isValidPublicHostname(requestedDomain) ? requestedDomain : '';
      const distDir = path.resolve(__dirname, 'dist');
      const zip = new JSZip();

      // Ensure dist/ is built even after idle container restarts
      if (!fs.existsSync(path.join(distDir, 'index.html'))) {
        execSync('npm run build', { cwd: __dirname, stdio: 'pipe', timeout: 60000 });
      }

      const addRootDirRecursive = (diskDir: string, zipPrefix = '') => {
        if (!fs.existsSync(diskDir)) return;
        for (const entry of fs.readdirSync(diskDir, { withFileTypes: true })) {
          // Skip unbundled duplicate src/assets, user screenshots, and unused og-cover.jpg
          if (!zipPrefix && (entry.name === 'src' || entry.name === 'og-cover.jpg')) continue;
          if (zipPrefix === 'assets' && entry.name === 'aistudio') continue;
          const full = path.join(diskDir, entry.name);
          const relZip = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            addRootDirRecursive(full, relZip);
          } else if (entry.isFile()) {
            zip.file(relZip, fs.readFileSync(full));
          }
        }
      };

      const canonicalBase = validCustomDomain
        ? `https://${validCustomDomain}`
        : PRIMARY_CLOUDFLARE_ORIGIN || origin;

      const rewriteHtmlForHost = (htmlBuf: Buffer): Buffer => {
        const html = htmlBuf
          .toString('utf8')
          .replace(
            /https:\/\/ais-(?:pre|dev)-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app/gi,
            canonicalBase
          );
        return Buffer.from(html, 'utf8');
      };

      if (fs.existsSync(path.join(distDir, 'index.html'))) {
        addRootDirRecursive(distDir);
        const distIndex = rewriteHtmlForHost(fs.readFileSync(path.join(distDir, 'index.html')));
        zip.file('index.html', distIndex);
        zip.file('404.html', distIndex);
        // Provide clean HTML entry points for direct Worker/Pages routes without invalid _redirects
        for (const routeDir of ['login', 'app', 'today', 'live', 'home', 'vibes', 'bible', 'install', 'friends', 'messages', 'market', 'profile', 'feed', 'pages', 'search', 'vibelife']) {
          zip.file(`${routeDir}/index.html`, distIndex);
        }
      } else {
        zip.file(
          'index.html',
          rewriteHtmlForHost(fs.readFileSync(path.resolve(__dirname, 'index.html')))
        );
      }

      const requiredPublicIcons = [
        'icon.svg',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
        'apple-touch-icon.png',
      ];
      for (const fileName of requiredPublicIcons) {
        if (!zip.file(fileName)) {
          const publicFilePath = path.resolve(__dirname, 'public', fileName);
          if (fs.existsSync(publicFilePath)) {
            zip.file(fileName, fs.readFileSync(publicFilePath));
          }
        }
      }

      zip.file(
        '_headers',
        [
          '/',
          '  Cache-Control: no-store, no-cache, must-revalidate',
          '/index.html',
          '  Cache-Control: no-store, no-cache, must-revalidate',
          '/*/index.html',
          '  Cache-Control: no-store, no-cache, must-revalidate',
          '/sw.js',
          '  Cache-Control: no-store, no-cache, must-revalidate',
          '/registerSW.js',
          '  Cache-Control: no-store, no-cache, must-revalidate',
          '/manifest.webmanifest',
          '  Cache-Control: no-store, no-cache, must-revalidate',
          '/assets/*',
          '  Cache-Control: public, max-age=31536000, immutable',
          '',
        ].join('\n')
      );
      zip.file(
        'robots.txt',
        `User-agent: *\nAllow: /\nSitemap: ${canonicalBase}/sitemap.xml\n`
      );
      zip.file(
        'sitemap.xml',
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          `  <url><loc>${canonicalBase}/</loc><priority>1.0</priority></url>`,
          `  <url><loc>${canonicalBase}/login</loc><priority>1.0</priority></url>`,
          `  <url><loc>${canonicalBase}/bible</loc><priority>1.0</priority></url>`,
          `  <url><loc>${canonicalBase}/install</loc><priority>0.9</priority></url>`,
          `  <url><loc>${canonicalBase}/vibelife</loc><priority>1.0</priority></url>`,
          `  <url><loc>${canonicalBase}/today</loc><priority>0.9</priority></url>`,
          '</urlset>',
        ].join('\n')
      );

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="VibeLife-Cloudflare-Pages-Assets.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to generate Cloudflare Pages assets bundle.' });
    }
  });

  const parseCloudflareBuilderQuery = (req: Request) => {
    const escapeHtml = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const siteName =
      typeof req.query.siteName === 'string' && req.query.siteName.trim()
        ? req.query.siteName.trim().slice(0, 40)
        : 'VibeLife';
    const rawSlug = typeof req.query.projectSlug === 'string' ? req.query.projectSlug : 'vibelife-live';
    const projectSlug =
      rawSlug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'vibelife-live';
    const headline =
      typeof req.query.headline === 'string' && req.query.headline.trim()
        ? req.query.headline.trim().slice(0, 110)
        : 'Social Feeds, Portrait Video Rooms & Live Broadcasts';
    const tagline =
      typeof req.query.tagline === 'string' && req.query.tagline.trim()
        ? req.query.tagline.trim().slice(0, 220)
        : 'Join 9:16 portrait group video rooms with waiting-room music, present PowerPoint or Outlook slides live, publish free 9:16 promos, and install free on Android.';
    const rawTheme = typeof req.query.theme === 'string' ? req.query.theme : 'obsidian_cyan';
    const theme =
      rawTheme === 'gold_prestige' || rawTheme === 'emerald_live' ? rawTheme : 'obsidian_cyan';

    const themeColors =
      theme === 'gold_prestige'
        ? { accent: '#f5c542', secondary: '#00d2ff', surface: '#14120c', border: '#342c17' }
        : theme === 'emerald_live'
        ? { accent: '#34d399', secondary: '#00d2ff', surface: '#0b1613', border: '#1d372e' }
        : { accent: '#00d2ff', secondary: '#f5c542', surface: '#101420', border: '#21293e' };

    const rawComponents =
      typeof req.query.components === 'string'
        ? req.query.components.split(',').map((s) => s.trim())
        : ['hero', 'crossposting', 'video_rooms', 'ads_studio', 'android_app', 'cohost_footer'];
    const compSet = new Set(rawComponents.filter(Boolean));
    if (compSet.size === 0) compSet.add('hero');

    return {
      escapeHtml,
      siteName,
      projectSlug,
      headline,
      tagline,
      theme,
      themeColors,
      compSet,
    };
  };

  app.get('/api/download/cloudflare-site', async (req: Request, res: Response) => {
    try {
      const { escapeHtml, siteName, projectSlug, headline, tagline, themeColors, compSet } =
        parseCloudflareBuilderQuery(req);
      const backendOrigin = CONFIGURED_APP_BASE_URL || getPublicOriginFromRequest(req) || '';
      const pagesOrigin = `https://${projectSlug}.pages.dev`;
      const savedDomains = readHostDomains();

      const safeSiteName = escapeHtml(siteName);
      const safeHeadline = escapeHtml(headline);
      const safeTagline = escapeHtml(tagline);
      const safeSlug = escapeHtml(projectSlug);

      const heroHtml = compSet.has('hero')
        ? `<section class="card hero">
  <div class="meta-row">
    <div class="brand"><img src="/icon.svg" alt="${safeSiteName} icon" width="28" height="28" style="border-radius:7px;flex-shrink:0" /><strong>${safeSiteName}</strong></div>
    <span class="mono">${pagesOrigin}</span>
  </div>
  <h1>${safeHeadline}</h1>
  <p class="lead">${safeTagline}</p>
  <div class="actions">
    <a class="btn btn-primary" href="${backendOrigin}/login" target="_blank" rel="noopener">Log In to ${safeSiteName}</a>
    <a class="btn btn-secondary" href="${backendOrigin}/today" target="_blank" rel="noopener">Join Video Room</a>
    <a class="btn btn-secondary" href="${backendOrigin}/app" target="_blank" rel="noopener">Open Live Feed</a>
  </div>
</section>`
        : '';

      const crosspostHtml = compSet.has('crossposting')
        ? `<section class="card row-card">
  <div>
    <div class="eyebrow">1-Post Auto Cross-Posting · Facebook Page &amp; Instagram</div>
    <h2>Publish Once on ${safeSiteName}, Auto-Post to Facebook</h2>
    <p>Link your Facebook Page and Instagram Business account once—every feed post and photo publishes automatically with your VibeLife invite link attached.</p>
  </div>
  <a class="btn btn-primary" href="${backendOrigin}/feed" target="_blank" rel="noopener">Open Cross-Post Feed</a>
</section>`
        : '';

      const videoHtml = compSet.has('video_rooms')
        ? `<section class="card">
  <div class="eyebrow">9:16 Portrait Video · Host Music · Presentations</div>
  <h2>Live Video Rooms, 1-on-1 Calls &amp; Go Live</h2>
  <div class="grid-3">
    <div class="mini-card">
      <h3>9:16 Portrait Video</h3>
      <p>Mobile-first portrait tiles with 1-click 16:9 landscape expansion.</p>
    </div>
    <div class="mini-card">
      <h3>Waiting-Room Music</h3>
      <p>Play ambient tracks or MP3 audio while waiting for participants.</p>
    </div>
    <div class="mini-card">
      <h3>PowerPoint &amp; Outlook</h3>
      <p>Share desktop screens or upload .pptx &amp; Outlook invites in-call.</p>
    </div>
  </div>
  <a class="text-link" href="${backendOrigin}/live" target="_blank" rel="noopener">Launch Live Lounge &amp; Video Rooms →</a>
</section>`
        : '';

      const adsHtml = compSet.has('ads_studio')
        ? `<section class="card row-card">
  <div>
    <div class="eyebrow gold">9:16 Free Community Promos</div>
    <h2>Free Promo Creator Studio</h2>
    <p>Design 9:16 portrait promos with custom images, export high-resolution PNG creatives, and publish free to the feed.</p>
  </div>
  <a class="btn btn-gold" href="${backendOrigin}/feed" target="_blank" rel="noopener">Create Free Promo</a>
</section>`
        : '';

      const androidHtml = compSet.has('android_app')
        ? `<section class="card row-card">
  <div>
    <div class="eyebrow green">Free Mobile &amp; Android Ready ($0)</div>
    <h2>Install on Android or Download APK Source</h2>
    <p>Install via Android Chrome Add to Home screen or download the Kotlin Android Studio &amp; GitHub APK project.</p>
  </div>
  <a class="btn btn-secondary" href="${backendOrigin}/api/download/android-app">Android App (.zip)</a>
</section>`
        : '';

      const cohostBadges = savedDomains
        .slice(0, 4)
        .map((d) => `<span class="badge">${escapeHtml(d.domain)}</span>`)
        .join('');

      const footerHtml = compSet.has('cohost_footer')
        ? `<footer class="card footer-card">
  <div><strong>${safeSiteName}</strong> · Hosted free on Cloudflare Pages (<span class="mono accent">${safeSlug}.pages.dev</span>)</div>
  <div class="badges">${cohostBadges || '<span class="badge">Free SSL · Global Edge CDN</span>'}</div>
</footer>`
        : '';

      const htmlDoc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeSiteName} — ${safeHeadline}</title>
  <meta name="description" content="${safeTagline}" />
  <meta name="theme-color" content="#07090f" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${safeSiteName}" />
  <meta property="og:title" content="${safeSiteName} — ${safeHeadline}" />
  <meta property="og:description" content="${safeTagline}" />
  <meta property="og:image" content="${pagesOrigin}/pwa-512x512.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:image" content="${pagesOrigin}/pwa-512x512.png" />
  <link rel="icon" type="image/svg+xml" href="/icon.svg" />
  <link rel="icon" type="image/png" sizes="192x192" href="/pwa-192x192.png" />
  <link rel="icon" type="image/png" sizes="512x512" href="/pwa-512x512.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <main class="shell">
    ${heroHtml}
    ${crosspostHtml}
    ${videoHtml}
    ${adsHtml}
    ${androidHtml}
    ${footerHtml}
  </main>
</body>
</html>
`;

      const cssDoc = `:root {
  --bg: #07090f;
  --surface: ${themeColors.surface};
  --surface-2: #161c2c;
  --border: ${themeColors.border};
  --text: #f4f6fb;
  --muted: #93a0ba;
  --body: #c7d0e2;
  --accent: ${themeColors.accent};
  --secondary: ${themeColors.secondary};
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
.shell {
  max-width: 960px;
  margin: 0 auto;
  padding: 24px 16px 48px;
  display: grid;
  gap: 16px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 22px;
}
.meta-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.brand { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.dot { width: 10px; height: 10px; border-radius: 999px; background: var(--accent); display: inline-block; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--muted); }
.accent { color: var(--accent); }
h1 { margin: 0 0 10px; font-size: clamp(24px, 4vw, 36px); line-height: 1.15; letter-spacing: -0.02em; }
h2 { margin: 4px 0 10px; font-size: 18px; }
h3 { margin: 0 0 6px; font-size: 14px; }
p { margin: 0; color: var(--muted); font-size: 13px; }
.lead { color: var(--body); font-size: 15px; max-width: 66ch; margin-bottom: 16px; }
.eyebrow { font-size: 12px; font-weight: 700; color: var(--accent); margin-bottom: 4px; }
.eyebrow.gold { color: var(--secondary); }
.eyebrow.green { color: #34d399; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 0 16px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
}
.btn-primary { background: var(--accent); color: #050811; }
.btn-gold { background: var(--secondary); color: #050811; }
.btn-secondary { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
.grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin: 14px 0; }
.mini-card { background: var(--surface-2); border: 1px solid #21293e; border-radius: 12px; padding: 14px; }
.row-card { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; }
.text-link { color: var(--accent); font-size: 13px; font-weight: 600; text-decoration: none; }
.text-link:hover { text-decoration: underline; }
.footer-card { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; font-size: 12px; color: var(--muted); }
.badges { display: flex; flex-wrap: wrap; gap: 8px; }
.badge { padding: 4px 10px; border-radius: 8px; background: var(--surface-2); border: 1px solid #21293e; color: var(--body); }
`;

      const zip = new JSZip();
      zip.file('index.html', htmlDoc);
      zip.file('app/index.html', htmlDoc);
      zip.file('styles.css', cssDoc);
      zip.file(
        'robots.txt',
        `User-agent: *\nAllow: /\nSitemap: ${pagesOrigin}/sitemap.xml\n`
      );
      zip.file(
        'sitemap.xml',
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          `  <url><loc>${pagesOrigin}/</loc><priority>1.0</priority></url>`,
          '</urlset>',
        ].join('\n')
      );
      zip.file(
        'manifest.webmanifest',
        JSON.stringify(
          {
            name: siteName,
            short_name: siteName.slice(0, 12),
            description: tagline,
            start_url: '/app',
            scope: '/',
            display: 'standalone',
            background_color: '#07090f',
            theme_color: '#07090f',
            icons: [
              { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
              { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
              { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
            ],
          },
          null,
          2
        )
      );

      for (const iconName of [
        'icon.svg',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'apple-touch-icon.png',
      ]) {
        const iconFilePath = path.resolve(__dirname, 'public', iconName);
        if (fs.existsSync(iconFilePath)) {
          zip.file(iconName, fs.readFileSync(iconFilePath));
        }
      }

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="VibeLife-Cloudflare-Site-${projectSlug}.zip"`
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to generate lightweight Cloudflare site.' });
    }
  });

  app.get('/api/download/cloudflare-components', async (req: Request, res: Response) => {
    try {
      const { siteName, projectSlug, headline, tagline, theme, compSet } =
        parseCloudflareBuilderQuery(req);
      const zip = new JSZip();

      const addSrcFile = (diskRel: string, zipPath: string) => {
        const full = path.resolve(__dirname, diskRel);
        if (fs.existsSync(full)) {
          zip.file(zipPath, fs.readFileSync(full));
        }
      };

      addSrcFile('src/components/cloudflare/cloudflareSiteConfig.ts', 'src/components/cloudflare/cloudflareSiteConfig.ts');
      addSrcFile('src/components/cloudflare/CloudflareSiteSections.tsx', 'src/components/cloudflare/CloudflareSiteSections.tsx');
      addSrcFile('functions/api/[[path]].js', 'functions/api/[[path]].js');
      addSrcFile('public/icon.svg', 'public/icon.svg');

      zip.file(
        'wrangler.toml',
        `name = "${projectSlug}"\ncompatibility_date = "2026-12-01"\npages_build_output_dir = "dist"\n`
      );
      zip.file(
        'package.json',
        JSON.stringify(
          {
            name: projectSlug,
            private: true,
            version: '1.0.0',
            type: 'module',
            scripts: {
              dev: 'vite',
              build: 'vite build',
              preview: 'vite preview',
            },
            dependencies: {
              'lucide-react': '^0.546.0',
              react: '^19.0.1',
              'react-dom': '^19.0.1',
            },
            devDependencies: {
              '@tailwindcss/vite': '^4.3.3',
              '@vitejs/plugin-react': '^6.1.1',
              tailwindcss: '^4.3.3',
              typescript: '^5.8.0',
              vite: '^6.0.0',
            },
          },
          null,
          2
        )
      );
      zip.file(
        'vite.config.ts',
        `import tailwindcss from '@tailwindcss/vite';\nimport react from '@vitejs/plugin-react';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n  plugins: [react(), tailwindcss()],\n});\n`
      );
      zip.file(
        'tsconfig.json',
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              module: 'ESNext',
              moduleResolution: 'bundler',
              jsx: 'react-jsx',
              strict: true,
              skipLibCheck: true,
            },
            include: ['src'],
          },
          null,
          2
        )
      );
      zip.file(
        'index.html',
        `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>${siteName.replace(/[<>&"]/g, '')}</title>\n</head>\n<body class="bg-[#07090f] text-[#f4f6fb]">\n  <div id="root"></div>\n  <script type="module" src="/src/main.tsx"></script>\n</body>\n</html>\n`
      );
      zip.file('src/index.css', '@import "tailwindcss";\n');
      zip.file(
        'src/main.tsx',
        `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\nimport './index.css';\n\ncreateRoot(document.getElementById('root')!).render(\n  <StrictMode>\n    <App />\n  </StrictMode>\n);\n`
      );

      const exportedConfig = {
        siteName,
        projectSlug,
        headline,
        tagline,
        theme,
        components: {
          hero: compSet.has('hero'),
          crossposting: compSet.has('crossposting'),
          video_rooms: compSet.has('video_rooms'),
          ads_studio: compSet.has('ads_studio'),
          android_app: compSet.has('android_app'),
          cohost_footer: compSet.has('cohost_footer'),
        },
      };

      zip.file(
        'src/App.tsx',
        `import React from 'react';
import type { CloudflareSiteConfig } from './components/cloudflare/cloudflareSiteConfig';
import {
  VibelifeCfHero,
  VibelifeCfCrossposting,
  VibelifeCfVideoRooms,
  VibelifeCfAdsShowcase,
  VibelifeCfAndroidCard,
  VibelifeCfCohostFooter,
} from './components/cloudflare/CloudflareSiteSections';

const BACKEND_ORIGIN = ${JSON.stringify(CONFIGURED_APP_BASE_URL || getPublicOriginFromRequest(req) || '')};

const SITE_CONFIG: CloudflareSiteConfig = ${JSON.stringify(exportedConfig, null, 2)};

export default function App() {
  return (
    <main className="min-h-screen bg-[#07090f] text-[#f4f6fb]">
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-5">
        {SITE_CONFIG.components.hero && (
          <VibelifeCfHero config={SITE_CONFIG} backendOrigin={BACKEND_ORIGIN} />
        )}
        {SITE_CONFIG.components.crossposting && (
          <VibelifeCfCrossposting config={SITE_CONFIG} backendOrigin={BACKEND_ORIGIN} />
        )}
        {SITE_CONFIG.components.video_rooms && (
          <VibelifeCfVideoRooms config={SITE_CONFIG} backendOrigin={BACKEND_ORIGIN} />
        )}
        {SITE_CONFIG.components.ads_studio && (
          <VibelifeCfAdsShowcase config={SITE_CONFIG} backendOrigin={BACKEND_ORIGIN} />
        )}
        {SITE_CONFIG.components.android_app && (
          <VibelifeCfAndroidCard config={SITE_CONFIG} backendOrigin={BACKEND_ORIGIN} />
        )}
        {SITE_CONFIG.components.cohost_footer && (
          <VibelifeCfCohostFooter config={SITE_CONFIG} backendOrigin={BACKEND_ORIGIN} />
        )}
      </div>
    </main>
  );
}
`
      );

      zip.file(
        'README-CLOUDFLARE.md',
        [
          `# ${siteName} — Modular React Components for Cloudflare Pages`,
          '',
          '## Deploy on Cloudflare Pages (Git Integration)',
          '1. Push this folder to a free GitHub repository.',
          '2. In Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git.',
          `3. Project name: ${projectSlug}`,
          '4. Build command: npm run build',
          '5. Build output directory: dist',
          '',
          '## Included Components',
          '- src/components/cloudflare/VibelifeCfHero (Hero & Live Entry)',
          '- src/components/cloudflare/VibelifeCfCrossposting (1-Post Auto Cross-Posting to Facebook & Instagram)',
          '- src/components/cloudflare/VibelifeCfVideoRooms (9:16 Portrait Video, Music & PowerPoint/Outlook)',
          '- src/components/cloudflare/VibelifeCfAdsShowcase (9:16 Free Community Promo Studio)',
          '- src/components/cloudflare/VibelifeCfAndroidCard (Android App Install & APK)',
          '- src/components/cloudflare/VibelifeCfCohostFooter (Co-Host Footer)',
          '- functions/api/[[path]].js (Cloudflare Pages API Proxy)',
        ].join('\n')
      );

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Vibelife-Cloudflare-React-Components-${projectSlug}.zip"`
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to generate Cloudflare React components kit.' });
    }
  });

  app.get('/api/download/free-website', async (req: Request, res: Response) => {
    try {
      const origin = getPublicOriginFromRequest(req);
      const requestedDomainRaw = typeof req.query.domain === 'string' ? req.query.domain : '';
      const requestedDomain = normalizeDomainInput(requestedDomainRaw);
      const validCustomDomain = isValidPublicHostname(requestedDomain) ? requestedDomain : '';
      const savedDomains = readHostDomains();
      const distDir = path.resolve(__dirname, 'dist');
      const zip = new JSZip();

      const addDirRecursive = (diskDir: string, zipPrefix: string) => {
        if (!fs.existsSync(diskDir)) return;
        for (const entry of fs.readdirSync(diskDir, { withFileTypes: true })) {
          const full = path.join(diskDir, entry.name);
          const relZip = `${zipPrefix}/${entry.name}`;
          if (entry.isDirectory()) {
            addDirRecursive(full, relZip);
          } else if (entry.isFile()) {
            zip.file(relZip, fs.readFileSync(full));
          }
        }
      };

      if (fs.existsSync(path.join(distDir, 'index.html'))) {
        addDirRecursive(distDir, 'site');
        const distIndex = fs.readFileSync(path.join(distDir, 'index.html'));
        zip.file('site/404.html', distIndex);
      } else {
        zip.file(
          'site/index.html',
          fs.readFileSync(path.resolve(__dirname, 'index.html'))
        );
      }

      if (validCustomDomain) {
        zip.file('site/CNAME', `${validCustomDomain}\n`);
      } else if (savedDomains.length > 0) {
        const primary = savedDomains.find((d) => d.role === 'primary_host') || savedDomains[0];
        if (primary) {
          zip.file('site/CNAME', `${primary.domain}\n`);
        }
      }

      zip.file('site/.nojekyll', '');
      zip.file('site/_redirects', '/*  /index.html  200\n');
      const canonicalBase = validCustomDomain ? `https://${validCustomDomain}` : origin;
      zip.file(
        'site/robots.txt',
        `User-agent: *\nAllow: /\nSitemap: ${canonicalBase}/sitemap.xml\n`
      );
      zip.file(
        'site/sitemap.xml',
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          `  <url><loc>${canonicalBase}/</loc><priority>1.0</priority></url>`,
          `  <url><loc>${canonicalBase}/vibelife</loc><priority>1.0</priority></url>`,
          '</urlset>',
        ].join('\n')
      );

      zip.file(
        'firebase.json',
        JSON.stringify(
          {
            hosting: {
              public: 'site',
              ignore: ['firebase.json', '**/.*', '**/node_modules/**'],
              rewrites: [{ source: '**', destination: '/index.html' }],
            },
          },
          null,
          2
        )
      );
      zip.file(
        '.firebaserc',
        JSON.stringify({ projects: { default: FIREBASE_PROJECT_ID } }, null, 2)
      );

      const cfFunctionPath = path.resolve(__dirname, 'functions/api/[[path]].js');
      if (fs.existsSync(cfFunctionPath)) {
        zip.file('functions/api/[[path]].js', fs.readFileSync(cfFunctionPath));
      }
      const wranglerPath = path.resolve(__dirname, 'wrangler.toml');
      if (fs.existsSync(wranglerPath)) {
        zip.file('wrangler.toml', fs.readFileSync(wranglerPath));
      }

      const configuredLines = savedDomains.length
        ? savedDomains.map(
            (d) => `  - [${d.role === 'primary_host' ? 'PRIMARY HOST' : 'CO-HOST'}] ${d.domain}  -->  CNAME ${d.dnsTarget}  (added by ${d.ownerName})`
          )
        : ['  (No custom host or co-host domains saved yet in Vibelife.)'];

      zip.file(
        'FREE-DOMAIN-HOSTING-GUIDE.txt',
        [
          'VIBELIFE FREE HOSTING, SHORT URL & CO-HOST DOMAIN GUIDE ($0)',
          '=============================================================',
          '',
          'OPTION 1 — FREE SHORT URL WITH UNLIMITED CO-HOST DOMAINS (CLOUDFLARE PAGES - $0/mo)',
          '  Free Host URL: https://vibelife.pages.dev (or any available short *.pages.dev name)',
          '  1. Go to https://dash.cloudflare.com -> Workers & Pages -> Create -> Upload assets.',
          '  2. Drag & drop the "site" folder inside this ZIP.',
          '  3. Under "Custom domains", both you and your co-hosts can click "Set up a custom domain"',
          '     (e.g. www.vibelife.com or partner.domain.org) with free automatic SSL.',
          '',
          'OPTION 2 — FREE NETLIFY DROP ($0/mo)',
          '  1. Go to https://app.netlify.com/drop and drag the "site" folder.',
          '  2. Free shorter URL (e.g. vibelife.netlify.app) + Domain Management -> Add domain alias for co-hosts.',
          '',
          'OPTION 3 — FREE FIREBASE HOSTING (.web.app)',
          `  Free Host URL: https://${FIREBASE_PROJECT_ID}.web.app`,
          '  1. Extract this ZIP and run: npx firebase-tools deploy --only hosting',
          '  2. In Firebase Console -> Hosting -> Add custom domain for www.vibelife.com or co-host domains.',
          '',
          'SAVED HOST & CO-HOST DOMAINS FROM YOUR PLATFORM:',
          ...configuredLines,
          '',
          'IMPORTANT NOTE ABOUT .COM DOMAINS (like www.vibelife.com):',
          '  Domain registrars charge an annual fee (~$10-$15/yr) for .com names, while hosting on',
          '  Cloudflare Pages, Netlify, GitHub Pages, Firebase Hosting, and Cloud Run is $0/month.',
        ].join('\n')
      );

      const zipBuf = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Vibelife-Free-Domain-Website.zip"'
      );
      res.setHeader('Content-Length', String(zipBuf.length));
      res.send(zipBuf);
    } catch {
      res.status(500).json({ error: 'Failed to build free-domain website package.' });
    }
  });

  // ================= PUBLIC WEBSITE CREATOR INQUIRIES =================
  const INQUIRIES_DB_FILE = path.join(DATA_DIR, 'website-inquiries.json');
  interface WebsiteInquiryRecord {
    id: string;
    name: string;
    email: string;
    focus: 'creator' | 'live_host' | 'community';
    note: string;
    createdAtMs: number;
  }

  const readWebsiteInquiries = (): WebsiteInquiryRecord[] => {
    try {
      if (!fs.existsSync(INQUIRIES_DB_FILE)) return [];
      const raw = JSON.parse(fs.readFileSync(INQUIRIES_DB_FILE, 'utf8'));
      return Array.isArray(raw) ? (raw as WebsiteInquiryRecord[]) : [];
    } catch {
      return [];
    }
  };

  const writeWebsiteInquiries = (items: WebsiteInquiryRecord[]) => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${INQUIRIES_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items.slice(0, 200), null, 2), 'utf8');
      fs.renameSync(tmp, INQUIRIES_DB_FILE);
    } catch {
      // Ignore write error in read-only environments
    }
  };

  app.post('/api/website-inquiries', (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin inquiry blocked.' });
      return;
    }
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Too many requests. Wait a few minutes before submitting again.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 120) : '';
    const rawFocus = typeof req.body?.focus === 'string' ? req.body.focus : 'creator';
    const focus: WebsiteInquiryRecord['focus'] =
      rawFocus === 'live_host' || rawFocus === 'community' ? rawFocus : 'creator';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 400) : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your name or creator handle.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const record: WebsiteInquiryRecord = {
      id: `inq_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      name,
      email,
      focus,
      note,
      createdAtMs: Date.now(),
    };
    const existing = readWebsiteInquiries();
    writeWebsiteInquiries([record, ...existing]);

    res.status(201).json({
      inquiry: {
        id: record.id,
        name: record.name,
        focus: record.focus,
        createdAtMs: record.createdAtMs,
      },
    });
  });

  app.get('/api/website-inquiries', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!isAdminMember(member)) {
      res.status(403).json({ error: 'Only the platform administrator can view website inquiries.' });
      return;
    }
    res.json({ inquiries: readWebsiteInquiries() });
  });

  // ================= USER AD CREATION, WEEKLY ADS BILLING & SPONSORED FEED ADS =================
  type StoredAdFormat = 'portrait_9_16' | 'portrait_4_5' | 'square_1_1' | 'cover_16_9';
  type StoredAdTheme = 'obsidian_cyan' | 'gold_prestige' | 'emerald_live' | 'midnight_violet';
  type AdPlanId = '1_week' | '2_weeks' | '3_weeks' | '4_weeks';
  type AdBillingStatus = 'paid' | 'pending_payment' | 'preview_test';

  interface AdPlanConfig {
    id: AdPlanId;
    weeks: 1 | 2 | 3 | 4;
    days: 7 | 14 | 21 | 28;
    label: string;
    priceZar: number;
    priceCents: number;
    currency: 'ZAR';
    savingsLabel?: string;
  }

  const AD_BILLING_PLANS: AdPlanConfig[] = [
    {
      id: '1_week',
      weeks: 1,
      days: 7,
      label: '1 Week',
      priceZar: 150,
      priceCents: 15000,
      currency: 'ZAR',
    },
    {
      id: '2_weeks',
      weeks: 2,
      days: 14,
      label: '2 Weeks',
      priceZar: 250,
      priceCents: 25000,
      currency: 'ZAR',
      savingsLabel: 'Save R50',
    },
    {
      id: '3_weeks',
      weeks: 3,
      days: 21,
      label: '3 Weeks',
      priceZar: 350,
      priceCents: 35000,
      currency: 'ZAR',
      savingsLabel: 'Save R100',
    },
    {
      id: '4_weeks',
      weeks: 4,
      days: 28,
      label: '4 Weeks',
      priceZar: 420,
      priceCents: 42000,
      currency: 'ZAR',
      savingsLabel: 'Save R180',
    },
  ];

  const getAdPlanById = (rawPlanId: unknown): AdPlanConfig | null => {
    if (typeof rawPlanId !== 'string') return null;
    return AD_BILLING_PLANS.find((plan) => plan.id === rawPlanId) || null;
  };

  const FREE_ADS_PROMO_MODE = process.env.VIBELIFE_PAID_ADS_ENABLED !== 'true';
  const getConfiguredAdGateways = () => ({
    payfast: Boolean(process.env.PAYFAST_MERCHANT_ID && process.env.PAYFAST_MERCHANT_KEY),
    yoco: Boolean(process.env.YOCO_SECRET_KEY),
    stripe: Boolean(process.env.STRIPE_SECRET_KEY),
  });

  interface StoredAdRecord {
    id: string;
    ownerId: string;
    ownerName: string;
    ownerInitials: string;
    brandName: string;
    headline: string;
    body: string;
    ctaLabel: string;
    targetUrl: string;
    category: string;
    format: StoredAdFormat;
    theme: StoredAdTheme;
    imageData?: string;
    clicksCount: number;
    createdAtMs: number;
    planId?: AdPlanId;
    durationWeeks?: 1 | 2 | 3 | 4;
    priceZar?: number;
    billingStatus?: AdBillingStatus;
    visibility?: 'public' | 'pending' | 'private';
    expiresAtMs?: number;
    orderId?: string;
  }

  const readStoredAds = (): StoredAdRecord[] => {
    try {
      if (!fs.existsSync(ADS_DB_FILE)) return [];
      const raw = JSON.parse(fs.readFileSync(ADS_DB_FILE, 'utf8'));
      return Array.isArray(raw) ? (raw as StoredAdRecord[]) : [];
    } catch {
      return [];
    }
  };

  const writeStoredAds = (items: StoredAdRecord[]) => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${ADS_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items.slice(0, 120), null, 2), 'utf8');
      fs.renameSync(tmp, ADS_DB_FILE);
    } catch {
      // Ignore write error in read-only environments
    }
  };

  const sanitizeAdTargetUrl = (rawUrl: unknown): string => {
    if (typeof rawUrl !== 'string') return '/today';
    const trimmed = rawUrl.trim().slice(0, 320);
    if (!trimmed) return '/today';
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
      return '/today';
    } catch {
      return '/today';
    }
  };

  const sanitizeAdImageData = (rawImg: unknown): string | undefined => {
    if (typeof rawImg !== 'string') return undefined;
    const trimmed = rawImg.trim();
    if (!trimmed || trimmed.length > 520_000) return undefined;
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
      return trimmed;
    }
    return undefined;
  };

  const makeOwnerInitials = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'VB';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  };

  app.get('/api/ads', async (req: Request, res: Response) => {
    const now = Date.now();
    const member = await authenticateMemberRequest(req);
    const admin = isAdminMember(member);
    const ads = readStoredAds()
      .filter((ad) => {
        if (ad.expiresAtMs && ad.expiresAtMs <= now) return false;
        if (ad.billingStatus !== 'paid' || ad.visibility !== 'public') {
          return Boolean(member && (admin || ad.ownerId === member.uid));
        }
        return true;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ ads });
  });

  app.post('/api/ads', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin ad request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Log in or sign in to create and publish an ad.' });
      return;
    }
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Too many requests. Wait a few minutes and try again.' });
      return;
    }

    const plan =
      req.body?.planId !== undefined
        ? getAdPlanById(req.body.planId)
        : AD_BILLING_PLANS[0];
    if (!plan) {
      res.status(400).json({
        error: 'Select a valid promo duration: 1 Week, 2 Weeks, 3 Weeks, or 4 Weeks.',
      });
      return;
    }

    const brandName =
      typeof req.body?.brandName === 'string' && req.body.brandName.trim()
        ? req.body.brandName.trim().slice(0, 60)
        : member.displayName;
    const headline =
      typeof req.body?.headline === 'string' ? req.body.headline.trim().slice(0, 100) : '';
    const body =
      typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 320) : '';
    const ctaLabel =
      typeof req.body?.ctaLabel === 'string' && req.body.ctaLabel.trim()
        ? req.body.ctaLabel.trim().slice(0, 32)
        : 'Learn More';
    const category =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().slice(0, 40)
        : 'Live Event';
    const rawFormat = typeof req.body?.format === 'string' ? req.body.format : 'portrait_9_16';
    const format: StoredAdFormat =
      rawFormat === 'portrait_4_5' || rawFormat === 'square_1_1' || rawFormat === 'cover_16_9'
        ? rawFormat
        : 'portrait_9_16';
    const rawTheme = typeof req.body?.theme === 'string' ? req.body.theme : 'obsidian_cyan';
    const theme: StoredAdTheme =
      rawTheme === 'gold_prestige' || rawTheme === 'emerald_live' || rawTheme === 'midnight_violet'
        ? rawTheme
        : 'obsidian_cyan';
    const targetUrl = sanitizeAdTargetUrl(req.body?.targetUrl);
    const imageData = sanitizeAdImageData(req.body?.imageData);

    if (headline.length < 3) {
      res.status(400).json({ error: 'Please enter a promo headline (at least 3 characters).' });
      return;
    }
    if (body.length < 5) {
      res.status(400).json({ error: 'Please write short copy describing your offer or event.' });
      return;
    }

    const now = Date.now();
    // Never trust client-submitted billingStatus/priceZar; unpaid non-admin campaigns stay pending until backend payment webhook or admin approval
    const admin = isAdminMember(member);
    const serverBillingStatus: AdBillingStatus = admin ? 'paid' : 'pending_payment';
    const serverVisibility: 'public' | 'pending' = admin ? 'public' : 'pending';

    const ad: StoredAdRecord = {
      id: `ad_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      ownerId: member.uid,
      ownerName: member.displayName,
      ownerInitials: makeOwnerInitials(brandName || member.displayName),
      brandName,
      headline,
      body,
      ctaLabel,
      targetUrl,
      category,
      format,
      theme,
      ...(imageData ? { imageData } : {}),
      clicksCount: 0,
      createdAtMs: now,
      planId: plan.id,
      durationWeeks: plan.weeks,
      priceZar: plan.priceZar,
      billingStatus: serverBillingStatus,
      visibility: serverVisibility,
      expiresAtMs: now + plan.days * 86_400_000,
    };
    const existing = readStoredAds();
    writeStoredAds([ad, ...existing]);
    res.status(201).json({
      ad,
      plan,
    });
  });

  app.post('/api/ads/:id/approve', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!isAdminMember(member)) {
      res.status(403).json({ error: 'Only authorized administrators can confirm payment and activate ad campaigns.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      res.status(400).json({ error: 'Invalid ad ID.' });
      return;
    }
    const current = readStoredAds();
    const idx = current.findIndex((item) => item.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Ad not found.' });
      return;
    }
    const target = current[idx];
    const plan = getAdPlanById(target.planId || '1_week') || AD_BILLING_PLANS[0];
    const now = Date.now();
    const updated: StoredAdRecord = {
      ...target,
      billingStatus: 'paid',
      visibility: 'public',
      expiresAtMs: Math.max(target.expiresAtMs || 0, now + plan.days * 86_400_000),
    };
    current[idx] = updated;
    writeStoredAds(current);
    res.json({ ok: true, ad: updated });
  });

  const getVisitorRateKey = (req: Request): string => {
    const rawIp = Array.isArray(req.headers['x-forwarded-for'])
      ? req.headers['x-forwarded-for'][0]
      : req.headers['x-forwarded-for'] || req.ip || 'unknown';
    return String(rawIp).split(',')[0].trim() || 'unknown';
  };
  const adClickCooldownMap = new Map<string, number>();

  app.post('/api/ads/:id/click', (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      res.status(400).json({ error: 'Invalid ad ID.' });
      return;
    }
    const existing = readStoredAds();
    const targetAd = existing.find((item) => item.id === id);
    if (!targetAd) {
      res.status(404).json({ error: 'Ad not found.' });
      return;
    }
    if (targetAd.billingStatus !== 'paid' || targetAd.visibility !== 'public') {
      res.status(403).json({ error: 'Unpaid or unapproved ad campaigns cannot receive public clicks.' });
      return;
    }

    const now = Date.now();
    if (adClickCooldownMap.size > 2000) {
      for (const [k, exp] of adClickCooldownMap.entries()) {
        if (exp <= now) adClickCooldownMap.delete(k);
      }
    }
    const cooldownKey = `${getVisitorRateKey(req)}:${id}`;
    const blockedUntil = adClickCooldownMap.get(cooldownKey) || 0;
    if (blockedUntil > now) {
      res.json({ ad: targetAd, deduplicated: true });
      return;
    }
    adClickCooldownMap.set(cooldownKey, now + 60_000);

    let updatedAd: StoredAdRecord = targetAd;
    const next = existing.map((item) => {
      if (item.id !== id) return item;
      updatedAd = { ...item, clicksCount: (item.clicksCount || 0) + 1 };
      return updatedAd;
    });
    writeStoredAds(next);
    res.json({ ad: updatedAd });
  });

  app.delete('/api/ads/:id', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const current = readStoredAds();
    const target = current.find((item) => item.id === id);
    if (!target) {
      res.status(404).json({ error: 'Ad not found.' });
      return;
    }
    if (target.ownerId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'Only the ad creator or platform admin can delete this ad.' });
      return;
    }
    writeStoredAds(current.filter((item) => item.id !== id));
    res.json({ deletedId: id });
  });

  app.get('/api/ads-billing/config', (_req: Request, res: Response) => {
    res.json({
      disabled: FREE_ADS_PROMO_MODE,
      currency: 'ZAR',
      plans: FREE_ADS_PROMO_MODE
        ? AD_BILLING_PLANS.map((p) => ({ ...p, priceZar: 0, priceCents: 0 }))
        : AD_BILLING_PLANS,
      gateways: getConfiguredAdGateways(),
    });
  });

  app.post('/api/ads-billing/checkout', (_req: Request, res: Response) => {
    res.status(410).json({
      disabled: FREE_ADS_PROMO_MODE,
      error: FREE_ADS_PROMO_MODE
        ? 'Ads payments are currently turned off while our community grows — all promos are free.'
        : 'Configure a live payment gateway webhook before starting paid checkout.',
    });
  });

  app.get('/api/ads-billing/verify-payment', (_req: Request, res: Response) => {
    res.status(410).json({
      disabled: FREE_ADS_PROMO_MODE,
      ok: false,
      error: 'Payment verification requires an active configured gateway or administrator approval.',
    });
  });

  app.post(
    '/api/ads-billing/payfast-notify',
    express.urlencoded({ extended: false, limit: '64kb' }),
    (req: Request, res: Response) => {
    if (!process.env.PAYFAST_MERCHANT_ID) {
      res.status(410).send('PayFast merchant configuration not active');
      return;
    }
    // Verify PayFast ITN MD5 signature with optional passphrase before accepting payment notification
    const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, string>;
    const receivedSig = String(payload.signature || '').trim().toLowerCase();
    const adId = String(payload.m_payment_id || payload.custom_str1 || '').trim();
    const paymentStatus = String(payload.payment_status || '').trim().toUpperCase();
    const pairs = Object.keys(payload)
      .filter((k) => k !== 'signature' && payload[k] !== undefined && payload[k] !== '')
      .map((k) => `${k}=${encodeURIComponent(String(payload[k]).trim()).replace(/%20/g, '+')}`);
    const passphrase = process.env.PAYFAST_PASSPHRASE ? `&passphrase=${encodeURIComponent(process.env.PAYFAST_PASSPHRASE.trim()).replace(/%20/g, '+')}` : '';
    const computedSig = crypto
      .createHash('md5')
      .update(`${pairs.join('&')}${passphrase}`)
      .digest('hex')
      .toLowerCase();
    if (
      !receivedSig ||
      receivedSig.length !== computedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(computedSig), Buffer.from(receivedSig))
    ) {
      res.status(403).send('Invalid PayFast signature');
      return;
    }
    if (String(payload.merchant_id || '') !== process.env.PAYFAST_MERCHANT_ID) {
      res.status(403).send('Merchant mismatch');
      return;
    }
    if (paymentStatus === 'COMPLETE' && /^[a-zA-Z0-9_-]{1,128}$/.test(adId)) {
      const current = readStoredAds();
      const idx = current.findIndex((a) => a.id === adId);
      if (idx !== -1) {
        const plan = getAdPlanById(current[idx].planId || '1_week') || AD_BILLING_PLANS[0];
        const gross = Number(payload.amount_gross || 0);
        if (gross >= plan.priceZar) {
          current[idx] = {
            ...current[idx],
            billingStatus: 'paid',
            visibility: 'public',
            expiresAtMs: Math.max(current[idx].expiresAtMs || 0, Date.now() + plan.days * 86_400_000),
          };
          writeStoredAds(current);
        }
      }
    }
    res.status(200).send('OK');
  });

  app.get('/api/ads-billing/orders', (_req: Request, res: Response) => {
    res.json({
      disabled: FREE_ADS_PROMO_MODE,
      myOrders: [],
      myTotalCents: 0,
    });
  });

  app.post('/api/ads-billing/orders/:orderId/mark-paid', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!isAdminMember(member)) {
      res.status(403).json({ error: 'Clients cannot self-approve payments. Admin authentication is required.' });
      return;
    }
    res.status(410).json({
      disabled: FREE_ADS_PROMO_MODE,
      error: 'Use /api/ads/:id/approve as administrator or configure gateway webhooks.',
    });
  });

  // --- Read-Only Non-Destructive Legacy JSON -> Firestore Migration Inventory ---
  app.get('/api/admin/migration-plan', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!isAdminMember(member)) {
      res.status(403).json({ error: 'Administrator authentication required.' });
      return;
    }
    const readCount = (filePath: string, key?: string): number => {
      try {
        if (!fs.existsSync(filePath)) return 0;
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (Array.isArray(parsed)) return parsed.length;
        if (key && parsed && typeof parsed === 'object' && Array.isArray(parsed[key])) {
          return parsed[key].length;
        }
        return parsed && typeof parsed === 'object' ? Object.keys(parsed).length : 0;
      } catch {
        return 0;
      }
    };
    res.json({
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      readOnlyInventory: true,
      stores: {
        registeredUsers: readCount(USERS_DB_FILE),
        activeMemberSessions: readCount(SESSIONS_DB_FILE),
        ads: readCount(ADS_DB_FILE),
        directMessageThreads: readCount(DMS_DB_FILE, 'threads'),
        directMessageItems: readCount(DMS_DB_FILE, 'messages'),
        vibes: readCount(VIBES_DB_FILE),
        groups: readCount(GROUPS_DB_FILE),
        marketplaceItems: readCount(MARKET_DB_FILE),
        triviaScores: readCount(TRIVIA_SCORES_DB_FILE),
      },
      planDocument: 'MIGRATION_PLAN.md',
    });
  });

  // --- Free Platform Verification Badges & Free Live Cheers (100% Free Platform) ---
  const VERIFICATION_DB_FILE = path.join(DATA_DIR, 'verification.json');
  const LEGACY_MONETIZATION_DB_FILE = path.join(DATA_DIR, 'monetization.json');

  interface StoredVerificationState {
    verifiedUserIds: string[];
    verifiedPageIds: string[];
  }

  const readVerificationState = (): StoredVerificationState => {
    const sanitizeIds = (val: unknown): string[] =>
      Array.isArray(val)
        ? Array.from(
            new Set(
              val.filter(
                (id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
              )
            )
          )
        : [];
    try {
      const targetFile = fs.existsSync(VERIFICATION_DB_FILE)
        ? VERIFICATION_DB_FILE
        : fs.existsSync(LEGACY_MONETIZATION_DB_FILE)
          ? LEGACY_MONETIZATION_DB_FILE
          : null;
      if (!targetFile) return { verifiedUserIds: [], verifiedPageIds: [] };
      const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf8')) as Partial<StoredVerificationState>;
      return {
        verifiedUserIds: sanitizeIds(parsed.verifiedUserIds),
        verifiedPageIds: sanitizeIds(parsed.verifiedPageIds),
      };
    } catch {
      return { verifiedUserIds: [], verifiedPageIds: [] };
    }
  };

  const writeVerificationState = (state: StoredVerificationState): void => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${VERIFICATION_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(tmp, VERIFICATION_DB_FILE);
    } catch {
      // Ignore write error in read-only environments
    }
  };

  const FREE_CHEER_CATALOG = [
    { id: 'rose' as const, emoji: '🌹', name: 'Rose', accentHex: '#fb7185' },
    { id: 'crown' as const, emoji: '👑', name: 'Fire Crown', accentHex: '#f5c542' },
    { id: 'vip_mic' as const, emoji: '🎙️', name: 'VIP Mic', accentHex: '#00d2ff' },
    { id: 'diamond' as const, emoji: '💎', name: 'Diamond Stage', accentHex: '#38bdf8' },
    { id: 'trophy' as const, emoji: '🏆', name: 'Gold Trophy', accentHex: '#fbbf24' },
  ];

  app.get('/api/verification/config', (_req: Request, res: Response) => {
    const state = readVerificationState();
    res.json({
      verifiedUserIds: state.verifiedUserIds,
      verifiedPageIds: state.verifiedPageIds,
      giftCatalog: FREE_CHEER_CATALOG,
    });
  });

  app.post('/api/verification/claim', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Please sign in before claiming your free Verification Badge.' });
      return;
    }

    const targetType: 'user' | 'page' = req.body?.targetType === 'page' ? 'page' : 'user';
    const rawTargetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
    const targetId = targetType === 'user' && !rawTargetId ? member.uid : rawTargetId;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetId)) {
      res.status(400).json({ error: 'Invalid account or page identifier.' });
      return;
    }
    if (targetType === 'user' && targetId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'You can only verify your own user profile.' });
      return;
    }

    const state = readVerificationState();
    if (targetType === 'user') {
      if (!state.verifiedUserIds.includes(targetId)) {
        state.verifiedUserIds = [targetId, ...state.verifiedUserIds];
      }
    } else if (!state.verifiedPageIds.includes(targetId)) {
      state.verifiedPageIds = [targetId, ...state.verifiedPageIds];
    }
    writeVerificationState(state);

    res.json({
      ok: true,
      config: {
        verifiedUserIds: state.verifiedUserIds,
        verifiedPageIds: state.verifiedPageIds,
      },
    });
  });

  app.post('/api/verification/owner-manage', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!isAdminMember(member)) {
      res.status(403).json({ error: 'Only the platform owner can manage verification badges directly.' });
      return;
    }
    const targetType: 'user' | 'page' = req.body?.targetType === 'page' ? 'page' : 'user';
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
    const action: 'grant' | 'revoke' = req.body?.action === 'revoke' ? 'revoke' : 'grant';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetId)) {
      res.status(400).json({ error: 'Enter a valid User ID or Page ID.' });
      return;
    }

    const state = readVerificationState();
    if (action === 'grant') {
      if (targetType === 'user' && !state.verifiedUserIds.includes(targetId)) {
        state.verifiedUserIds = [targetId, ...state.verifiedUserIds];
      } else if (targetType === 'page' && !state.verifiedPageIds.includes(targetId)) {
        state.verifiedPageIds = [targetId, ...state.verifiedPageIds];
      }
    } else if (targetType === 'user') {
      state.verifiedUserIds = state.verifiedUserIds.filter((id) => id !== targetId);
    } else {
      state.verifiedPageIds = state.verifiedPageIds.filter((id) => id !== targetId);
    }
    writeVerificationState(state);

    res.json({
      ok: true,
      config: {
        verifiedUserIds: state.verifiedUserIds,
        verifiedPageIds: state.verifiedPageIds,
      },
    });
  });

  app.post('/api/live/cheer', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Please sign in to send a Live Cheer.' });
      return;
    }
    const cheerId = typeof req.body?.giftId === 'string' ? req.body.giftId : '';
    const cheerItem = FREE_CHEER_CATALOG.find((g) => g.id === cheerId);
    if (!cheerItem) {
      res.status(400).json({ error: 'Invalid Live Cheer selection.' });
      return;
    }
    const sessionId =
      typeof req.body?.sessionId === 'string'
        ? req.body.sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    if (!sessionId) {
      res.status(400).json({ error: 'Missing active live session ID.' });
      return;
    }
    const hostName =
      typeof req.body?.hostName === 'string' && req.body.hostName.trim()
        ? req.body.hostName.trim().slice(0, 80)
        : 'Live Host';

    const cheerEvent = {
      id: `cheer_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      sessionId,
      hostName,
      senderName: member.displayName,
      giftId: cheerItem.id,
      giftEmoji: cheerItem.emoji,
      giftName: cheerItem.name,
      paymentMode: 'free',
      createdAtMs: Date.now(),
    };

    if (broadcastRoomEvent) {
      broadcastRoomEvent(`live:${sessionId}`, {
        type: 'live:gift',
        gift: cheerEvent,
      });
    }

    res.status(201).json({ gift: cheerEvent });
  });

  // --- Vibes Vertical Videos, Video Upload (mp4/webm/mov), Groups, Marketplace, Follows & DMs ---
  const VIDEO_UPLOAD_DIR = path.resolve(DATA_DIR, 'video-uploads');
  const VIBES_DB_FILE = path.join(DATA_DIR, 'vibes.json');
  const VIBE_COMMENTS_DB_FILE = path.join(DATA_DIR, 'vibe-comments.json');
  const GROUPS_DB_FILE = path.join(DATA_DIR, 'groups.json');
  const GROUP_POSTS_DB_FILE = path.join(DATA_DIR, 'group-posts.json');
  const MARKET_DB_FILE = path.join(DATA_DIR, 'marketplace.json');
  const FOLLOWS_DB_FILE = path.join(DATA_DIR, 'follows.json');
  const DMS_DB_FILE = path.join(DATA_DIR, 'direct-messages.json');

  const LICENSED_SOUND_TRACKS = [
    {
      id: 'sound_amapiano_gold',
      title: 'Amapiano Gold Groove',
      artist: 'VibeLife Sound Lab',
      bpm: 112,
      durationSec: 30,
      licenseLabel: 'VibeLife Royalty-Free License',
      mood: 'Upbeat Dance',
      accentHex: '#f5c542',
      synthPreset: 'amapiano',
    },
    {
      id: 'sound_durban_sunset',
      title: 'Durban Sunset Afro-Pop',
      artist: 'KZN Beatmakers',
      bpm: 104,
      durationSec: 30,
      licenseLabel: 'VibeLife Royalty-Free License',
      mood: 'Warm Groove',
      accentHex: '#10b981',
      synthPreset: 'afropop',
    },
    {
      id: 'sound_midnight_lofi',
      title: 'Midnight Lo-Fi Chill',
      artist: 'uMhlathuze Studio',
      bpm: 86,
      durationSec: 30,
      licenseLabel: 'VibeLife Royalty-Free License',
      mood: 'Chill Focus',
      accentHex: '#00d2ff',
      synthPreset: 'lofi',
    },
    {
      id: 'sound_mzansi_acoustic',
      title: 'Mzansi Acoustic Strum',
      artist: 'Coastal Strings',
      bpm: 96,
      durationSec: 30,
      licenseLabel: 'VibeLife Royalty-Free License',
      mood: 'Feel-Good',
      accentHex: '#fbbf24',
      synthPreset: 'acoustic',
    },
    {
      id: 'sound_studio_trap',
      title: 'Studio Energy Trap',
      artist: 'VibeLife Creators',
      bpm: 128,
      durationSec: 30,
      licenseLabel: 'VibeLife Royalty-Free License',
      mood: 'High Energy',
      accentHex: '#ec4899',
      synthPreset: 'trap',
    },
  ];

  const readJsonArray = <T,>(filePath: string): T[] => {
    try {
      if (!fs.existsSync(filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  };

  const writeJsonFile = (filePath: string, payload: unknown): void => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch {
      // Ignore write error in read-only runtimes
    }
  };

  const cleanupOrphanVideoFiles = () => {
    try {
      if (!fs.existsSync(VIDEO_UPLOAD_DIR)) return;
      const referencedNames = new Set<string>();
      for (const v of readJsonArray<StoredVibeVideo>(VIBES_DB_FILE)) {
        if (typeof v?.videoUrl === 'string' && v.videoUrl.startsWith('/uploads/videos/')) {
          referencedNames.add(v.videoUrl.slice('/uploads/videos/'.length));
        }
      }
      const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
      for (const entry of fs.readdirSync(VIDEO_UPLOAD_DIR)) {
        if (referencedNames.has(entry)) continue;
        const resolved = path.resolve(VIDEO_UPLOAD_DIR, entry);
        if (!resolved.startsWith(VIDEO_UPLOAD_DIR + path.sep)) continue;
        try {
          const stat = fs.statSync(resolved);
          if (stat.isFile() && stat.mtimeMs < cutoffMs) {
            fs.unlinkSync(resolved);
          }
        } catch {
          // Ignore individual stat/unlink failure
        }
      }
    } catch {
      // Ignore cleanup failures
    }
  };

  app.post(
    '/api/vibes/upload',
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
      limit: '22mb',
    }),
    async (req: Request, res: Response) => {
      if (!isSafeMutationRequest(req)) {
        res.status(403).json({ error: 'Cross-origin request blocked.' });
        return;
      }
      if (!checkAuthRateLimit(req)) {
        res.status(429).json({ error: 'Too many uploads right now. Wait a moment.' });
        return;
      }
      const member = await authenticateMemberRequest(req);
      if (!member) {
        res.status(401).json({ error: 'Sign in to upload a video from your device.' });
        return;
      }
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 32 || buf.length > 22 * 1024 * 1024) {
        res.status(400).json({ error: 'Please select a valid video file under 20MB (.mp4, .webm, or .mov).' });
        return;
      }
      const rawMime = String(req.get('x-file-mime') || req.get('content-type') || '').toLowerCase();
      let ext: 'mp4' | 'webm' | 'mov' = 'mp4';
      if (rawMime.includes('webm')) ext = 'webm';
      else if (rawMime.includes('quicktime') || rawMime.includes('mov')) ext = 'mov';

      // Quick magic byte validation for mp4/mov ('ftyp' at offset 4) or webm (0x1A45DFA3)
      const isWebmSig = buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
      const isMp4Sig = buf.length > 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
      if (!isWebmSig && !isMp4Sig) {
        res.status(400).json({ error: 'Unsupported video container. Upload an MP4, WebM, or MOV video.' });
        return;
      }
      if (isWebmSig) ext = 'webm';

      cleanupOrphanVideoFiles();
      fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
      try {
        const files = fs.readdirSync(VIDEO_UPLOAD_DIR);
        if (files.length >= 250) {
          res.status(507).json({ error: 'Video storage quota reached. Please remove older uploads first.' });
          return;
        }
      } catch {
        // Ignore directory count check failure
      }
      const fileName = `vibe_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
      const resolvedPath = path.resolve(VIDEO_UPLOAD_DIR, fileName);
      if (!resolvedPath.startsWith(VIDEO_UPLOAD_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }
      fs.writeFileSync(resolvedPath, buf);
      res.status(201).json({ videoUrl: `/uploads/videos/${fileName}`, sizeBytes: buf.length });
    }
  );

  app.get('/uploads/videos/:fileName', (req: Request, res: Response) => {
    const fileName = String(req.params.fileName || '').trim();
    if (!/^[a-zA-Z0-9_-]+\.(mp4|webm|mov)$/.test(fileName)) {
      res.status(400).send('Invalid video file name');
      return;
    }
    const resolvedPath = path.resolve(VIDEO_UPLOAD_DIR, fileName);
    if (!resolvedPath.startsWith(VIDEO_UPLOAD_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).send('Video not found');
      return;
    }

    const stat = fs.statSync(resolvedPath);
    const total = stat.size;
    const ext = path.extname(fileName).toLowerCase();
    const contentType =
      ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=604800');

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      res.setHeader('Content-Type', contentType);
      fs.createReadStream(resolvedPath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    res.setHeader('Content-Type', contentType);
    fs.createReadStream(resolvedPath).pipe(res);
  });

  app.get('/api/vibes/sounds', (_req: Request, res: Response) => {
    res.json({ sounds: LICENSED_SOUND_TRACKS });
  });

  interface StoredVibeVideo {
    id: string;
    authorId: string;
    authorName: string;
    authorInitials: string;
    authorHandle?: string;
    verified: boolean;
    caption: string;
    hashtags: string[];
    category: string;
    challengeTag?: string;
    soundId: string;
    soundTitle: string;
    videoUrl?: string;
    accentFrom?: string;
    accentTo?: string;
    likesCount: number;
    likedByIds: string[];
    commentsCount: number;
    sharesCount: number;
    viewsCount: number;
    isTrending?: boolean;
    createdAtMs: number;
  }

  interface StoredVibeComment {
    id: string;
    videoId: string;
    authorId: string;
    authorName: string;
    authorInitials: string;
    text: string;
    createdAtMs: number;
  }

  app.get('/api/vibes', (_req: Request, res: Response) => {
    const items = readJsonArray<StoredVibeVideo>(VIBES_DB_FILE).sort(
      (a, b) => b.createdAtMs - a.createdAtMs
    );
    res.json({ vibes: items });
  });

  app.post('/api/vibes', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to publish a Vibe video.' });
      return;
    }
    const caption = String(req.body?.caption || '').trim().slice(0, 300);
    if (!caption) {
      res.status(400).json({ error: 'Add a caption or description for your Vibe.' });
      return;
    }
    const rawTags = Array.isArray(req.body?.hashtags) ? req.body.hashtags : [];
    const hashtags = rawTags
      .map((t: unknown) => String(t || '').trim().replace(/^#*/, '#').slice(0, 32))
      .filter((t: string) => t.length > 1)
      .slice(0, 8);

    const allowedCategories = ['Dance', 'Comedy', 'Music', 'Business', 'Tech', 'Community', 'Lifestyle'];
    const rawCategory = String(req.body?.category || 'Community').trim();
    const category = allowedCategories.includes(rawCategory) ? rawCategory : 'Community';
    const soundId = String(req.body?.soundId || 'sound_amapiano_gold').trim();
    const soundTrack =
      LICENSED_SOUND_TRACKS.find((s) => s.id === soundId) || LICENSED_SOUND_TRACKS[0];

    const rawVideoUrl = typeof req.body?.videoUrl === 'string' ? req.body.videoUrl.trim() : '';
    const videoUrl =
      /^\/uploads\/videos\/[a-zA-Z0-9_-]+\.(mp4|webm|mov)$/.test(rawVideoUrl)
        ? rawVideoUrl
        : undefined;

    const challengeTag =
      typeof req.body?.challengeTag === 'string' && req.body.challengeTag.trim()
        ? req.body.challengeTag.trim().slice(0, 40)
        : undefined;

    const vibe: StoredVibeVideo = {
      id: `vibe_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      authorId: member.uid,
      authorName: member.displayName,
      authorInitials: member.initials,
      authorHandle: member.displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'creator',
      verified: isAdminMember(member),
      caption,
      hashtags,
      category,
      ...(challengeTag ? { challengeTag } : {}),
      soundId: soundTrack.id,
      soundTitle: `${soundTrack.title} · ${soundTrack.artist}`,
      ...(videoUrl ? { videoUrl } : {}),
      accentFrom: '#122745',
      accentTo: '#070e1a',
      likesCount: 0,
      likedByIds: [],
      commentsCount: 0,
      sharesCount: 0,
      viewsCount: 1,
      isTrending: true,
      createdAtMs: Date.now(),
    };

    const existing = readJsonArray<StoredVibeVideo>(VIBES_DB_FILE);
    writeJsonFile(VIBES_DB_FILE, [vibe, ...existing].slice(0, 200));
    res.status(201).json({ vibe });
  });

  app.delete('/api/vibes/:id', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const vibeId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(vibeId)) {
      res.status(400).json({ error: 'Invalid Vibe ID.' });
      return;
    }
    const list = readJsonArray<StoredVibeVideo>(VIBES_DB_FILE);
    const target = list.find((v) => v.id === vibeId);
    if (!target) {
      res.status(404).json({ error: 'Vibe not found.' });
      return;
    }
    if (target.authorId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'You can only delete your own Vibe videos.' });
      return;
    }
    const remaining = list.filter((v) => v.id !== vibeId);
    writeJsonFile(VIBES_DB_FILE, remaining);
    const comments = readJsonArray<StoredVibeComment>(VIBE_COMMENTS_DB_FILE);
    writeJsonFile(
      VIBE_COMMENTS_DB_FILE,
      comments.filter((c) => c.videoId !== vibeId)
    );
    if (typeof target.videoUrl === 'string' && target.videoUrl.startsWith('/uploads/videos/')) {
      const fileName = target.videoUrl.slice('/uploads/videos/'.length);
      const stillReferenced = remaining.some((v) => v.videoUrl === target.videoUrl);
      if (!stillReferenced && /^[a-zA-Z0-9_-]+\.(mp4|webm|mov)$/.test(fileName)) {
        const resolved = path.resolve(VIDEO_UPLOAD_DIR, fileName);
        if (resolved.startsWith(VIDEO_UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
          try {
            fs.unlinkSync(resolved);
          } catch {
            // Ignore unlink error
          }
        }
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/vibes/:id/like', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to like Vibe videos.' });
      return;
    }
    const vibeId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(vibeId)) {
      res.status(400).json({ error: 'Invalid Vibe ID.' });
      return;
    }
    const list = readJsonArray<StoredVibeVideo>(VIBES_DB_FILE);
    const idx = list.findIndex((v) => v.id === vibeId);
    if (idx === -1) {
      res.status(404).json({ error: 'Vibe not found.' });
      return;
    }
    const current = list[idx];
    const hasLiked = current.likedByIds.includes(member.uid);
    const nextLikedBy = hasLiked
      ? current.likedByIds.filter((uid) => uid !== member.uid)
      : [...current.likedByIds, member.uid];
    const updated: StoredVibeVideo = {
      ...current,
      likedByIds: nextLikedBy,
      likesCount: Math.max(0, nextLikedBy.length),
    };
    list[idx] = updated;
    writeJsonFile(VIBES_DB_FILE, list);
    res.json({ vibe: updated, liked: !hasLiked });
  });

  const vibeViewCooldownMap = new Map<string, number>();

  app.post('/api/vibes/:id/view', (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const vibeId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(vibeId)) {
      res.status(400).json({ error: 'Invalid Vibe ID.' });
      return;
    }
    const list = readJsonArray<StoredVibeVideo>(VIBES_DB_FILE);
    const idx = list.findIndex((v) => v.id === vibeId);
    if (idx === -1) {
      res.status(404).json({ error: 'Vibe not found.' });
      return;
    }
    const now = Date.now();
    if (vibeViewCooldownMap.size > 2000) {
      for (const [k, exp] of vibeViewCooldownMap.entries()) {
        if (exp <= now) vibeViewCooldownMap.delete(k);
      }
    }
    const cooldownKey = `${getVisitorRateKey(req)}:${vibeId}`;
    const blockedUntil = vibeViewCooldownMap.get(cooldownKey) || 0;
    if (blockedUntil > now) {
      res.json({ viewsCount: list[idx].viewsCount || 0, deduplicated: true });
      return;
    }
    vibeViewCooldownMap.set(cooldownKey, now + 30_000);
    list[idx] = { ...list[idx], viewsCount: (list[idx].viewsCount || 0) + 1 };
    writeJsonFile(VIBES_DB_FILE, list);
    res.json({ viewsCount: list[idx].viewsCount });
  });

  app.get('/api/vibes/:id/comments', (req: Request, res: Response) => {
    const vibeId = String(req.params.id || '').trim();
    const comments = readJsonArray<StoredVibeComment>(VIBE_COMMENTS_DB_FILE)
      .filter((c) => c.videoId === vibeId)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    res.json({ comments });
  });

  app.post('/api/vibes/:id/comments', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to comment on Vibe videos.' });
      return;
    }
    const vibeId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(vibeId)) {
      res.status(400).json({ error: 'Invalid Vibe ID.' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 300);
    if (!text) {
      res.status(400).json({ error: 'Enter a comment before sending.' });
      return;
    }
    const vibes = readJsonArray<StoredVibeVideo>(VIBES_DB_FILE);
    const vIdx = vibes.findIndex((v) => v.id === vibeId);
    if (vIdx === -1) {
      res.status(404).json({ error: 'Vibe not found.' });
      return;
    }
    const comment: StoredVibeComment = {
      id: `vcmt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      videoId: vibeId,
      authorId: member.uid,
      authorName: member.displayName,
      authorInitials: member.initials,
      text,
      createdAtMs: Date.now(),
    };
    const existingComments = readJsonArray<StoredVibeComment>(VIBE_COMMENTS_DB_FILE);
    writeJsonFile(VIBE_COMMENTS_DB_FILE, [...existingComments, comment].slice(-1000));

    vibes[vIdx] = { ...vibes[vIdx], commentsCount: (vibes[vIdx].commentsCount || 0) + 1 };
    writeJsonFile(VIBES_DB_FILE, vibes);
    res.status(201).json({ comment });
  });

  // --- Community Groups & Group Posts ---
  interface StoredGroup {
    id: string;
    name: string;
    category: string;
    description: string;
    city?: string;
    ownerId: string;
    ownerName: string;
    memberIds: string[];
    membersCount: number;
    createdAtMs: number;
  }

  interface StoredGroupPost {
    id: string;
    groupId: string;
    authorId: string;
    authorName: string;
    authorInitials: string;
    text: string;
    createdAtMs: number;
  }

  app.get('/api/groups', (_req: Request, res: Response) => {
    const groups = readJsonArray<StoredGroup>(GROUPS_DB_FILE).sort(
      (a, b) => b.createdAtMs - a.createdAtMs
    );
    res.json({ groups });
  });

  app.post('/api/groups', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to create a community group.' });
      return;
    }
    const name = String(req.body?.name || '').trim().slice(0, 100);
    const category = String(req.body?.category || 'Community').trim().slice(0, 60);
    const description = String(req.body?.description || '').trim().slice(0, 400);
    const city = String(req.body?.city || '').trim().slice(0, 80);
    if (!name || !description) {
      res.status(400).json({ error: 'Group name and description are required.' });
      return;
    }
    const group: StoredGroup = {
      id: `grp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      name,
      category: category || 'Community',
      description,
      ...(city ? { city } : {}),
      ownerId: member.uid,
      ownerName: member.displayName,
      memberIds: [member.uid],
      membersCount: 1,
      createdAtMs: Date.now(),
    };
    const existing = readJsonArray<StoredGroup>(GROUPS_DB_FILE);
    writeJsonFile(GROUPS_DB_FILE, [group, ...existing].slice(0, 200));
    res.status(201).json({ group });
  });

  app.post('/api/groups/:id/join', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to join community groups.' });
      return;
    }
    const groupId = String(req.params.id || '').trim();
    const groups = readJsonArray<StoredGroup>(GROUPS_DB_FILE);
    const idx = groups.findIndex((g) => g.id === groupId);
    if (idx === -1) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    const current = groups[idx];
    const isMember = current.memberIds.includes(member.uid);
    const nextIds = isMember
      ? current.memberIds.filter((uid) => uid !== member.uid)
      : [...current.memberIds, member.uid];
    const updated: StoredGroup = {
      ...current,
      memberIds: nextIds,
      membersCount: Math.max(1, nextIds.length),
    };
    groups[idx] = updated;
    writeJsonFile(GROUPS_DB_FILE, groups);
    res.json({ group: updated, joined: !isMember });
  });

  app.get('/api/groups/:id/posts', (req: Request, res: Response) => {
    const groupId = String(req.params.id || '').trim();
    const posts = readJsonArray<StoredGroupPost>(GROUP_POSTS_DB_FILE)
      .filter((p) => p.groupId === groupId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    res.json({ posts });
  });

  app.post('/api/groups/:id/posts', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to post inside a group.' });
      return;
    }
    const groupId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(groupId)) {
      res.status(400).json({ error: 'Invalid group ID.' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 600);
    if (!text) {
      res.status(400).json({ error: 'Write something before posting to the group.' });
      return;
    }
    const groups = readJsonArray<StoredGroup>(GROUPS_DB_FILE);
    const targetGroup = groups.find((g) => g.id === groupId);
    if (!targetGroup) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (!targetGroup.memberIds.includes(member.uid) && !isAdminMember(member)) {
      res.status(403).json({ error: 'Join this group before posting inside it.' });
      return;
    }
    const post: StoredGroupPost = {
      id: `gpost_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      groupId,
      authorId: member.uid,
      authorName: member.displayName,
      authorInitials: member.initials,
      text,
      createdAtMs: Date.now(),
    };
    const all = readJsonArray<StoredGroupPost>(GROUP_POSTS_DB_FILE);
    writeJsonFile(GROUP_POSTS_DB_FILE, [post, ...all].slice(0, 1000));
    res.status(201).json({ post });
  });

  // --- Marketplace (Buy & Sell Products in ZAR) ---
  interface StoredMarketItem {
    id: string;
    sellerId: string;
    sellerName: string;
    sellerInitials: string;
    title: string;
    description: string;
    priceZar: number;
    category: string;
    condition: 'New' | 'Like New' | 'Good' | 'Service';
    city: string;
    imageData?: string;
    status: 'available' | 'sold';
    createdAtMs: number;
  }

  app.get('/api/marketplace', (_req: Request, res: Response) => {
    const items = readJsonArray<StoredMarketItem>(MARKET_DB_FILE).sort(
      (a, b) => b.createdAtMs - a.createdAtMs
    );
    res.json({ items });
  });

  app.post('/api/marketplace', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to list an item on VibeLife Marketplace.' });
      return;
    }
    const title = String(req.body?.title || '').trim().slice(0, 100);
    const description = String(req.body?.description || '').trim().slice(0, 500);
    const priceZar = Math.max(0, Math.round(Number(req.body?.priceZar || 0)));
    const category = String(req.body?.category || 'Electronics').trim().slice(0, 40);
    const rawCondition = String(req.body?.condition || 'New');
    const condition: StoredMarketItem['condition'] =
      rawCondition === 'Like New' || rawCondition === 'Good' || rawCondition === 'Service'
        ? rawCondition
        : 'New';
    const city = String(req.body?.city || 'South Africa').trim().slice(0, 80);
    const rawImg = typeof req.body?.imageData === 'string' ? req.body.imageData.trim() : '';
    if (rawImg) {
      if (!/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(rawImg)) {
        res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are allowed on Marketplace.' });
        return;
      }
      if (rawImg.length > 450000) {
        res.status(400).json({ error: 'Marketplace image must be 450KB or smaller.' });
        return;
      }
    }
    const imageData = rawImg || undefined;

    if (!title || !description) {
      res.status(400).json({ error: 'Title and description are required.' });
      return;
    }

    const item: StoredMarketItem = {
      id: `mkt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      sellerId: member.uid,
      sellerName: member.displayName,
      sellerInitials: member.initials,
      title,
      description,
      priceZar,
      category,
      condition,
      city,
      ...(imageData ? { imageData } : {}),
      status: 'available',
      createdAtMs: Date.now(),
    };
    const existing = readJsonArray<StoredMarketItem>(MARKET_DB_FILE);
    writeJsonFile(MARKET_DB_FILE, [item, ...existing].slice(0, 250));
    res.status(201).json({ item });
  });

  app.patch('/api/marketplace/:id', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const itemId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(itemId)) {
      res.status(400).json({ error: 'Invalid marketplace listing ID.' });
      return;
    }
    const list = readJsonArray<StoredMarketItem>(MARKET_DB_FILE);
    const idx = list.findIndex((i) => i.id === itemId);
    if (idx === -1) {
      res.status(404).json({ error: 'Marketplace listing not found.' });
      return;
    }
    if (list[idx].sellerId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'Only the seller can update this listing.' });
      return;
    }
    const nextStatus: 'available' | 'sold' =
      req.body?.status === 'sold' ? 'sold' : 'available';
    list[idx] = { ...list[idx], status: nextStatus };
    writeJsonFile(MARKET_DB_FILE, list);
    res.json({ item: list[idx] });
  });

  app.delete('/api/marketplace/:id', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const itemId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(itemId)) {
      res.status(400).json({ error: 'Invalid marketplace listing ID.' });
      return;
    }
    const list = readJsonArray<StoredMarketItem>(MARKET_DB_FILE);
    const target = list.find((i) => i.id === itemId);
    if (!target) {
      res.status(404).json({ error: 'Marketplace listing not found.' });
      return;
    }
    if (target.sellerId !== member.uid && !isAdminMember(member)) {
      res.status(403).json({ error: 'Only the seller can remove this listing.' });
      return;
    }
    writeJsonFile(
      MARKET_DB_FILE,
      list.filter((i) => i.id !== itemId)
    );
    res.json({ ok: true });
  });

  // --- Creator Follows (One-Way Follow Without Becoming Friends) ---
  const readFollowsMap = (): Record<string, string[]> => {
    try {
      if (!fs.existsSync(FOLLOWS_DB_FILE)) return {};
      const parsed = JSON.parse(fs.readFileSync(FOLLOWS_DB_FILE, 'utf8'));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  };

  app.get('/api/follows', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    const map = readFollowsMap();
    const followingIds = member ? map[member.uid] || [] : [];
    const followerCounts: Record<string, number> = {};
    for (const targets of Object.values(map)) {
      if (!Array.isArray(targets)) continue;
      for (const targetUid of targets) {
        followerCounts[targetUid] = (followerCounts[targetUid] || 0) + 1;
      }
    }
    res.json({ followingIds, followerCounts });
  });

  app.post('/api/follows/toggle', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to follow creators on VibeLife.' });
      return;
    }
    const targetId = String(req.body?.targetId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetId) || targetId === member.uid) {
      res.status(400).json({ error: 'Invalid creator profile ID.' });
      return;
    }
    const map = readFollowsMap();
    const current = Array.isArray(map[member.uid]) ? map[member.uid] : [];
    const isFollowing = current.includes(targetId);
    const next = isFollowing ? current.filter((id) => id !== targetId) : [...current, targetId];
    map[member.uid] = next;
    writeJsonFile(FOLLOWS_DB_FILE, map);
    res.json({ followingIds: next, isFollowing: !isFollowing });
  });

  // --- Private 1-on-1 & Group Messenger Direct Messages ---
  interface StoredDmData {
    threads: Array<{
      id: string;
      title: string;
      isGroup: boolean;
      participantIds: string[];
      participantNames: string[];
      lastMessageText: string;
      lastMessageAtMs: number;
      createdAtMs: number;
    }>;
    messages: Array<{
      id: string;
      threadId: string;
      senderId: string;
      senderName: string;
      senderInitials: string;
      text: string;
      createdAtMs: number;
    }>;
  }

  const readDmStore = (): StoredDmData => {
    try {
      if (!fs.existsSync(DMS_DB_FILE)) return { threads: [], messages: [] };
      const parsed = JSON.parse(fs.readFileSync(DMS_DB_FILE, 'utf8')) as Partial<StoredDmData>;
      return {
        threads: Array.isArray(parsed.threads) ? parsed.threads : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      };
    } catch {
      return { threads: [], messages: [] };
    }
  };

  app.get('/api/direct-messages', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.json({ threads: [], messagesByThread: {} });
      return;
    }
    const store = readDmStore();
    const myThreads = store.threads
      .filter((t) => t.participantIds.includes(member.uid))
      .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
    const allowedIds = new Set(myThreads.map((t) => t.id));
    const messagesByThread: Record<string, StoredDmData['messages']> = {};
    for (const msg of store.messages) {
      if (!allowedIds.has(msg.threadId)) continue;
      if (!messagesByThread[msg.threadId]) messagesByThread[msg.threadId] = [];
      messagesByThread[msg.threadId].push(msg);
    }
    res.json({ threads: myThreads, messagesByThread });
  });

  let lastDmBackupAtMs = 0;

  app.get('/api/direct-messages/migration-bundle', async (req: Request, res: Response) => {
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Authentication required to migrate private messages.' });
      return;
    }
    const store = readDmStore();
    const myThreads = store.threads
      .filter((t) => t.participantIds.includes(member.uid))
      .sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
    let backupCreated = false;
    if ((store.threads.length > 0 || store.messages.length > 0) && fs.existsSync(DMS_DB_FILE)) {
      const now = Date.now();
      if (now - lastDmBackupAtMs > 60_000) {
        try {
          const backupsDir = path.join(DATA_DIR, 'backups');
          fs.mkdirSync(backupsDir, { recursive: true });
          const backupFile = path.join(backupsDir, `direct-messages.backup-${now}.json`);
          fs.copyFileSync(DMS_DB_FILE, backupFile);
          lastDmBackupAtMs = now;
          backupCreated = true;
        } catch {
          // Ignore backup write error in read-only runtimes
        }
      }
    }
    const allowedIds = new Set(myThreads.map((t) => t.id));
    const messagesByThread: Record<string, StoredDmData['messages']> = {};
    for (const msg of store.messages) {
      if (!allowedIds.has(msg.threadId)) continue;
      if (!messagesByThread[msg.threadId]) messagesByThread[msg.threadId] = [];
      messagesByThread[msg.threadId].push(msg);
    }
    res.json({ threads: myThreads, messagesByThread, backupCreated });
  });

  app.post('/api/direct-messages/threads', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to start a private message.' });
      return;
    }
    const targetIdsRaw = Array.isArray(req.body?.participantIds) ? req.body.participantIds : [];
    const targetNamesRaw = Array.isArray(req.body?.participantNames) ? req.body.participantNames : [];
    const cleanTargetIds = targetIdsRaw
      .map((id: unknown) => String(id || '').trim())
      .filter((id: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(id) && id !== member.uid);
    if (cleanTargetIds.length === 0) {
      res.status(400).json({ error: 'Select at least one person to message.' });
      return;
    }
    const participantIds = Array.from(new Set([member.uid, ...cleanTargetIds])).slice(0, 20);
    const isGroup = Boolean(req.body?.isGroup) || participantIds.length > 2;
    const title = String(req.body?.title || targetNamesRaw.join(', ') || 'Direct Chat').trim().slice(0, 80);

    const store = readDmStore();
    if (!isGroup && participantIds.length === 2) {
      const existing = store.threads.find(
        (t) =>
          !t.isGroup &&
          t.participantIds.length === 2 &&
          participantIds.every((pid) => t.participantIds.includes(pid))
      );
      if (existing) {
        res.json({ thread: existing });
        return;
      }
    }

    const thread = {
      id: `dm_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      title,
      isGroup,
      participantIds,
      participantNames: [member.displayName, ...targetNamesRaw.map((n: unknown) => String(n || '').slice(0, 60))],
      lastMessageText: 'Conversation started',
      lastMessageAtMs: Date.now(),
      createdAtMs: Date.now(),
    };
    store.threads = [thread, ...store.threads];
    writeJsonFile(DMS_DB_FILE, store);
    res.status(201).json({ thread });
  });

  app.post('/api/direct-messages', async (req: Request, res: Response) => {
    if (!isSafeMutationRequest(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    const member = await authenticateMemberRequest(req);
    if (!member) {
      res.status(401).json({ error: 'Sign in to send private messages.' });
      return;
    }
    const threadId = String(req.body?.threadId || '').trim();
    const text = String(req.body?.text || '').trim().slice(0, 1000);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(threadId) || !text) {
      res.status(400).json({ error: 'Valid conversation ID and message text are required.' });
      return;
    }
    const store = readDmStore();
    const tIdx = store.threads.findIndex(
      (t) => t.id === threadId && t.participantIds.includes(member.uid)
    );
    if (tIdx === -1) {
      res.status(404).json({ error: 'Conversation thread not found.' });
      return;
    }
    const message = {
      id: `dmsg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      threadId,
      senderId: member.uid,
      senderName: member.displayName,
      senderInitials: member.initials,
      text,
      createdAtMs: Date.now(),
    };
    store.messages = [...store.messages, message].slice(-2000);
    store.threads[tIdx] = {
      ...store.threads[tIdx],
      lastMessageText: text,
      lastMessageAtMs: message.createdAtMs,
    };
    writeJsonFile(DMS_DB_FILE, store);
    res.status(201).json({ message, thread: store.threads[tIdx] });
  });

  const httpServer = http.createServer(app);

  // Real-time WebRTC signaling & live burst reactions at /ws/live
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const rooms = new Map<string, Map<string, RoomPeer>>();

  const checkFirestoreHomecellMember = async (
    homecellId: string,
    uid: string,
    rawToken: string
  ): Promise<{ isMember: boolean; isStaff: boolean }> => {
    if (!homecellId || !uid || !rawToken) return { isMember: false, isStaff: false };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const memberUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        FIREBASE_PROJECT_ID
      )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/homecells/${encodeURIComponent(
        homecellId
      )}/members/${encodeURIComponent(uid)}`;
      const res = await fetch(memberUrl, {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${rawToken}` },
      });
      if (!res.ok) return { isMember: false, isStaff: false };
      const payload = (await res.json()) as {
        fields?: Record<string, { stringValue?: string }>;
      };
      const memberRole = payload.fields?.role?.stringValue || 'member';
      const isStaff =
        memberRole === 'owner' || memberRole === 'leader' || memberRole === 'moderator';
      return { isMember: true, isStaff };
    } catch {
      return { isMember: false, isStaff: false };
    } finally {
      clearTimeout(timer);
    }
  };

  const verifyRoomWsAccess = async (
    roomKey: string,
    member: AuthenticatedMember | null,
    rawToken: string | null | undefined
  ): Promise<
    | { allowed: true; hostId: string; isGuestOpenToday: boolean; isHomecellStaff?: boolean }
    | { allowed: false; type: 'auth:required' | 'room:forbidden'; error: string }
  > => {
    const parsedKey = /^(video|live):([a-zA-Z0-9_-]{1,128})$/.exec(roomKey);
    if (!parsedKey) {
      return { allowed: false, type: 'room:forbidden', error: 'Invalid room identifier.' };
    }
    const kind = parsedKey[1] as 'video' | 'live';
    const targetId = parsedKey[2];

    if (!member) {
      if (kind === 'video' && targetId === SPECIAL_TODAY_ROOM_ID && isSpecialTodayActive()) {
        return { allowed: true, hostId: 'vibelife_today_host', isGuestOpenToday: true };
      }
      return {
        allowed: false,
        type: 'auth:required',
        error: 'Please log in with a verified account to enter this live room.',
      };
    }

    if (kind === 'video') {
      const localRoom = guestRooms.get(targetId);
      if (localRoom) {
        if (localRoom.status !== 'active') {
          return { allowed: false, type: 'room:forbidden', error: 'This video room has ended.' };
        }
        if (
          localRoom.visibility === 'private' &&
          localRoom.hostId !== member.uid &&
          localRoom.calleeId !== member.uid &&
          !isAdminMember(member)
        ) {
          return {
            allowed: false,
            type: 'room:forbidden',
            error: 'Private video call is restricted to authorized call participants.',
          };
        }
        return { allowed: true, hostId: localRoom.hostId, isGuestOpenToday: false };
      }

      if (member.provider === 'google' && rawToken) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
          const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            FIREBASE_PROJECT_ID
          )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/video_rooms/${encodeURIComponent(
            targetId
          )}`;
          const docRes = await fetch(docUrl, {
            signal: controller.signal,
            headers: { Authorization: `Bearer ${rawToken}` },
          });
          if (docRes.ok) {
            const payload = (await docRes.json()) as {
              fields?: Record<string, { stringValue?: string }>;
            };
            const fields = payload.fields || {};
            const status = fields.status?.stringValue || 'active';
            const visibility = fields.visibility?.stringValue || 'public';
            const hostId = fields.hostId?.stringValue || '';
            const calleeId = fields.calleeId?.stringValue || '';
            const homecellId = fields.homecellId?.stringValue || '';
            if (status !== 'active') {
              return { allowed: false, type: 'room:forbidden', error: 'This video room has ended.' };
            }
            let hcAccess = { isMember: false, isStaff: false };
            if (homecellId && /^[a-zA-Z0-9_-]{1,128}$/.test(homecellId)) {
              hcAccess = await checkFirestoreHomecellMember(homecellId, member.uid, rawToken);
            }
            if (
              visibility === 'private' &&
              hostId !== member.uid &&
              calleeId !== member.uid &&
              !hcAccess.isMember &&
              !isAdminMember(member)
            ) {
              return {
                allowed: false,
                type: 'room:forbidden',
                error: 'Private video call is restricted to authorized call participants or Homecell members.',
              };
            }
            return {
              allowed: true,
              hostId,
              isGuestOpenToday: false,
              isHomecellStaff: hcAccess.isStaff || hostId === member.uid || isAdminMember(member),
            };
          }
        } catch {
          // Fall through to forbidden
        } finally {
          clearTimeout(timer);
        }
      }

      return {
        allowed: false,
        type: 'room:forbidden',
        error: 'Video room not found or access denied.',
      };
    }

    // kind === 'live'
    const localLive = guestLiveSessions.get(targetId);
    if (localLive) {
      if (localLive.status !== 'live') {
        return { allowed: false, type: 'room:forbidden', error: 'This live broadcast has ended.' };
      }
      return { allowed: true, hostId: localLive.hostId, isGuestOpenToday: false };
    }

    if (member.provider === 'google' && rawToken) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          FIREBASE_PROJECT_ID
        )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/live_sessions/${encodeURIComponent(
          targetId
        )}`;
        const docRes = await fetch(docUrl, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${rawToken}` },
        });
        if (docRes.ok) {
          const payload = (await docRes.json()) as {
            fields?: Record<string, { stringValue?: string }>;
          };
          const fields = payload.fields || {};
          const status = fields.status?.stringValue || 'live';
          const visibility = fields.visibility?.stringValue || 'public';
          const hostId = fields.hostId?.stringValue || '';
          const homecellId = fields.homecellId?.stringValue || '';
          if (status !== 'live') {
            return { allowed: false, type: 'room:forbidden', error: 'This live broadcast has ended.' };
          }
          let hcAccess = { isMember: false, isStaff: false };
          if (homecellId && /^[a-zA-Z0-9_-]{1,128}$/.test(homecellId)) {
            hcAccess = await checkFirestoreHomecellMember(homecellId, member.uid, rawToken);
          }
          if (
            visibility === 'private' &&
            hostId !== member.uid &&
            !hcAccess.isMember &&
            !isAdminMember(member)
          ) {
            return {
              allowed: false,
              type: 'room:forbidden',
              error: 'This private Homecell live session is restricted to Homecell members.',
            };
          }
          return {
            allowed: true,
            hostId,
            isGuestOpenToday: false,
            isHomecellStaff: hcAccess.isStaff || hostId === member.uid || isAdminMember(member),
          };
        }
      } catch {
        // Fall through to forbidden
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      allowed: false,
      type: 'room:forbidden',
      error: 'Live broadcast not found or access denied.',
    };
  };

  broadcastRoomEvent = (roomKey: string, payload: Record<string, unknown>) => {
    const room = rooms.get(roomKey);
    if (!room) return;
    const serialized = JSON.stringify(payload);
    for (const p of room.values()) {
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(serialized);
      }
    }
  };

  dropRoomPeers = (roomKey: string) => {
    rooms.delete(roomKey);
    roomStageRequests.delete(roomKey);
    roomHostIds.delete(roomKey);
    roomModeratorIds.delete(roomKey);
    roomApprovedSpeakers.delete(roomKey);
  };

  checkRoomModeratorPermission = async (
    roomId: string,
    member: AuthenticatedMember,
    rawToken: string | null | undefined
  ): Promise<boolean> => {
    if (isAdminMember(member)) return true;
    const videoAccess = await verifyRoomWsAccess(`video:${roomId}`, member, rawToken);
    if (videoAccess.allowed && (videoAccess.hostId === member.uid || videoAccess.isHomecellStaff)) {
      return true;
    }
    const liveAccess = await verifyRoomWsAccess(`live:${roomId}`, member, rawToken);
    if (liveAccess.allowed && (liveAccess.hostId === member.uid || liveAccess.isHomecellStaff)) {
      return true;
    }
    return false;
  };

  const syncGuestRoomCount = (roomKey: string, roomMap?: Map<string, RoomPeer>) => {
    if (roomKey.startsWith('video:')) {
      const roomId = roomKey.slice('video:'.length);
      const rec = guestRooms.get(roomId);
      if (rec && rec.status === 'active') {
        rec.participantCount = Math.max(1, roomMap?.size || 1);
      }
    } else if (roomKey.startsWith('live:')) {
      const sessionId = roomKey.slice('live:'.length);
      const live = guestLiveSessions.get(sessionId);
      if (live && live.status === 'live' && roomMap) {
        let stageCount = 0;
        let specCount = 0;
        for (const p of roomMap.values()) {
          if (p.role === 'host' || p.role === 'participant') stageCount += 1;
          else specCount += 1;
        }
        live.participantCount = Math.max(1, stageCount);
        live.spectatorCount = specCount;
      }
    }
  };

  const broadcastStageRequests = (roomKey: string) => {
    const room = rooms.get(roomKey);
    if (!room) return;
    const reqMap = roomStageRequests.get(roomKey);
    const list = reqMap ? Array.from(reqMap.values()) : [];
    const payload = JSON.stringify({ type: 'stage:requests', requests: list });
    for (const p of room.values()) {
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(payload);
      }
    }
  };

  const removePeerFromRoom = (peer: RoomPeer | null) => {
    if (!peer) return;
    if (peer.guestTimer) {
      clearTimeout(peer.guestTimer);
      peer.guestTimer = undefined;
    }
    const room = rooms.get(peer.roomKey);
    if (!room) return;
    room.delete(peer.peerId);
    const reqMap = roomStageRequests.get(peer.roomKey);
    if (reqMap && reqMap.delete(peer.userId)) {
      broadcastStageRequests(peer.roomKey);
    }
    for (const other of room.values()) {
      if (other.ws.readyState === WebSocket.OPEN) {
        other.ws.send(JSON.stringify({ type: 'peer:left', peerId: peer.peerId }));
      }
    }
    syncGuestRoomCount(peer.roomKey, room);
    if (room.size === 0) {
      rooms.delete(peer.roomKey);
      roomStageRequests.delete(peer.roomKey);
      roomHostIds.delete(peer.roomKey);
      roomModeratorIds.delete(peer.roomKey);
      roomApprovedSpeakers.delete(peer.roomKey);
    }
  };

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    let activePeer: RoomPeer | null = null;
    const cookieHeader = String(req.headers.cookie || '');
    let cookieMemberToken: string | null = null;
    if (cookieHeader) {
      for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx <= 0) continue;
        if (part.slice(0, idx).trim() === MEMBER_SESSION_COOKIE) {
          try {
            cookieMemberToken = decodeURIComponent(part.slice(idx + 1).trim());
          } catch {
            cookieMemberToken = part.slice(idx + 1).trim();
          }
          break;
        }
      }
    }

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
          return;
        }

        if (msg.type === 'room:join' && typeof msg.roomKey === 'string' && typeof msg.peerId === 'string') {
          const roomKey = msg.roomKey.slice(0, 140);
          const peerId = msg.peerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
          if (!peerId) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'room:forbidden', error: 'Invalid peer identifier.' }));
            }
            return;
          }
          const authToken =
            typeof msg.authToken === 'string' && msg.authToken.trim()
              ? msg.authToken.trim()
              : cookieMemberToken;
          const verifiedMember = await resolveAuthenticatedMemberFromToken(authToken);
          const access = await verifyRoomWsAccess(roomKey, verifiedMember, authToken);

          if (!access.allowed) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: access.type,
                  error: access.error,
                })
              );
            }
            return;
          }

          if (activePeer) {
            removePeerFromRoom(activePeer);
          }
          let room = rooms.get(roomKey);
          if (!room) {
            room = new Map();
            rooms.set(roomKey, room);
          }
          if (access.hostId) {
            roomHostIds.set(roomKey, access.hostId);
          }
          if (verifiedMember && access.isHomecellStaff) {
            let modSet = roomModeratorIds.get(roomKey);
            if (!modSet) {
              modSet = new Set();
              roomModeratorIds.set(roomKey, modSet);
            }
            modSet.add(verifiedMember.uid);
          }
          const resolvedHostId = roomHostIds.get(roomKey) || access.hostId;
          const approvedSet = roomApprovedSpeakers.get(roomKey);

          const nowMs = Date.now();
          const guestDisplayName =
            typeof msg.displayName === 'string' && msg.displayName.trim()
              ? msg.displayName.trim().replace(/[\r\n\t]/g, ' ').slice(0, 48)
              : 'Mobile Guest';

          const serverAssignedRole = (() => {
            if (!verifiedMember) return 'participant';
            if (resolvedHostId && verifiedMember.uid === resolvedHostId) return 'host';
            if (roomKey.startsWith('video:')) return 'participant';
            return approvedSet?.has(verifiedMember.uid) ? 'participant' : 'spectator';
          })();

          activePeer = verifiedMember
            ? {
                ws,
                roomKey,
                peerId,
                userId: verifiedMember.uid,
                displayName: verifiedMember.displayName,
                role: serverAssignedRole,
                camOn: serverAssignedRole === 'spectator' ? false : Boolean(msg.camOn),
                micOn: serverAssignedRole === 'spectator' ? false : Boolean(msg.micOn),
                isScreenSharing: serverAssignedRole === 'spectator' ? false : Boolean(msg.isScreenSharing),
                playingMusicTitle:
                  typeof msg.playingMusicTitle === 'string' && msg.playingMusicTitle.trim()
                    ? msg.playingMusicTitle.trim().slice(0, 80)
                    : null,
              }
            : {
                ws,
                roomKey,
                peerId,
                userId: `guest_${peerId.slice(0, 32)}`,
                displayName: guestDisplayName,
                role: 'participant',
                camOn: Boolean(msg.camOn),
                micOn: Boolean(msg.micOn),
                isScreenSharing: Boolean(msg.isScreenSharing),
                playingMusicTitle: null,
                isGuest: true,
                guestJoinedAtMs: nowMs,
                guestExpiresAtMs: nowMs + SPECIAL_GUEST_PASS_MS,
              };

          if (activePeer.isGuest && typeof activePeer.guestExpiresAtMs === 'number') {
            const guestPeerRef = activePeer;
            const expiresAtMs = activePeer.guestExpiresAtMs;
            const remainingMs = Math.max(1000, expiresAtMs - Date.now());
            ws.send(
              JSON.stringify({
                type: 'guest:pass',
                expiresAtMs,
                remainingMs,
                freeMinutes: 45,
                endsAtMs: SPECIAL_TODAY_END_MS,
              })
            );
            guestPeerRef.guestTimer = setTimeout(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'guest:expired',
                    error:
                      'Your 45-minute free guest connection for today has ended. Log in or register free to continue.',
                  })
                );
              }
              removePeerFromRoom(guestPeerRef);
              if (activePeer === guestPeerRef) {
                activePeer = null;
              }
              try {
                ws.close();
              } catch {
                // Ignore close error
              }
            }, remainingMs);
          }

          const existingPeers = Array.from(room.values()).map((p) => ({
            peerId: p.peerId,
            userId: p.userId,
            displayName: p.displayName,
            role: p.role,
            camOn: p.camOn,
            micOn: p.micOn,
            isScreenSharing: p.isScreenSharing,
            playingMusicTitle: p.playingMusicTitle ?? null,
          }));
          ws.send(JSON.stringify({ type: 'room:peers', peers: existingPeers }));
          const history = roomChatHistory.get(roomKey);
          if (history && history.length > 0) {
            ws.send(JSON.stringify({ type: 'room:chat-history', messages: history }));
          }
          const stageReqs = roomStageRequests.get(roomKey);
          if (stageReqs && stageReqs.size > 0) {
            ws.send(
              JSON.stringify({
                type: 'stage:requests',
                requests: Array.from(stageReqs.values()),
              })
            );
          }

          room.set(peerId, activePeer);
          syncGuestRoomCount(roomKey, room);

          for (const other of room.values()) {
            if (other.peerId !== peerId && other.ws.readyState === WebSocket.OPEN) {
              other.ws.send(
                JSON.stringify({
                  type: 'peer:joined',
                  peer: {
                    peerId: activePeer.peerId,
                    userId: activePeer.userId,
                    displayName: activePeer.displayName,
                    role: activePeer.role,
                    camOn: activePeer.camOn,
                    micOn: activePeer.micOn,
                    isScreenSharing: activePeer.isScreenSharing,
                    playingMusicTitle: activePeer.playingMusicTitle ?? null,
                  },
                })
              );
            }
          }
          return;
        }

        if (!activePeer) return;
        if (
          activePeer.isGuest &&
          (!isSpecialTodayActive() ||
            (activePeer.guestExpiresAtMs && Date.now() > activePeer.guestExpiresAtMs))
        ) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'guest:expired',
                error:
                  'Today’s 45-minute open guest access has expired. Log in or register free to continue.',
              })
            );
          }
          removePeerFromRoom(activePeer);
          activePeer = null;
          return;
        }
        const room = rooms.get(activePeer.roomKey);
        if (!room) return;
        const currentRoomHostId = roomHostIds.get(activePeer.roomKey) || '';

        if (msg.type === 'room:leave') {
          removePeerFromRoom(activePeer);
          activePeer = null;
          return;
        }

        if (msg.type === 'peer:update') {
          if (typeof msg.role === 'string') {
            const requestedRole = msg.role.slice(0, 24);
            const isHostPeer = Boolean(currentRoomHostId && activePeer.userId === currentRoomHostId);
            if (isHostPeer && requestedRole === 'host') {
              activePeer.role = 'host';
            } else if (activePeer.roomKey.startsWith('video:')) {
              if (requestedRole === 'participant') activePeer.role = 'participant';
            } else if (activePeer.roomKey.startsWith('live:')) {
              if (requestedRole === 'spectator' || requestedRole === 'requested') {
                activePeer.role = requestedRole;
                if (requestedRole === 'spectator') {
                  roomApprovedSpeakers.get(activePeer.roomKey)?.delete(activePeer.userId);
                }
              } else if (
                requestedRole === 'participant' &&
                roomApprovedSpeakers.get(activePeer.roomKey)?.has(activePeer.userId)
              ) {
                activePeer.role = 'participant';
              }
            }
          }
          if (activePeer.isGuest && typeof msg.displayName === 'string' && msg.displayName.trim()) {
            activePeer.displayName = msg.displayName.trim().replace(/[\r\n\t]/g, ' ').slice(0, 48);
          }
          const canBroadcastMedia = activePeer.role === 'host' || activePeer.role === 'participant';
          if (canBroadcastMedia) {
            if (typeof msg.camOn === 'boolean') activePeer.camOn = msg.camOn;
            if (typeof msg.micOn === 'boolean') activePeer.micOn = msg.micOn;
            if (typeof msg.isScreenSharing === 'boolean') activePeer.isScreenSharing = msg.isScreenSharing;
          } else {
            activePeer.camOn = false;
            activePeer.micOn = false;
            activePeer.isScreenSharing = false;
          }
          if (msg.playingMusicTitle === null) {
            activePeer.playingMusicTitle = null;
          } else if (typeof msg.playingMusicTitle === 'string') {
            activePeer.playingMusicTitle = msg.playingMusicTitle.trim().slice(0, 80) || null;
          }
          syncGuestRoomCount(activePeer.roomKey, room);
          for (const other of room.values()) {
            if (other.peerId !== activePeer.peerId && other.ws.readyState === WebSocket.OPEN) {
              other.ws.send(
                JSON.stringify({
                  type: 'peer:updated',
                  peer: {
                    peerId: activePeer.peerId,
                    userId: activePeer.userId,
                    displayName: activePeer.displayName,
                    role: activePeer.role,
                    camOn: activePeer.camOn,
                    micOn: activePeer.micOn,
                    isScreenSharing: activePeer.isScreenSharing,
                    playingMusicTitle: activePeer.playingMusicTitle ?? null,
                  },
                })
              );
            }
          }
          return;
        }

        if (msg.type === 'stage:request') {
          let reqMap = roomStageRequests.get(activePeer.roomKey);
          if (!reqMap) {
            reqMap = new Map();
            roomStageRequests.set(activePeer.roomKey, reqMap);
          }
          reqMap.set(activePeer.userId, {
            userId: activePeer.userId,
            peerId: activePeer.peerId,
            displayName: activePeer.displayName,
            requestedAtMs: Date.now(),
          });
          broadcastStageRequests(activePeer.roomKey);
          return;
        }

        if (msg.type === 'stage:cancel') {
          const reqMap = roomStageRequests.get(activePeer.roomKey);
          if (reqMap && reqMap.delete(activePeer.userId)) {
            broadcastStageRequests(activePeer.roomKey);
          }
          return;
        }

        const isStaffCaller =
          activePeer.role === 'host' ||
          Boolean(currentRoomHostId && activePeer.userId === currentRoomHostId) ||
          Boolean(roomModeratorIds.get(activePeer.roomKey)?.has(activePeer.userId));

        if (msg.type === 'host:mute-peer' && typeof msg.targetUserId === 'string') {
          const targetUserId = msg.targetUserId.slice(0, 128);
          if (!isStaffCaller) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'room:forbidden',
                  error: 'Only the host or moderator can mute participants.',
                })
              );
            }
            return;
          }
          if (currentRoomHostId && targetUserId === currentRoomHostId && activePeer.userId !== currentRoomHostId) {
            return;
          }
          for (const targetPeer of room.values()) {
            if (targetPeer.userId !== targetUserId) continue;
            targetPeer.micOn = false;
            if (targetPeer.ws.readyState === WebSocket.OPEN) {
              targetPeer.ws.send(
                JSON.stringify({
                  type: 'host:muted',
                  byName: activePeer.displayName,
                })
              );
            }
            for (const recipient of room.values()) {
              if (recipient.peerId !== targetPeer.peerId && recipient.ws.readyState === WebSocket.OPEN) {
                recipient.ws.send(
                  JSON.stringify({
                    type: 'peer:updated',
                    peer: {
                      peerId: targetPeer.peerId,
                      userId: targetPeer.userId,
                      displayName: targetPeer.displayName,
                      role: targetPeer.role,
                      camOn: targetPeer.camOn,
                      micOn: false,
                      isScreenSharing: targetPeer.isScreenSharing,
                      playingMusicTitle: targetPeer.playingMusicTitle ?? null,
                    },
                  })
                );
              }
            }
          }
          return;
        }

        if (msg.type === 'host:kick-peer' && typeof msg.targetUserId === 'string') {
          const targetUserId = msg.targetUserId.slice(0, 128);
          if (!isStaffCaller) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'room:forbidden',
                  error: 'Only the host or moderator can remove participants.',
                })
              );
            }
            return;
          }
          if (
            targetUserId === activePeer.userId ||
            (currentRoomHostId && targetUserId === currentRoomHostId)
          ) {
            return;
          }
          roomApprovedSpeakers.get(activePeer.roomKey)?.delete(targetUserId);
          roomStageRequests.get(activePeer.roomKey)?.delete(targetUserId);
          broadcastStageRequests(activePeer.roomKey);
          const targets = Array.from(room.values()).filter((p) => p.userId === targetUserId);
          for (const targetPeer of targets) {
            if (targetPeer.ws.readyState === WebSocket.OPEN) {
              targetPeer.ws.send(
                JSON.stringify({
                  type: 'host:kicked',
                  error: 'You were removed from this session by the host or moderator.',
                })
              );
            }
            removePeerFromRoom(targetPeer);
            try {
              targetPeer.ws.close();
            } catch {
              // Ignore close error
            }
          }
          return;
        }

        if (
          (msg.type === 'stage:approve' || msg.type === 'stage:decline' || msg.type === 'stage:stepdown') &&
          typeof msg.targetUserId === 'string'
        ) {
          const targetUserId = msg.targetUserId.slice(0, 128);
          if (msg.type === 'stage:approve' || msg.type === 'stage:decline') {
            if (!isStaffCaller) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'room:forbidden',
                    error: 'Only the broadcast host or moderator can approve or decline stage requests.',
                  })
                );
              }
              return;
            }
          } else if (msg.type === 'stage:stepdown') {
            if (!isStaffCaller && targetUserId !== activePeer.userId) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'room:forbidden',
                    error: 'Only the host or moderator can remove another participant from stage.',
                  })
                );
              }
              return;
            }
          }

          if (msg.type === 'stage:approve') {
            let speakerSet = roomApprovedSpeakers.get(activePeer.roomKey);
            if (!speakerSet) {
              speakerSet = new Set();
              roomApprovedSpeakers.set(activePeer.roomKey, speakerSet);
            }
            speakerSet.add(targetUserId);
          } else if (msg.type === 'stage:stepdown') {
            roomApprovedSpeakers.get(activePeer.roomKey)?.delete(targetUserId);
          }

          const reqMap = roomStageRequests.get(activePeer.roomKey);
          if (reqMap) {
            reqMap.delete(targetUserId);
            broadcastStageRequests(activePeer.roomKey);
          }
          const decision =
            msg.type === 'stage:approve'
              ? 'approved'
              : msg.type === 'stage:stepdown'
                ? 'stepdown'
                : 'declined';
          for (const peer of room.values()) {
            if (peer.userId === targetUserId) {
              if (msg.type === 'stage:approve' && peer.role !== 'host') {
                peer.role = 'participant';
              } else if (msg.type === 'stage:stepdown' && peer.role !== 'host') {
                peer.role = 'spectator';
                peer.camOn = false;
                peer.micOn = false;
              }
              if (peer.ws.readyState === WebSocket.OPEN) {
                peer.ws.send(
                  JSON.stringify({
                    type: 'stage:decision',
                    decision,
                    targetUserId,
                  })
                );
              }
            }
          }
          syncGuestRoomCount(activePeer.roomKey, room);
          return;
        }

        if (
          (msg.type === 'webrtc:offer' || msg.type === 'webrtc:answer' || msg.type === 'webrtc:ice') &&
          typeof msg.targetPeerId === 'string'
        ) {
          const target = room.get(msg.targetPeerId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            const forwardPayload: Record<string, unknown> = {
              type: msg.type,
              targetPeerId: msg.targetPeerId,
              fromPeerId: activePeer.peerId,
            };
            if (msg.type === 'webrtc:ice' && 'candidate' in msg) {
              forwardPayload.candidate = msg.candidate;
            } else if ((msg.type === 'webrtc:offer' || msg.type === 'webrtc:answer') && 'sdp' in msg) {
              forwardPayload.sdp = msg.sdp;
            }
            target.ws.send(JSON.stringify(forwardPayload));
          }
          return;
        }

        if (msg.type === 'room:chat' && typeof msg.text === 'string') {
          const cleanText = msg.text.trim().slice(0, 400);
          if (!cleanText) return;
          const roomId = activePeer.roomKey.replace(/^(video|live):/, '');
          const derivedRole: WsRoomChatMessage['senderRole'] =
            activePeer.role === 'host'
              ? 'host'
              : activePeer.role === 'participant'
                ? 'participant'
                : 'spectator';
          const chatMessage: WsRoomChatMessage = {
            id:
              typeof msg.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(msg.id)
                ? msg.id
                : `wsmsg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            roomId,
            senderId: activePeer.userId,
            senderName: activePeer.displayName,
            senderRole: derivedRole,
            text: cleanText,
            createdAtMs: Date.now(),
          };
          const prevHistory = roomChatHistory.get(activePeer.roomKey) || [];
          roomChatHistory.set(activePeer.roomKey, [...prevHistory.slice(-99), chatMessage]);

          for (const other of room.values()) {
            if (other.peerId !== activePeer.peerId && other.ws.readyState === WebSocket.OPEN) {
              other.ws.send(
                JSON.stringify({
                  type: 'room:chat',
                  message: chatMessage,
                })
              );
            }
          }
          return;
        }

        if (msg.type === 'live:reaction' && typeof msg.emoji === 'string') {
          for (const other of room.values()) {
            if (other.peerId !== activePeer.peerId && other.ws.readyState === WebSocket.OPEN) {
              other.ws.send(
                JSON.stringify({
                  type: 'live:reaction',
                  emoji: msg.emoji.slice(0, 12),
                  senderName: activePeer.displayName,
                })
              );
            }
          }
        }
      } catch {
        // Ignore malformed WebSocket messages
      }
    });

    ws.on('close', () => {
      removePeerFromRoom(activePeer);
      activePeer = null;
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '';
    if (reqUrl === '/ws/live' || reqUrl.startsWith('/ws/live?')) {
      const originHeader = Array.isArray(req.headers.origin)
        ? req.headers.origin[0]
        : req.headers.origin || '';
      if (originHeader) {
        const directHost = Array.isArray(req.headers.host)
          ? req.headers.host[0]
          : req.headers.host || '';
        const forwardedHost = Array.isArray(req.headers['x-forwarded-host'])
          ? req.headers['x-forwarded-host'][0]
          : req.headers['x-forwarded-host'] || '';
        const originAllowed = isAllowedRequestHostMatch(originHeader, directHost, forwardedHost);
        if (!originAllowed) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  // Serve VibeLife icon explicitly for /favicon.ico across browsers & internet crawlers
  app.get('/favicon.ico', (_req: Request, res: Response) => {
    const iconPng = path.resolve(__dirname, 'public/pwa-192x192.png');
    if (fs.existsSync(iconPng)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(iconPng);
      return;
    }
    res.status(204).end();
  });

  if (!isProduction) {
    const { VIBELIFE_WEB_MANIFEST } = await import('./vite.config');
    app.get('/manifest.webmanifest', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.type('application/manifest+json').send(JSON.stringify(VIBELIFE_WEB_MANIFEST, null, 2));
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const applyNoStoreHeaders = (res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (
            baseName === 'index.html' ||
            baseName === 'sw.js' ||
            baseName === 'registerSW.js' ||
            baseName === 'manifest.webmanifest' ||
            baseName.startsWith('workbox-')
          ) {
            applyNoStoreHeaders(res);
            return;
          }
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
            return;
          }
          res.setHeader('Cache-Control', 'public, max-age=300');
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      if (req.path.startsWith('/assets/')) {
        res.status(404).type('text/plain').send('Asset not found');
        return;
      }
      applyNoStoreHeaders(res);
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Vibe server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
