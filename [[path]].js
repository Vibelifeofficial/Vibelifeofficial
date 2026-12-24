/**
 * Cloudflare Pages API Proxy Function (/api/*)
 *
 * REQUIRED CLOUDFLARE CONFIGURATION:
 *   Set the `BACKEND_ORIGIN` environment variable (binding) in your
 *   Cloudflare Pages project settings (Settings -> Environment variables)
 *   for Production and/or Preview environments.
 *
 *   - Must be an exact HTTPS origin pointing to the Node/Express server
 *     running `server.ts` (for example: `https://api.example.com`).
 *   - Must NOT include a path, query string, fragment, wildcard, or
 *     user credentials.
 *   - Must NOT be set to the same hostname as this Cloudflare Pages site
 *     (self-proxy loops are explicitly rejected with HTTP 508).
 *
 * OPTIONAL CLOUDFLARE CONFIGURATION:
 *   - `ALLOWED_ORIGINS`: comma-separated list of additional approved HTTPS
 *     origins for CORS/OPTIONS validation (aligned with `server.ts`).
 *
 * WEBSOCKET NOTE (/ws/live):
 *   This function proxies HTTP `/api/*` requests only and does NOT proxy
 *   WebSocket upgrades to `/ws/live` (used by `wsLiveUrl()` in
 *   `src/lib/apiBase.ts`). Live WebSockets must connect directly to the
 *   Node/Express backend origin via `VITE_API_BASE_URL` or be routed
 *   through a separate WebSocket-capable service.
 */

const DEFAULT_APPROVED_ORIGINS = [
  'https://vibelife-life.sibusisozungou.workers.dev',
  'https://vibelife-46522.firebaseapp.com',
];

const ALLOWED_METHODS = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

const ALLOWED_METHODS_HEADER = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_CORS_HEADERS = 'Content-Type, Authorization, X-Meta-Session, X-File-Mime';
const UPSTREAM_TIMEOUT_MS = 15_000;
const MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

const UNTRUSTED_FORWARDING_HEADERS = new Set([
  'host',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
  'true-client-ip',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
]);

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const SAFE_IP_REGEX = /^[0-9a-fA-F:.]{3,45}$/;

function isLocalHostname(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function parseStrictHttpsOrigin(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.includes('*') ||
    trimmed.includes('?') ||
    trimmed.includes('#') ||
    trimmed.includes('\\') ||
    /\s/.test(trimmed)
  ) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.pathname !== '/' && parsed.pathname !== '') return null;
  if (parsed.search || parsed.hash) return null;
  if (!parsed.hostname || parsed.origin === 'null') return null;

  return parsed;
}

function buildAllowedOrigins(env) {
  const allowed = new Set();
  for (const origin of DEFAULT_APPROVED_ORIGINS) {
    const parsed = parseStrictHttpsOrigin(origin);
    if (parsed) allowed.add(parsed.origin);
  }
  const rawList = env && typeof env.ALLOWED_ORIGINS === 'string'
    ? env.ALLOWED_ORIGINS
    : '';
  if (rawList) {
    for (const entry of rawList.split(',')) {
      const parsed = parseStrictHttpsOrigin(entry);
      if (parsed) allowed.add(parsed.origin);
    }
  }
  return allowed;
}

function applySecurityHeaders(headers) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', 'no-store');
}

function jsonError(status, message, extraHeaders) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
  });
  applySecurityHeaders(headers);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers,
  });
}

function isOriginApproved(originHeader, incomingUrl, allowedOrigins) {
  const parsed = parseStrictHttpsOrigin(originHeader);
  if (!parsed) return null;
  if (
    incomingUrl.protocol === 'https:' &&
    parsed.origin === incomingUrl.origin
  ) {
    return parsed.origin;
  }
  if (allowedOrigins.has(parsed.origin)) {
    return parsed.origin;
  }
  return null;
}

