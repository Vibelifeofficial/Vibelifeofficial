import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  BadgeCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Globe,
  Lock,
  Megaphone,
  MessageCircle,
  Plus,
  Radio,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import type { RegisteredMember, VibeAd, VibeTab } from '../types/vibe';
import {
  apiUrl,
  CLOUD_RUN_ORIGIN,
  getPublicAppOrigin,
  PRIMARY_WEBSITE_APP_URL,
  PRIMARY_WEBSITE_ORIGIN,
} from '../lib/apiBase';
import { getSpecialTodayUrl } from '../lib/specialToday';
import { AdCreatorModal, SponsoredAdCard } from './AdCreatorPanel';
import { CloudflareWebsiteBuilder } from './CloudflareWebsiteBuilder';
import { FacebookAdKit } from './FacebookAdKit';
import heroPhoto from '../assets/images/vibelife_social_hero_1795638095311.jpg';
import videoRoomPhoto from '../assets/images/vibelife_video_room_1795638095790.jpg';
import mobileShowcasePhoto from '../assets/images/vibelife_mobile_social_1795638095824.jpg';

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
  createdAtMs: number;
}

interface VibelifeWebsiteProps {
  postsCount: number;
  liveCount: number;
  pagesCount: number;
  videoRoomsCount: number;
  authMember: RegisteredMember | null;
  firebaseUser?: User | null;
  adminEmail: string;
  getAuthToken: () => Promise<string | null>;
  ads?: VibeAd[];
  verifiedUserIds?: string[];
  onOpenVerification?: (targetType?: 'user' | 'page', pageId?: string) => void;
  onAdCreated?: (ad: VibeAd) => void;
  onDeleteAd?: (ad: VibeAd) => void;
  onTrackAdClick?: (ad: VibeAd) => void;
  specialTodayActive?: boolean;
  onOpenTodayRoom?: () => void;
  onRequireAuth: () => void;
  onNavigate: (tab: VibeTab) => void;
  onOpenInstall: () => void;
  onNotify?: (message: string) => void;
}

const PUBLIC_WEBSITE_URL = PRIMARY_WEBSITE_APP_URL;
const PUBLIC_LOGIN_URL = `${PRIMARY_WEBSITE_ORIGIN}/login/`;

const HERO_IMAGE = heroPhoto;
const VIDEO_ROOM_IMAGE = videoRoomPhoto;
const MOBILE_IMAGE = mobileShowcasePhoto;

