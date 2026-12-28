import type { SocialPlatformId } from '../types/vibe';

export const SOCIAL_PLATFORMS_STORAGE_KEY = 'vibelife_social_platforms_v1';

export const VIBELIFE_SLOGAN_TEXT =
  'VibeLife — Real-time social feeds, group video rooms, private calls & live broadcasts with your circle. Free on web and mobile!';

export const DEFAULT_ENABLED_PLATFORMS: SocialPlatformId[] = [
  'facebook',
  'instagram',
  'whatsapp',
  'x',
  'linkedin',
  'telegram',
  'threads',
];

export interface SocialPlatformMeta {
  id: SocialPlatformId;
  label: string;
  shortLabel: string;
  description: string;
  activeClass: string;
  buttonClass: string;
}

export const SOCIAL_PLATFORM_CATALOG: SocialPlatformMeta[] = [
  {
    id: 'facebook',
    label: 'Facebook',
    shortLabel: 'Facebook',
    description: '1-Tap Facebook Share & Auto-Post to Facebook Page (when linked)',
    activeClass: 'bg-[#1877F2]/20 border-[#1877F2]/65 text-[#7cc0ff]',
    buttonClass: 'bg-[#1877F2] text-white hover:opacity-90',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    shortLabel: 'Instagram',
    description: 'Auto-Post to linked IG Business or Share Photo/Caption to Instagram app',
    activeClass: 'bg-pink-500/20 border-pink-500/60 text-pink-200',
    buttonClass: 'bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af] text-white hover:opacity-90',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    shortLabel: 'WhatsApp',
    description: 'Cross-post your update & VibeLife link straight to WhatsApp chats or Status',
    activeClass: 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300',
    buttonClass: 'bg-[#25D366] text-[#050811] hover:opacity-90',
  },
  {
    id: 'x',
    label: 'X (Twitter)',
    shortLabel: 'X / Twitter',
    description: 'Publish post text and VibeLife link directly to X',
    activeClass: 'bg-sky-500/20 border-sky-400/60 text-sky-200',
    buttonClass: 'bg-[#111827] border border-[#2d3748] text-white hover:border-[#00d2ff]',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    shortLabel: 'LinkedIn',
    description: 'Share your post link card to your LinkedIn feed',
    activeClass: 'bg-blue-600/20 border-blue-500/60 text-blue-200',
    buttonClass: 'bg-[#0A66C2] text-white hover:opacity-90',
  },
  {
    id: 'telegram',
    label: 'Telegram',
    shortLabel: 'Telegram',
    description: 'Forward post & VibeLife invite link to Telegram channels or contacts',
    activeClass: 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200',
    buttonClass: 'bg-[#229ED9] text-white hover:opacity-90',
  },
  {
    id: 'threads',
    label: 'Threads',
    shortLabel: 'Threads',
    description: 'Cross-post your text & VibeLife link to Meta Threads',
    activeClass: 'bg-purple-500/20 border-purple-400/60 text-purple-200',
    buttonClass: 'bg-[#1b1f2d] border border-purple-400/40 text-purple-100 hover:border-purple-300',
  },
];