function isValidApiPath(pathname) {
  if (pathname !== '/api' && !pathname.startsWith('/api/')) {
    return false;
  }
  if (pathname.includes('\\') || CONTROL_CHAR_REGEX.test(pathname)) {
    return false;
  }
  const segments = pathname.split('/');
  for (const segment of segments) {
    if (segment === '..' || segment === '.') return false;
    try {
      const decoded = decodeURIComponent(segment);
      if (
        decoded === '..' ||
        decoded === '.' ||
        decoded.includes('\\') ||
        decoded.includes('/') ||
        CONTROL_CHAR_REGEX.test(decoded)
      ) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function collectConnectionTokens(headers) {
  const tokens = new Set();
  const connectionValue = headers.get('connection');
  if (!connectionValue) return tokens;
  for (const part of connectionValue.split(',')) {
    const token = part.trim().toLowerCase();
    if (token) tokens.add(token);
  }
  return tokens;
}

function buildSanitizedRequestHeaders(
  incomingHeaders,
  incomingUrl,
  incomingProto,
  allowedOrigins
) {
  const connectionTokens = collectConnectionTokens(incomingHeaders);
  const outgoing = new Headers();

  for (const [key, value] of incomingHeaders.entries()) {
    const lower = key.toLowerCase();
    if (
      HOP_BY_HOP_HEADERS.has(lower) ||
      UNTRUSTED_FORWARDING_HEADERS.has(lower) ||
      connectionTokens.has(lower)
    ) {
      continue;
    }
    outgoing.set(key, value);
  }

  // Forward only Cloudflare's verified client IP to preserve server.ts rate limiting.
  const cfClientIp = (incomingHeaders.get('cf-connecting-ip') || '').trim();
  if (cfClientIp && SAFE_IP_REGEX.test(cfClientIp)) {
    outgoing.set('x-forwarded-for', cfClientIp);
    outgoing.set('x-real-ip', cfClientIp);
  }

  // Forward the verified incoming protocol so server.ts issues Secure cookies correctly.
  outgoing.set('x-forwarded-proto', incomingProto);

  // Only forward x-forwarded-host for approved HTTPS origins so untrusted proxy
  // deployments cannot impersonate server.ts's expectedHost CSRF check.
  if (incomingProto === 'https' && allowedOrigins.has(incomingUrl.origin)) {
    outgoing.set('x-forwarded-host', incomingUrl.host);
  }

  return outgoing;
}

async function readBodyWithLimit(request, maxBytes) {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (!/^\d+$/.test(trimmed)) {
      return { errorStatus: 400, errorMessage: 'Invalid Content-Length header.' };
    }
    const declaredLength = Number(trimmed);
    if (!Number.isSafeInteger(declaredLength) || declaredLength > maxBytes) {
      return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
    }
  }

  if (!request.body) {
    return { body: undefined };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore cancel errors after rejecting oversized payload.
        }
        return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
      }
      chunks.push(value);
    }
  } catch {
    return { errorStatus: 400, errorMessage: 'Invalid request body.' };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore lock release errors.
    }
  }

  if (totalBytes === 0) {
    return { body: undefined };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body: merged };
}

function isAllowedRedirectLocation(
  locationValue,
  incomingUrl,
  backendUrl,
  allowedOrigins
) {
  if (typeof locationValue !== 'string') return false;
  const trimmed = locationValue.trim();
  if (!trimmed || trimmed.includes('\\') || CONTROL_CHAR_REGEX.test(trimmed)) {
    return false;
  }
  // Allow single-slash relative redirects on the same host (reject protocol-relative "//").
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (
    parsed.origin === incomingUrl.origin ||
    parsed.origin === backendUrl.origin ||
    allowedOrigins.has(parsed.origin)
  ) {
    return true;
  }
  return false;
}

function buildSanitizedResponseHeaders(upstreamHeaders) {
  const connectionTokens = collectConnectionTokens(upstreamHeaders);
  const responseHeaders = new Headers();

  for (const [key, value] of upstreamHeaders.entries()) {
    const lower = key.toLowerCase();
    if (
      (lower !== 'content-length' && HOP_BY_HOP_HEADERS.has(lower)) ||
      connectionTokens.has(lower)
    ) {
      continue;
    }
    responseHeaders.append(key, value);
  }

  applySecurityHeaders(responseHeaders);
  return responseHeaders;
}