export const VibelifeWebsite: React.FC<VibelifeWebsiteProps> = ({
  postsCount,
  liveCount,
  pagesCount,
  videoRoomsCount,
  authMember,
  firebaseUser,
  adminEmail,
  getAuthToken,
  ads = [],
  verifiedUserIds = [],
  onOpenVerification,
  onAdCreated,
  onDeleteAd,
  onTrackAdClick,
  specialTodayActive = false,
  onOpenTodayRoom,
  onRequireAuth,
  onNavigate,
  onOpenInstall,
  onNotify,
}) => {
  const [isAdCreatorOpen, setIsAdCreatorOpen] = useState(false);
  const [heroBroken, setHeroBroken] = useState(false);
  const [roomBroken, setRoomBroken] = useState(false);
  const [mobileBroken, setMobileBroken] = useState(false);
  const [copiedSiteUrl, setCopiedSiteUrl] = useState(false);
  const [copiedLoginUrl, setCopiedLoginUrl] = useState(false);
  const [copiedTodayUrl, setCopiedTodayUrl] = useState(false);
  const [isDownloadingCfZip, setIsDownloadingCfZip] = useState(false);
  const [copiedWorkerJs, setCopiedWorkerJs] = useState(false);

  // Host & Co-Host Domains state
  const [hostDomains, setHostDomains] = useState<HostDomainRecord[]>([]);
  const [domainInput, setDomainInput] = useState('');
  const [domainRole, setDomainRole] = useState<'primary_host' | 'cohost'>('cohost');
  const [domainProvider, setDomainProvider] = useState<FreeHostProvider>('cloudflare_pages');
  const [isSavingDomain, setIsSavingDomain] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [copiedDnsId, setCopiedDnsId] = useState<string | null>(null);

  // Creator & community inquiry form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactFocus, setContactFocus] = useState<'creator' | 'live_host' | 'community'>('creator');
  const [contactNote, setContactNote] = useState('');
  const [contactError, setContactError] = useState<string | null>(null);
  const [isSubmittingInquiry, setIsSubmittingInquiry] = useState(false);
  const [savedInquiryId, setSavedInquiryId] = useState<string | null>(null);
  const [contactSubmitted, setContactSubmitted] = useState(false);

  useEffect(() => {
    fetch(apiUrl('/api/host-domains'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.domains)) {
          setHostDomains(data.domains as HostDomainRecord[]);
        }
      })
      .catch(() => {});
  }, []);

  const handleCopyWebsiteUrl = async () => {
    try {
      await navigator.clipboard.writeText(PUBLIC_WEBSITE_URL);
      setCopiedSiteUrl(true);
      setTimeout(() => setCopiedSiteUrl(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyLoginUrl = async () => {
    try {
      await navigator.clipboard.writeText(PUBLIC_LOGIN_URL);
      setCopiedLoginUrl(true);
      onNotify?.('VibeLife Login Link copied!');
      setTimeout(() => setCopiedLoginUrl(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyDnsTarget = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedDnsId(id);
      setTimeout(() => setCopiedDnsId(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadCloudflareZip = async () => {
    setIsDownloadingCfZip(true);
    try {
      const url = apiUrl(
        '/api/download/cloudflare-assets?domain=vibelife-life.sibusisozungou.workers.dev'
      );
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = 'VibeLife-Cloudflare-Pages-Assets.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      onNotify?.('Downloaded VibeLife-Cloudflare-Pages-Assets.zip — upload directly to Cloudflare Pages!');
    } catch {
      onNotify?.('Direct ZIP fetch failed—make sure you opened the latest AI Studio preview, then try again.');
    } finally {
      setIsDownloadingCfZip(false);
    }
  };

  const handleCopyWorkerProxy = async () => {
    if (!CLOUD_RUN_ORIGIN) {
      onNotify?.(
        'Configure VITE_API_BASE_URL with your backend HTTPS origin before copying the Worker proxy script.'
      );
      return;
    }
    const workerScript = `export default {
  async fetch(request) {
    const url = new URL(request.url);
    const upstream = new URL('${CLOUD_RUN_ORIGIN}' + url.pathname + url.search);
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.set('x-forwarded-host', url.host);
    headers.set('x-forwarded-proto', 'https');
    const isHashedAsset = url.pathname.startsWith('/assets/');
    if (!isHashedAsset) {
      headers.delete('if-none-match');
      headers.delete('if-modified-since');
    }
    const resp = await fetch(upstream.toString(), {
      method: request.method,
      headers,
      body: request.method !== 'GET' && request.method !== 'HEAD' ? request.body : undefined,
      redirect: 'manual',
      cf: isHashedAsset ? { cacheTtl: 86400 } : { cacheTtl: 0, cacheEverything: false },
    });
    if (resp.status === 101 || resp.webSocket) return resp;
    const outHeaders = new Headers(resp.headers);
    const loc = outHeaders.get('location');
    if (loc && loc.startsWith('${CLOUD_RUN_ORIGIN}')) {
      outHeaders.set('location', url.origin + loc.slice('${CLOUD_RUN_ORIGIN}'.length));
    }
    const ct = (outHeaders.get('content-type') || '').toLowerCase();
    if (!isHashedAsset || ct.includes('text/html') || url.pathname === '/sw.js' || url.pathname === '/manifest.webmanifest') {
      outHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
    return new Response(resp.body, {
      status: resp.status,
      statusText: resp.statusText,
      headers: outHeaders,
    });
  },
};`;
    try {
      await navigator.clipboard.writeText(workerScript);
      setCopiedWorkerJs(true);
      onNotify?.('worker.js copied! Paste into your vibelife-life Worker once — every AI Studio Publish updates it automatically.');
      setTimeout(() => setCopiedWorkerJs(false), 2800);
    } catch {
      onNotify?.('Copy blocked by browser.');
    }
  };

  const handleAddHostDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onRequireAuth();
      return;
    }
    const clean = domainInput.trim();
    if (!clean) {
      setDomainError('Enter a host or co-host domain such as www.vibelife.com or vibelife.pages.dev.');
      return;
    }
    setDomainError(null);
    setIsSavingDomain(true);
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/host-domains'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({
          domain: clean,
          role: domainRole,
          provider: domainProvider,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        domain?: HostDomainRecord;
      };
      if (!res.ok || !payload.domain) {
        setDomainError(payload.error || 'Could not save domain.');
        return;
      }
      setHostDomains((prev) => [payload.domain!, ...prev]);
      setDomainInput('');
    } catch {
      setDomainError('Network error while adding domain.');
    } finally {
      setIsSavingDomain(false);
    }
  };

  const handleDeleteHostDomain = async (id: string) => {
    if (!authMember) {
      onRequireAuth();
      return;
    }
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl(`/api/host-domains/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      });
      if (res.ok) {
        setHostDomains((prev) => prev.filter((item) => item.id !== id));
      } else {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        setDomainError(payload.error || 'Could not remove domain.');
      }
    } catch {
      setDomainError('Network error while removing domain.');
    }
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = contactName.trim();
    const trimmedEmail = contactEmail.trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);

    if (trimmedName.length < 2) {
      setContactError('Please enter your name or creator handle.');
      return;
    }
    if (!emailOk) {
      setContactError('Please enter a valid email address.');
      return;
    }

    setContactError(null);
    setIsSubmittingInquiry(true);
    try {
      const res = await fetch(apiUrl('/api/website-inquiries'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          focus: contactFocus,
          note: contactNote.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        inquiry?: { id?: string };
      };
      if (!res.ok) {
        setContactError(payload.error || 'Unable to submit request right now.');
        return;
      }
      setSavedInquiryId(payload.inquiry?.id || null);
      setContactSubmitted(true);
    } catch {
      setContactError('Network error while saving your request. Please try again.');
    } finally {
      setIsSubmittingInquiry(false);
    }
  };

  return (
    <div className="space-y-16 lg:space-y-24">
      {/* 1. Hero Section: 2-column editorial split + full-width KPI row */}
      <section className="space-y-8 pt-2">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between space-y-6 py-2">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#93a0ba]">
                <img src="/icon.svg" alt="VibeLife icon" className="w-5 h-5 rounded-md shrink-0" />
                <span className="font-semibold text-[#f4f6fb]">VibeLife</span>
                <span aria-hidden="true">·</span>
                <span>Statuses &amp; Feeds</span>
                <span aria-hidden="true">·</span>
                <span>Video Chat Rooms &amp; Calls</span>
                <span aria-hidden="true">·</span>
                <span>Go Live</span>
              </div>

              <h1
                className="font-display font-extrabold tracking-tight text-[#f4f6fb] leading-[1.08] max-w-xl"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
              >
                Real-time social feeds, video rooms, and live broadcasts with your circle.
              </h1>

              <p className="text-[15px] sm:text-base text-[#c7d0e2] leading-relaxed max-w-xl">
                Free for training ($0) for registered members. Share 24-hour statuses and
                scheduled posts, start group video rooms or private 1-on-1 calls, and go live
                where spectators watch and request to join your stage.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#00d2ff] text-[#050811] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open VibeLife App</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenInstall}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-400 text-[#050811] text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>Install Android App</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('messages')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0D1829] border border-[#1E3252] hover:border-[#00d2ff] text-sm font-semibold text-[#f4f6fb] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Radio className="w-4 h-4 text-red-400" />
                <span>Go Live &amp; Video Rooms</span>
              </button>

              <button
                type="button"
                onClick={() => setIsAdCreatorOpen(true)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0D1829] border border-[#f5c542]/50 hover:border-[#f5c542] text-sm font-semibold text-[#f5c542] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Megaphone className="w-4 h-4" />
                <span>Create 9:16 Ad</span>
              </button>

              {onOpenVerification && (
                <button
                  type="button"
                  onClick={() => onOpenVerification('user')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0D1829] border border-[#00d2ff]/50 hover:border-[#00d2ff] text-sm font-semibold text-[#00d2ff] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <BadgeCheck className="w-4 h-4" />
                  <span>Get Verified Badge · Free</span>
                </button>
              )}
            </div>

            {/* Direct Shareable VibeLife Login Link Card */}
            <div className="bg-[#0D1829] border border-[#00d2ff]/45 rounded-xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-[#00d2ff] inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Direct VibeLife Member Login Link (Share Anywhere)</span>
                </div>
                <a
                  href={PUBLIC_LOGIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-mono-tabular text-[#f4f6fb] hover:underline truncate block mt-0.5"
                >
                  {PUBLIC_LOGIN_URL}
                </a>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyLoginUrl}
                  className="min-h-[34px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer hover:opacity-90"
                >
                  {copiedLoginUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Login Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Login Link</span>
                    </>
                  )}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Log in to VibeLife (free social feeds, live broadcasts, private calls & group video rooms): ${PUBLIC_LOGIN_URL}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-emerald-400 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Send on WhatsApp</span>
                </a>
              </div>
            </div>

            <div className="bg-[#0D1829] border border-[#1E3252] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-[#93a0ba]">
                  Public VibeLife Website URL
                </div>
                <a
                  href={PUBLIC_WEBSITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-mono-tabular text-[#00d2ff] hover:underline truncate block"
                >
                  {PUBLIC_WEBSITE_URL}
                </a>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyWebsiteUrl}
                  className="min-h-[34px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copiedSiteUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#00d2ff]" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Join me on VibeLife — free social feeds, group video rooms, private calls & live broadcasts: ${PUBLIC_WEBSITE_URL}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-emerald-400 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
                <a
                  href={PUBLIC_WEBSITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1 whitespace-nowrap"
                  aria-label="Open live public website"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {specialTodayActive && (
              <div className="bg-emerald-500/10 border border-emerald-400/50 rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-emerald-300 uppercase tracking-wide">
                    Today Only (Dec 3) · Special Open Video Room
                  </div>
                  <span className="text-[11px] font-mono-tabular text-emerald-200">
                    No Sign-In · 45 Mins Free
                  </span>
                </div>
                <p className="text-xs text-[#e6ebf5] leading-relaxed">
                  Anyone can join today&apos;s Video Room directly with no login for up to{' '}
                  <strong>45 minutes</strong> using Mobile-Signal Ultra-Low-Data audio (~20 kbps voice,
                  optional video). Reverts to registered-only automatically after today.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => (onOpenTodayRoom ? onOpenTodayRoom() : onNavigate('messages'))}
                    className="min-h-[38px] px-4 rounded-xl bg-emerald-400 text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Join Open Room Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const todayLink = getSpecialTodayUrl(getPublicAppOrigin());
                      try {
                        await navigator.clipboard.writeText(todayLink);
                        setCopiedTodayUrl(true);
                        setTimeout(() => setCopiedTodayUrl(false), 2200);
                      } catch {
                        // Clipboard blocked
                      }
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#0D1829] border border-emerald-400/40 hover:border-emerald-300 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {copiedTodayUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Copied /today</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Special Link (/today)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[260px] sm:min-h-[340px] rounded-2xl overflow-hidden border border-[#1E3252] bg-[#0D1829]">
              {!heroBroken ? (
                <img
                  src={HERO_IMAGE}
                  alt="Friends hanging out on a twilight terrace using Vibelife live social and video chat"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroBroken(true)}
                  className="w-full h-full object-cover lg:absolute lg:inset-0"
                />
              ) : (
                <div className="w-full h-full min-h-[300px] bg-gradient-to-br from-[#101420] via-[#161c2c] to-[#07090f] flex flex-col items-center justify-center p-8 text-center gap-3">
                  <Radio className="w-10 h-10 text-[#00d2ff]" />
                  <span className="font-display font-bold text-lg text-[#f4f6fb]">
                    Vibelife Social &amp; Live Platform
                  </span>
                </div>
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#07090f]/80 via-[#07090f]/20 to-transparent pointer-events-none"
              />
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-4 text-xs text-[#e6ebf5]">
                <span>Strictly social · Live broadcasts, statuses &amp; video</span>
                <span className="text-[#f5c542] font-medium">Web · Android · Huawei · iOS</span>
              </div>
            </div>
          </div>
        </div>

        {/* Full-width 4-column live platform strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-1">
            <div className="font-mono-tabular text-2xl font-bold text-[#f4f6fb]">
              {postsCount}
            </div>
            <div className="text-xs font-medium text-[#93a0ba]">
              Public feed drops active
            </div>
          </div>
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-1">
            <div className="font-mono-tabular text-2xl font-bold text-[#f4f6fb]">
              {liveCount}
            </div>
            <div className="text-xs font-medium text-[#93a0ba]">
              Live broadcasts streaming now
            </div>
          </div>
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-1">
            <div className="font-mono-tabular text-2xl font-bold text-[#f4f6fb]">
              {videoRoomsCount}
            </div>
            <div className="text-xs font-medium text-[#93a0ba]">
              Open video chat rooms
            </div>
          </div>
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-1">
            <div className="font-mono-tabular text-2xl font-bold text-[#f4f6fb]">
              {pagesCount}
            </div>
            <div className="text-xs font-medium text-[#93a0ba]">
              Creator &amp; community pages
            </div>
          </div>
        </div>
      </section>

      {/* 2. Core Platform Capabilities: Asymmetric Bento Grid */}
      <section className="space-y-8 border-t border-[#1E3252] pt-12">
        <div className="max-w-2xl space-y-2">
          <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight text-[#f4f6fb]">
            Built for daily statuses, feeds, video calls, and live broadcasts
          </h2>
          <p className="text-sm sm:text-[15px] text-[#93a0ba] leading-relaxed">
            Every space inside Vibelife is built around real social connection while keeping
            personal account data isolated in your private vault.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Primary Asymmetric Card 01 */}
          <div className="lg:col-span-7 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-[#00d2ff]">
                01. Statuses, Posts &amp; Scheduled Feeds
              </div>
              <h3 className="font-display font-bold text-xl text-[#f4f6fb]">
                Share 24h statuses, photos, reactions, and nested comment threads
              </h3>
              <p className="text-sm text-[#c7d0e2] leading-relaxed">
                Post immediately or schedule announcements for later. React with heart, fire,
                mind-blown, and more, follow conversations with nested replies, and receive
                instant alerts when people interact.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#1E3252]">
              <span className="text-xs text-[#93a0ba]">
                24h Statuses · Scheduled Queue · Nested Threads
              </span>
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <span>Explore Feed</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Card 02: Come Out Live (Host, Spectators & Participants) */}
          <div className="lg:col-span-5 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-[#f5c542]">
                02. Go Live · Spectators &amp; Stage Guests
              </div>
              <h3 className="font-display font-bold text-xl text-[#f4f6fb]">
                Come out live and bring spectators onto your stage
              </h3>
              <p className="text-sm text-[#c7d0e2] leading-relaxed">
                Go live anytime with camera or screen share. Spectators watch, chat, and send
                floating emoji bursts — or request to participate on camera with host approval.
              </p>
            </div>
            <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#1E3252]">
              <span className="text-xs text-[#93a0ba]">Host · Spectators · Co-Hosts</span>
              <button
                type="button"
                onClick={() => onNavigate('messages')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Radio className="w-3.5 h-3.5 text-red-400" />
                <span>Open Live</span>
              </button>
            </div>
          </div>

          {/* Visual Proof Card 03: Video Chat Rooms & Direct Video Calls */}
          <div className="lg:col-span-5 bg-[#0D1829] border border-[#1E3252] rounded-2xl overflow-hidden flex flex-col justify-between">
            <div className="aspect-[4/3] w-full bg-[#13223A] relative overflow-hidden">
              {!roomBroken ? (
                <img
                  src={VIDEO_ROOM_IMAGE}
                  alt="Creators connecting face-to-face inside a Vibelife multi-person video chat room"
                  referrerPolicy="no-referrer"
                  onError={() => setRoomBroken(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2">
                  <Video className="w-8 h-8 text-[#00d2ff]" />
                  <span className="text-sm font-semibold text-[#f4f6fb]">
                    Video Chat Rooms &amp; Calls
                  </span>
                </div>
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#101420] via-transparent to-transparent pointer-events-none"
              />
            </div>
            <div className="p-6 space-y-4">
              <div className="text-xs font-medium text-[#00d2ff]">
                03. Free for Everyone · Group Video Rooms &amp; Private Calls
              </div>
              <p className="text-sm text-[#c7d0e2] leading-relaxed">
                Host 100% free group video rooms for registered members or place
                private 1-on-1 video calls with live room chat and screen sharing.
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-[#1E3252]">
                <button
                  type="button"
                  onClick={() => onNavigate('messages')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Join Video Rooms</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('friends')}
                  className="min-h-[40px] px-3 py-2 text-xs font-semibold text-[#c7d0e2] hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Creator Pages</span>
                </button>
              </div>
            </div>
          </div>

          {/* Card 04: Friends Graph & Privacy Shield */}
          <div className="lg:col-span-7 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-[#00d2ff]">
                04. Friends Discovery &amp; Privacy Shield
              </div>
              <h3 className="font-display font-bold text-xl text-[#f4f6fb]">
                Find friends, explore mutual circles, and guard against leaks
              </h3>
              <p className="text-sm text-[#c7d0e2] leading-relaxed">
                Pick any friend in your list to see friends-of-friends in People You May Know.
                Every post, status, comment, and live message is scanned locally to warn you
                before accidental email, phone, or key leaks go public.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f6fb]">
                    <Globe className="w-4 h-4 text-[#00d2ff]" />
                    <span>Friends &amp; Web Lookup</span>
                  </div>
                  <p className="text-xs text-[#93a0ba] leading-relaxed">
                    Browse your social graph, discover mutual friends, and search the web cleanly.
                  </p>
                </div>
                <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f6fb]">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>PII Isolation Vault</span>
                  </div>
                  <p className="text-xs text-[#93a0ba] leading-relaxed">
                    Private account records stay owner-only in Firestore while feeds stay social.
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#1E3252]">
              <span className="text-xs text-[#93a0ba]">
                Mutual Circle Graph · Outgoing Leak Scan
              </span>
              <button
                type="button"
                onClick={() => onNavigate('vibes')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Find Friends</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Free Installable App Showcase */}
      <section className="border-t border-[#1E3252] pt-12">
        <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 bg-[#13223A] min-h-[240px] relative">
            {!mobileBroken ? (
              <img
                src={MOBILE_IMAGE}
                alt="Smartphone displaying Vibelife social feed, statuses, and video hangout tiles"
                referrerPolicy="no-referrer"
                onError={() => setMobileBroken(true)}
                className="w-full h-full object-cover lg:absolute lg:inset-0"
              />
            ) : (
              <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center p-8 gap-2">
                <Smartphone className="w-9 h-9 text-[#00d2ff]" />
                <span className="text-sm font-semibold text-[#f4f6fb]">
                  Android · Huawei · iOS
                </span>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-medium text-[#00d2ff]">
                100% Free App ($0) · Android · Huawei · iOS · Desktop
              </div>
              <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight text-[#f4f6fb]">
                Install the free Vibelife app on any device
              </h2>
              <p className="text-sm text-[#c7d0e2] leading-relaxed max-w-xl">
                Vibelife already works as a free installable app (PWA) with full-screen mode and
                offline caching—zero store developer fees required. Install on Android, Huawei,
                iPhone, or Desktop via QR code, or export the free Android APK &amp; iOS wrapper kit.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenInstall}
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>Install on Phone &amp; QR</span>
              </button>

              <a
                href={apiUrl('/api/download/android-app')}
                download="Vibelife-Android-App-Project.zip"
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-emerald-400 text-[#050811] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
              >
                <Smartphone className="w-4 h-4" />
                <span>APK Source Project (.zip)</span>
              </a>

              <a
                href={apiUrl('/api/download/launcher')}
                download="Vibelife-Free-App-Launcher.html"
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#13223A] border border-[#f5c542]/50 hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Free Desktop Launcher (.html)</span>
              </a>

              <a
                href={apiUrl('/api/download/bundle')}
                download="Vibe-Mobile-And-PWA-Bundle.zip"
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <FileArchive className="w-4 h-4 text-[#00d2ff]" />
                <span>Free APK &amp; iOS Source (.zip)</span>
              </a>

              <a
                href={apiUrl('/api/download/project')}
                download="VibeLife-Full-Project.zip"
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <FileArchive className="w-4 h-4" />
                <span>Download Full Project (.zip)</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 3b. Free Host, Short Domain & Co-Host Domain Manager */}
      <section className="border-t border-[#1E3252] pt-12 space-y-6">
        <div className="max-w-3xl space-y-2">
          <div className="text-xs font-medium text-[#f5c542]">
            Free Host ($0/month) · Shorter Domains &amp; Co-Host Custom Domain Support
          </div>
          <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight text-[#f4f6fb]">
            Free hosting with short URLs &amp; co-host domains
          </h2>
          <p className="text-sm text-[#93a0ba] leading-relaxed">
            Host Vibelife at $0/month on shorter free addresses like{' '}
            <code className="text-[#00d2ff]">vibelife.pages.dev</code> or{' '}
            <code className="text-[#00d2ff]">vibelife.netlify.app</code>. Hosts and co-hosts can
            also register custom domains (such as <code className="text-[#f4f6fb]">www.vibelife.com</code>{' '}
            once purchased from a domain registrar) and download a ready-to-upload site bundle with CNAME routing.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Single Permanent Cloudflare Worker Link */}
          <div className="lg:col-span-5 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="text-xs font-semibold text-[#00d2ff]">
                01. One Permanent Worker Link (Auto-Updates on Every Publish)
              </div>

              <div className="bg-[#13223A] border border-[#00d2ff]/45 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-emerald-400">
                    Fixed Worker: vibelife-life
                  </span>
                  <span className="text-[11px] text-[#93a0ba]">Live Cloudflare Link</span>
                </div>
                <a
                  href={PUBLIC_WEBSITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-mono-tabular text-[#00d2ff] hover:underline break-all block"
                >
                  {PUBLIC_WEBSITE_URL}
                </a>
                <p className="text-[11px] text-[#c7d0e2] leading-relaxed">
                  Paste <strong className="text-[#f4f6fb]">worker.js</strong> into{' '}
                  <code className="text-[#00d2ff]">vibelife-life</code> once and click{' '}
                  <strong className="text-[#f4f6fb]">Deploy</strong>. After that, every time you tap{' '}
                  <strong className="text-[#00d2ff]">Publish</strong> in AI Studio, all updates go
                  straight to this exact same Worker link automatically.
                </p>
                <p className="text-[11px] text-amber-200/90 leading-relaxed pt-1 border-t border-[#1E3252]/70">
                  Your live Cloudflare Worker runs at{' '}
                  <code className="text-[#00d2ff]">vibelife-life.sibusisozungou.workers.dev</code>.
                  Want a brand-only subdomain? Open Cloudflare{' '}
                  <strong className="text-[#f4f6fb]">Workers &amp; Pages → Overview → Change subdomain</strong>{' '}
                  in the right sidebar.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyWorkerProxy}
                  className="min-h-[42px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:opacity-90 cursor-pointer"
                >
                  {copiedWorkerJs ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedWorkerJs ? 'worker.js Copied!' : 'Copy worker.js Proxy (1-Time Setup)'}</span>
                </button>
                <a
                  href="https://dash.cloudflare.com/?to=/:account/workers/services/view/vibelife-life/production/edit"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Open vibelife-life Worker</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={handleCopyWebsiteUrl}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedSiteUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#00d2ff]" />}
                  <span>{copiedSiteUrl ? 'Link Copied' : 'Copy One Link'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-[#1E3252]">
              <div className="text-[11px] font-medium text-[#93a0ba]">
                Optional Static Backup (.zip for Cloudflare Pages / Netlify)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadCloudflareZip}
                  disabled={isDownloadingCfZip}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#f5c542] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:opacity-90 disabled:opacity-60 cursor-pointer"
                >
                  <FileArchive className="w-3.5 h-3.5" />
                  <span>{isDownloadingCfZip ? 'Preparing ZIP...' : 'Download Cloudflare ZIP'}</span>
                </button>
                <a
                  href="https://dash.cloudflare.com/?to=/:account/pages/new/provider/upload"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Cloudflare Pages Upload</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={apiUrl('/api/download/free-website')}
                  download="Vibelife-Free-Domain-Website.zip"
                  className="min-h-[38px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <FileArchive className="w-3.5 h-3.5 text-[#00d2ff]" />
                  <span>Free-Host ZIP</span>
                </a>
              </div>
            </div>
          </div>

          {/* Right: Host & Co-Host Custom Domain Manager */}
          <div className="lg:col-span-7 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#f5c542]">
                  02. Host &amp; Co-Host Domains
                </div>
                <p className="text-xs text-[#93a0ba] mt-0.5">
                  Hosts and co-hosts can attach their custom domain and export its CNAME website pack.
                </p>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-[#00d2ff]">
                {hostDomains.length} configured
              </span>
            </div>

            <form onSubmit={handleAddHostDomain} className="space-y-3 bg-[#13223A] border border-[#1E3252] rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#f4f6fb]">
                  Add a Host or Co-Host Domain
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(['www.vibelife.com', 'vibelife.pages.dev', 'cohost.vibelife.org'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDomainInput(preset)}
                      className="px-2 py-1 rounded-md bg-[#0D1829] border border-[#1E3252] hover:border-[#00d2ff] text-[11px] font-mono-tabular text-[#c7d0e2] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="e.g. www.vibelife.com or live.partner.org"
                  maxLength={120}
                  className="sm:col-span-6 min-h-[40px] px-3 rounded-xl bg-[#0D1829] border border-[#1E3252] focus:border-[#00d2ff] focus:outline-none text-xs font-mono-tabular text-[#f4f6fb] placeholder:text-[#667391]"
                />
                <select
                  value={domainRole}
                  onChange={(e) => setDomainRole(e.target.value === 'primary_host' ? 'primary_host' : 'cohost')}
                  aria-label="Domain role"
                  className="sm:col-span-3 min-h-[40px] px-2.5 rounded-xl bg-[#0D1829] border border-[#1E3252] focus:border-[#00d2ff] focus:outline-none text-xs text-[#f4f6fb]"
                >
                  <option value="cohost">Co-Host Domain</option>
                  <option value="primary_host">Primary Host Domain</option>
                </select>
                <select
                  value={domainProvider}
                  onChange={(e) => setDomainProvider(e.target.value as FreeHostProvider)}
                  aria-label="Free host provider"
                  className="sm:col-span-3 min-h-[40px] px-2.5 rounded-xl bg-[#0D1829] border border-[#1E3252] focus:border-[#00d2ff] focus:outline-none text-xs text-[#f4f6fb]"
                >
                  <option value="cloudflare_pages">Cloudflare Pages</option>
                  <option value="firebase_hosting">Firebase Hosting</option>
                  <option value="netlify">Netlify Drop</option>
                  <option value="github_pages">GitHub Pages</option>
                  <option value="cloud_run">Cloud Run</option>
                </select>
              </div>

              {domainError && (
                <p role="alert" className="text-xs font-medium text-amber-400">
                  {domainError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#93a0ba]">
                  {authMember
                    ? `Adding as ${authMember.displayName}`
                    : 'Registered host login required to save domains'}
                </span>
                <button
                  type="submit"
                  disabled={isSavingDomain}
                  className="min-h-[38px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isSavingDomain ? 'Adding...' : authMember ? 'Add Domain' : 'Log In to Add Domain'}</span>
                </button>
              </div>
            </form>

            {hostDomains.length > 0 ? (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {hostDomains.map((item) => {
                  const canDelete = Boolean(
                    authMember &&
                      (item.ownerId === authMember.uid ||
                        (authMember.provider === 'google' &&
                          authMember.email.toLowerCase() === adminEmail.toLowerCase()))
                  );
                  return (
                    <div
                      key={item.id}
                      className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-mono-tabular font-bold text-[#f4f6fb] truncate">
                            {item.domain}
                          </span>
                          <span
                            className={`text-[10px] font-semibold uppercase ${
                              item.role === 'primary_host' ? 'text-[#f5c542]' : 'text-[#00d2ff]'
                            }`}
                          >
                            {item.role === 'primary_host' ? 'Primary Host' : 'Co-Host'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#93a0ba] truncate">
                          Point CNAME to{' '}
                          <span className="font-mono-tabular text-[#c7d0e2]">{item.dnsTarget}</span>{' '}
                          · Added by {item.ownerName}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyDnsTarget(item.id, item.dnsTarget)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#0D1829] border border-[#1E3252] hover:border-[#00d2ff] text-[11px] font-semibold text-[#c7d0e2] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedDnsId === item.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">CNAME Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-[#00d2ff]" />
                              <span>Copy CNAME</span>
                            </>
                          )}
                        </button>
                        <a
                          href={apiUrl(`/api/download/free-website?domain=${encodeURIComponent(item.domain)}`)}
                          download="Vibelife-Free-Domain-Website.zip"
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#0D1829] border border-[#f5c542]/50 hover:border-[#f5c542] text-[11px] font-semibold text-[#f5c542] inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>CNAME ZIP</span>
                        </a>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteHostDomain(item.id)}
                            aria-label={`Remove ${item.domain}`}
                            className="min-h-[32px] min-w-[32px] px-2 rounded-lg bg-red-500/10 border border-red-500/30 hover:border-red-400 text-red-300 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-4 text-xs text-[#93a0ba]">
                No custom or co-host domains saved yet. Add a domain above (for example{' '}
                <span className="font-mono-tabular text-[#c7d0e2]">vibelife.pages.dev</span> or{' '}
                <span className="font-mono-tabular text-[#c7d0e2]">www.vibelife.com</span>) to get its CNAME record and downloadable bundle.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3c. Modular Cloudflare Component Builder */}
      <CloudflareWebsiteBuilder
        cohostDomains={hostDomains.map((d) => d.domain)}
        onNotify={onNotify}
      />

      {/* 4. Platform Ads Studio & Facebook Ad Kit */}
      <section className="space-y-6">
        <div className="bg-[#0D1829] border border-[#f5c542]/45 rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5">
              <Megaphone className="w-4 h-4" />
              <span>VibeLife Ads Creator · 9:16 Portrait &amp; Feed Placements</span>
            </div>
            <h2 className="font-display font-bold text-xl text-[#f4f6fb]">
              Promote Your Business or Event Free on VibeLife
            </h2>
            <p className="text-xs sm:text-sm text-[#93a0ba] leading-relaxed">
              Design portrait 9:16, 4:5 feed, or widescreen promos with your own image and CTA link — 100% free while our community grows.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsAdCreatorOpen(true)}
              className="min-h-[44px] px-5 rounded-xl bg-[#f5c542] text-[#050811] text-xs font-bold inline-flex items-center gap-2 hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Free Promo</span>
            </button>
          </div>
        </div>

        {ads.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ads.slice(0, 4).map((ad) => (
              <SponsoredAdCard
                key={ad.id}
                ad={ad}
                isOwnerVerified={verifiedUserIds.includes(ad.ownerId)}
                canDelete={Boolean(
                  authMember &&
                    (authMember.email.toLowerCase() === adminEmail.toLowerCase() ||
                      ad.ownerId === authMember.uid)
                )}
                onTrackClick={(item) => onTrackAdClick?.(item)}
                onDelete={(item) => onDeleteAd?.(item)}
                onNavigateInternal={(path) => {
                  if (path === '/today' && onOpenTodayRoom) {
                    onOpenTodayRoom();
                  } else if (path === '/live') {
                    onNavigate('messages');
                  } else if (path === '/pages') {
                    onNavigate('friends');
                  } else {
                    onNavigate('home');
                  }
                }}
              />
            ))}
          </div>
        )}

        <AdCreatorModal
          isOpen={isAdCreatorOpen}
          authMember={authMember}
          firebaseUser={firebaseUser}
          getAuthToken={getAuthToken}
          onClose={() => setIsAdCreatorOpen(false)}
          onRequireAuth={onRequireAuth}
          onAdCreated={(ad) => onAdCreated?.(ad)}
          onNotify={(msg) => onNotify?.(msg)}
        />
      </section>

      <FacebookAdKit />

      {/* 5. Creator & Community Page Inquiry Form */}
      <section className="border-t border-[#1E3252] pt-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 space-y-3">
          <h2 className="font-display font-bold text-2xl tracking-tight text-[#f4f6fb]">
            Launch a creator page or community channel
          </h2>
          <p className="text-sm text-[#93a0ba] leading-relaxed">
            Want to feature your community, live show, or local group on Vibelife? Leave your
            details here or head straight to Creator Pages to publish immediately.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('friends')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <span>Go to Creator Pages</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="lg:col-span-7 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 sm:p-8">
          {contactSubmitted ? (
            <div className="space-y-4 py-4">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>Creator request saved for {contactName}</span>
              </div>
              <p className="text-sm text-[#c7d0e2] leading-relaxed">
                Your interest for a{' '}
                <strong className="text-white">{contactFocus}</strong> page ({contactEmail}) has
                been saved{savedInquiryId ? ` (Ref: ${savedInquiryId})` : ''}. You can also sign
                in right now and create a public page live in the Pages tab.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('friends')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold cursor-pointer"
                >
                  Create Page Now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContactSubmitted(false);
                    setSavedInquiryId(null);
                    setContactName('');
                    setContactEmail('');
                    setContactNote('');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs font-semibold text-[#c7d0e2] hover:text-white cursor-pointer"
                >
                  Send Another
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleInquirySubmit} className="space-y-4" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#c7d0e2]">Name or Handle</span>
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="e.g. KZN Creators"
                    maxLength={60}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] focus:outline-none text-sm text-[#f4f6fb] placeholder:text-[#667391]"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#c7d0e2]">Email Address</span>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@domain.com"
                    maxLength={120}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] focus:outline-none text-sm text-[#f4f6fb] placeholder:text-[#667391]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#c7d0e2]">Page Type</span>
                <div className="grid grid-cols-3 gap-2 bg-[#13223A] p-1 rounded-xl border border-[#1E3252]">
                  {(
                    [
                      { id: 'creator', label: 'Creator' },
                      { id: 'live_host', label: 'Live Host' },
                      { id: 'community', label: 'Community' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setContactFocus(option.id)}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        contactFocus === option.id
                          ? 'bg-[#00d2ff] text-[#050811]'
                          : 'text-[#93a0ba] hover:text-white'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#c7d0e2]">
                  What are you sharing on Vibelife?
                </span>
                <textarea
                  rows={3}
                  value={contactNote}
                  onChange={(e) => setContactNote(e.target.value)}
                  placeholder="Tell us about your live broadcasts, video rooms, or social community..."
                  maxLength={400}
                  className="w-full p-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] focus:outline-none text-sm text-[#f4f6fb] placeholder:text-[#667391] resize-none"
                />
              </label>

              {contactError && (
                <p role="alert" className="text-xs font-medium text-amber-400">
                  {contactError}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmittingInquiry}
                className="min-h-[42px] px-6 py-2.5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
              >
                {isSubmittingInquiry ? 'Saving Request...' : 'Submit Creator Request'}
              </button>
            </form>
          )}
        </div>
      </section>

      {/* 5. Quiet Editorial Footer */}
      <footer className="border-t border-[#1E3252] pt-8 pb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#93a0ba]">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="w-5 h-5 rounded-md shrink-0" />
          <span className="font-display font-bold text-sm text-[#f4f6fb]">VibeLife</span>
          <span aria-hidden="true">·</span>
          <span>Statuses, Feeds, Video Rooms &amp; Live Broadcasts</span>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Feed
          </button>
          <button
            type="button"
            onClick={() => onNavigate('friends')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Pages
          </button>
          <button
            type="button"
            onClick={() => onNavigate('messages')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Live
          </button>
          <button
            type="button"
            onClick={() => onNavigate('vibes')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Search
          </button>
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white transition-colors"
          >
            Sitemap
          </a>
          <span className="text-[#667391]">© 2026 VibeLife</span>
        </div>
      </footer>
    </div>
  );
};
