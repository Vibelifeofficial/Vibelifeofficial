export type CloudflareComponentId =
  | 'hero'
  | 'crossposting'
  | 'video_rooms'
  | 'ads_studio'
  | 'android_app'
  | 'cohost_footer';

export type CloudflareSiteThemeId = 'obsidian_cyan' | 'gold_prestige' | 'emerald_live';

export interface CloudflareSiteConfig {
  siteName: string;
  projectSlug: string;
  headline: string;
  tagline: string;
  theme: CloudflareSiteThemeId;
  components: Record<CloudflareComponentId, boolean>;
}

export interface CloudflareComponentMeta {
  id: CloudflareComponentId;
  label: string;
  description: string;
  fileName: string;
}

export const CLOUDFLARE_COMPONENT_LIST: CloudflareComponentMeta[] = [
  {
    id: 'hero',
    label: 'Hero & Live Entry',
    description: 'Brand header, headline, and instant Join Video Room / Open App CTAs.',
    fileName: 'VibelifeCfHero.tsx',
  },
  {
    id: 'crossposting',
    label: 'Auto Cross-Post to Facebook & IG',
    description: 'Post once on VibeLife to automatically publish on your linked Facebook Page & Instagram.',
    fileName: 'VibelifeCfCrossposting.tsx',
  },
  {
    id: 'video_rooms',
    label: '9:16 Portrait Video & Waiting Music',
    description: 'Group portrait video rooms, waiting-room music, private calls, and PowerPoint & Outlook sharing.',
    fileName: 'VibelifeCfVideoRooms.tsx',
  },
  {
    id: 'ads_studio',
    label: '9:16 Free Promo Studio',
    description: 'Showcase free community promos and launch the 9:16 PNG promo creator.',
    fileName: 'VibelifeCfAdsShowcase.tsx',
  },
  {
    id: 'android_app',
    label: 'Android App & Chrome Install',
    description: 'Instant Android Chrome install instructions and APK project download link.',
    fileName: 'VibelifeCfAndroidCard.tsx',
  },
  {
    id: 'cohost_footer',
    label: 'Co-Host Domains & Footer',
    description: 'Displays Cloudflare *.pages.dev URL, co-host domain badges, and navigation.',
    fileName: 'VibelifeCfCohostFooter.tsx',
  },
];

export const CLOUDFLARE_SITE_THEMES: Record<
  CloudflareSiteThemeId,
  { label: string; accent: string; secondary: string; surface: string; border: string }
> = {
  obsidian_cyan: {
    label: 'Obsidian Cyan',
    accent: '#00d2ff',
    secondary: '#f5c542',
    surface: '#101420',
    border: '#21293e',
  },
  gold_prestige: {
    label: 'Gold Prestige',
    accent: '#f5c542',
    secondary: '#00d2ff',
    surface: '#14120c',
    border: '#342c17',
  },
  emerald_live: {
    label: 'Emerald Live',
    accent: '#34d399',
    secondary: '#00d2ff',
    surface: '#0b1613',
    border: '#1d372e',
  },
};

export const DEFAULT_CLOUDFLARE_SITE_CONFIG: CloudflareSiteConfig = {
  siteName: 'VibeLife',
  projectSlug: 'vibelife-live',
  headline: 'Social Feeds, Portrait Video Rooms & Live Broadcasts',
  tagline:
    'Join 9:16 portrait group video rooms with waiting-room music, present PowerPoint or Outlook slides live, publish free 9:16 promos, and install free on Android.',
  theme: 'obsidian_cyan',
  components: {
    hero: true,
    crossposting: true,
    video_rooms: true,
    ads_studio: true,
    android_app: true,
    cohost_footer: true,
  },
};

export function sanitizeProjectSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'vibelife-live';
}
