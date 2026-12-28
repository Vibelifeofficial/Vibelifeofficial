export const PRIMARY_WEBSITE_ORIGIN =
  'https://vibelife-life.sibusisozungou.workers.dev';

export const PRIMARY_WEBSITE_APP_URL = `${PRIMARY_WEBSITE_ORIGIN}/app/`;

function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function readMetaEnv(): Record<string, string | boolean | undefined> {
  const metaEnv = (
    import.meta as { env?: Record<string, string | boolean | undefined> }
  ).env;
  if (metaEnv) return metaEnv;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

function isDevelopmentMode(
  env: Record<string, string | boolean | undefined>
): boolean {
  return (
    env.DEV === true ||
    env.DEV === 'true' ||
    env.MODE === 'development' ||
    env.NODE_ENV === 'development'
  );
}

function parseStrictApiOrigin(
  raw: string | undefined,
  allowDevHttp: boolean
): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.includes('*') ||
    trimmed.includes('?') ||
    trimmed.includes('#') ||
    trimmed.includes('\\')
  ) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }

  if (parsed.username || parsed.password) return '';
  if (parsed.pathname !== '/' && parsed.pathname !== '') return '';
  if (parsed.search || parsed.hash) return '';
  if (!parsed.hostname || parsed.origin === 'null') return '';

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === 'https:') {
    return parsed.origin;
  }
  if (
    protocol === 'http:' &&
    allowDevHttp &&
    isLocalHostname(parsed.hostname)
  ) {
    return parsed.origin;
  }
  return '';
}

function resolveConfiguredApiOrigin(): string {
  const env = readMetaEnv();
  const raw =
    typeof env.VITE_API_BASE_URL === 'string'
      ? env.VITE_API_BASE_URL
      : undefined;
  return parseStrictApiOrigin(raw, isDevelopmentMode(env));
}

export const CLOUD_RUN_ORIGIN = resolveConfiguredApiOrigin();

export function getPublicAppOrigin(): string {
  if (typeof window === 'undefined') return PRIMARY_WEBSITE_ORIGIN;
  const host = window.location.hostname.toLowerCase();
  if (isLocalHostname(host) || host.startsWith('ais-dev-')) {
    return PRIMARY_WEBSITE_ORIGIN;
  }
  return window.location.origin;
}

export function getBackendBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  if (!CLOUD_RUN_ORIGIN || CLOUD_RUN_ORIGIN === window.location.origin) {
    return '';
  }
  return CLOUD_RUN_ORIGIN;
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getBackendBaseUrl()}${normalized}`;
}

export function wsLiveUrl(): string {
  if (typeof window === 'undefined') return '/ws/live';
  const base = getBackendBaseUrl();
  if (!base) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/live`;
  }
  return `${base.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:')}/ws/live`;
}

export function isSafeHttpUrl(raw: string | undefined | null): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

