import { getPublicAppOrigin } from './apiBase';

export const SPECIAL_TODAY_ROOM_ID = 'vibelife-today';
export const SPECIAL_GUEST_PASS_MS = 45 * 60 * 1000; // 45 minutes

function parseWindowBound(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? ms : null;
}

const metaEnv =
  (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

// Disabled by default unless explicitly configured via VITE_SPECIAL_TODAY_START_ISO / END_ISO
export const SPECIAL_TODAY_START_MS =
  parseWindowBound(metaEnv.VITE_SPECIAL_TODAY_START_ISO) ?? 0;
export const SPECIAL_TODAY_END_MS =
  parseWindowBound(metaEnv.VITE_SPECIAL_TODAY_END_ISO) ?? 0;

export function isSpecialTodayWindow(nowMs = Date.now()): boolean {
  if (SPECIAL_TODAY_START_MS <= 0 || SPECIAL_TODAY_END_MS <= SPECIAL_TODAY_START_MS) {
    return false;
  }
  return nowMs >= SPECIAL_TODAY_START_MS && nowMs <= SPECIAL_TODAY_END_MS;
}

export function getSpecialTodayUrl(origin?: string): string {
  const base = origin || getPublicAppOrigin();
  return base ? `${base}/today` : '/today';
}