export async function onRequest(context) {
  const request = context?.request;
  if (!request || typeof request.url !== 'string') {
    return jsonError(400, 'Invalid request.');
  }

  let incomingUrl;
  try {
    incomingUrl = new URL(request.url);
  } catch {
    return jsonError(400, 'Invalid request URL.');
  }

  const incomingProto = incomingUrl.protocol.replace(':', '').toLowerCase();
  if (incomingProto !== 'https' && !isLocalHostname(incomingUrl.hostname)) {
    return jsonError(400, 'HTTPS is required.');
  }

  const method = String(request.method || '').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    return jsonError(405, 'Method not allowed.', {
      Allow: ALLOWED_METHODS_HEADER,
    });
  }

  if (!isValidApiPath(incomingUrl.pathname)) {
    const status =
      incomingUrl.pathname !== '/api' && !incomingUrl.pathname.startsWith('/api/')
        ? 404
        : 400;
    return jsonError(status, 'Invalid API path.');
  }

  const env = context?.env || {};
  const allowedOrigins = buildAllowedOrigins(env);
  const rawOrigin = request.headers.get('origin');
  let approvedOrigin = null;

  if (rawOrigin) {
    approvedOrigin = isOriginApproved(rawOrigin, incomingUrl, allowedOrigins);
    if (!approvedOrigin) {
      return jsonError(403, 'Origin not allowed.');
    }
  }

  // Handle CORS preflight safely without invoking the upstream backend.
  if (method === 'OPTIONS') {
    const preflightHeaders = new Headers();
    if (approvedOrigin) {
      preflightHeaders.set('Access-Control-Allow-Origin', approvedOrigin);
      preflightHeaders.set('Vary', 'Origin');
      preflightHeaders.set('Access-Control-Allow-Credentials', 'true');
      preflightHeaders.set('Access-Control-Allow-Headers', ALLOWED_CORS_HEADERS);
      preflightHeaders.set('Access-Control-Allow-Methods', ALLOWED_METHODS_HEADER);
      preflightHeaders.set('Access-Control-Max-Age', '600');
    }
    applySecurityHeaders(preflightHeaders);
    return new Response(null, { status: 204, headers: preflightHeaders });
  }

  const backendUrl = parseStrictHttpsOrigin(env.BACKEND_ORIGIN);
  if (!backendUrl) {
    return jsonError(503, 'API backend is not configured.');
  }

  if (
    backendUrl.hostname.toLowerCase() === incomingUrl.hostname.toLowerCase() ||
    backendUrl.host.toLowerCase() === incomingUrl.host.toLowerCase()
  ) {
    return jsonError(508, 'API proxy loop detected.');
  }

  const targetUrl = `${backendUrl.origin}${incomingUrl.pathname}${incomingUrl.search}`;
  const outgoingHeaders = buildSanitizedRequestHeaders(
    request.headers,
    incomingUrl,
    incomingProto,
    allowedOrigins
  );

  const init = {
    method,
    headers: outgoingHeaders,
    redirect: 'manual',
  };

  if (method !== 'GET' && method !== 'HEAD') {
    const bodyResult = await readBodyWithLimit(request, MAX_REQUEST_BODY_BYTES);
    if (bodyResult.errorStatus) {
      return jsonError(bodyResult.errorStatus, bodyResult.errorMessage);
    }
    if (bodyResult.body !== undefined) {
      init.body = bodyResult.body;
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  init.signal = controller.signal;

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(targetUrl, init);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return jsonError(504, 'Upstream API request timed out.');
    }
    return jsonError(502, 'Upstream API request failed.');
  } finally {
    clearTimeout(timeoutId);
  }

  if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
    const location = upstreamResponse.headers.get('location');
    if (
      location &&
      !isAllowedRedirectLocation(location, incomingUrl, backendUrl, allowedOrigins)
    ) {
      return jsonError(502, 'Upstream returned an unexpected redirect.');
    }
  }

  const responseHeaders = buildSanitizedResponseHeaders(upstreamResponse.headers);
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}