export function normalizeSocialPlatforms(input: unknown): SocialPlatformId[] {
  if (!Array.isArray(input)) return DEFAULT_ENABLED_PLATFORMS;
  const validIds = new Set<SocialPlatformId>(SOCIAL_PLATFORM_CATALOG.map((p) => p.id));
  const filtered = input.filter(
    (item): item is SocialPlatformId =>
      typeof item === 'string' && validIds.has(item as SocialPlatformId)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : DEFAULT_ENABLED_PLATFORMS;
}

export function readSavedSocialPlatforms(): SocialPlatformId[] {
  if (typeof window === 'undefined') return DEFAULT_ENABLED_PLATFORMS;
  try {
    const raw = window.localStorage.getItem(SOCIAL_PLATFORMS_STORAGE_KEY);
    if (!raw) return DEFAULT_ENABLED_PLATFORMS;
    return normalizeSocialPlatforms(JSON.parse(raw));
  } catch {
    return DEFAULT_ENABLED_PLATFORMS;
  }
}

export function saveSocialPlatforms(platforms: SocialPlatformId[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      SOCIAL_PLATFORMS_STORAGE_KEY,
      JSON.stringify(normalizeSocialPlatforms(platforms))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function buildSocialShareCaption(
  rawText: string,
  shareUrl: string,
  includeLink: boolean
): string {
  const cleanText = rawText.trim();
  if (!includeLink) {
    return cleanText || `Check this out on VibeLife: ${shareUrl}`;
  }
  if (!cleanText) {
    return `Check this out on VibeLife — join our community: ${shareUrl}`;
  }
  if (cleanText.includes(shareUrl)) {
    return cleanText;
  }
  return `${cleanText}\n\nJoin VibeLife: ${shareUrl}`;
}

export function isSafeShareUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function truncateCaptionPreservingUrl(
  caption: string,
  shareUrl: string,
  maxLength: number
): string {
  const clean = caption.trim();
  if (clean.length <= maxLength) return clean;
  if (!shareUrl || !clean.includes(shareUrl)) {
    return `${clean.slice(0, Math.max(0, maxLength - 1))}…`;
  }
  if (shareUrl.length >= maxLength) return shareUrl;
  const withoutUrl = clean.replace(shareUrl, '').replace(/\s+/g, ' ').trim();
  const separator = withoutUrl ? '\n' : '';
  const maxPrefix = maxLength - shareUrl.length - separator.length - 1;
  if (maxPrefix <= 0) return shareUrl;
  return `${withoutUrl.slice(0, maxPrefix)}…${separator}${shareUrl}`;
}

export function buildPlatformShareUrl(
  platform: SocialPlatformId,
  shareUrl: string,
  caption: string
): string | null {
  if (platform === 'instagram') {
    return 'https://www.instagram.com/';
  }
  if (!isSafeShareUrl(shareUrl)) {
    return null;
  }
  const cleanUrl = shareUrl.trim();
  switch (platform) {
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
        cleanUrl
      )}&quote=${encodeURIComponent(caption)}`;
    case 'whatsapp':
      return `https://wa.me/?text=${encodeURIComponent(caption)}`;
    case 'x':
      return `https://twitter.com/intent/tweet?text=${encodeURIComponent(
        truncateCaptionPreservingUrl(caption, cleanUrl, 275)
      )}`;
    case 'linkedin':
      return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(cleanUrl)}`;
    case 'telegram':
      return `https://t.me/share/url?url=${encodeURIComponent(cleanUrl)}&text=${encodeURIComponent(
        caption
      )}`;
    case 'threads':
      return `https://www.threads.net/intent/post?text=${encodeURIComponent(
        truncateCaptionPreservingUrl(caption, cleanUrl, 495)
      )}`;
    default:
      return null;
  }
}

const ALLOWED_SHARE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_SHARE_IMAGE_BASE64_LEN = 7 * 1024 * 1024;

function dataUrlToFile(dataUrl: string, fileName = 'vibelife-post.jpg'): File | null {
  try {
    if (dataUrl.length > MAX_SHARE_IMAGE_BASE64_LEN) return null;
    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/i);
    if (!match) return null;
    const mime = match[1].toLowerCase();
    if (!ALLOWED_SHARE_IMAGE_MIMES.has(mime)) return null;
    const b64 = match[2];
    if (b64.length > MAX_SHARE_IMAGE_BASE64_LEN) return null;
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const ext = mime.includes('png')
      ? 'png'
      : mime.includes('webp')
        ? 'webp'
        : mime.includes('gif')
          ? 'gif'
          : 'jpg';
    return new File([bytes], fileName.replace(/\.[a-z0-9]+$/i, `.${ext}`), { type: mime });
  } catch {
    return null;
  }
}

export async function triggerNativeSocialShare(options: {
  title: string;
  text: string;
  url: string;
  imageData?: string;
}): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  if (!isSafeShareUrl(options.url)) {
    return 'unsupported';
  }
  const safeUrl = options.url.trim();

  try {
    if (options.imageData && typeof navigator.canShare === 'function') {
      const file = dataUrlToFile(options.imageData);
      if (file && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: options.title,
          text: options.text,
          url: safeUrl,
          files: [file],
        });
        return 'shared';
      }
    }

    await navigator.share({
      title: options.title,
      text: options.text,
      url: safeUrl,
    });
    return 'shared';
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
