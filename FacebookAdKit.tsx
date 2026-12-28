import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  Image as ImageIcon,
  Layers,
  Megaphone,
  MessageSquare,
  Share2,
  Sparkles,
  ThumbsUp,
  Upload,
} from 'lucide-react';
import officialLogoJpg from '../assets/images/vibelife_brand_logo_1796141695427.jpg';
import commercialPromoJpg from '../assets/images/vibelife_commercial_promo_1796141696476.jpg';
import oldSquareAdvertJpg from '../assets/images/vibelife_fb_ad_feed_v2_1795640495100.jpg';
import oldBannerAdvertJpg from '../assets/images/vibelife_fb_ad_banner_1795640481094.jpg';
import { apiUrl, PRIMARY_WEBSITE_ORIGIN } from '../lib/apiBase';

type AdAngleId = 'launch' | 'live' | 'friends' | 'conference';
type AdFormatId = 'square' | 'portrait' | 'portrait_9_16' | 'cover';
type BackdropId = 'commercial' | 'old_square' | 'old_banner' | 'uploaded';

interface AdVariant {
  id: AdAngleId;
  tabLabel: string;
  ctaLabel: string;
  primaryText: string;
  headline: string;
  description: string;
  bullets: string[];
  hashtags: string;
  posterTagline: string;
}

const SHARED_APP_URL = `${PRIMARY_WEBSITE_ORIGIN}/app`;
const SHARED_APP_HOST_LABEL = PRIMARY_WEBSITE_ORIGIN.replace(
  /^https?:\/\//,
  ''
).toUpperCase();

const OFFICIAL_LOGO_JPG = officialLogoJpg;
const VECTOR_LOGO_SVG = '/icon.svg';

const BACKDROP_SOURCES: Record<
  Exclude<BackdropId, 'uploaded'>,
  { src: string; label: string }
> = {
  commercial: {
    src: commercialPromoJpg,
    label: 'Studio Commercial Scene',
  },
  old_square: {
    src: oldSquareAdvertJpg,
    label: 'Old Advert Art (Square)',
  },
  old_banner: {
    src: oldBannerAdvertJpg,
    label: 'Old Advert Art (Banner)',
  },
};

const AD_FORMATS: Record<
  AdFormatId,
  {
    label: string;
    shortLabel: string;
    width: number;
    height: number;
    aspectClass: string;
    fileName: string;
  }
> = {
  square: {
    label: '1:1 Facebook Post (1080×1080)',
    shortLabel: '1:1 Feed Post',
    width: 1080,
    height: 1080,
    aspectClass: 'aspect-square',
    fileName: 'Vibe-Life-Commercial-Advert-1080x1080.png',
  },
  portrait: {
    label: '4:5 Tall Mobile Feed (1080×1350)',
    shortLabel: '4:5 Mobile Feed',
    width: 1080,
    height: 1350,
    aspectClass: 'aspect-[4/5]',
    fileName: 'Vibe-Life-Commercial-Advert-1080x1350.png',
  },
  portrait_9_16: {
    label: '9:16 Portrait Ad & Story (1080×1920)',
    shortLabel: '9:16 Portrait',
    width: 1080,
    height: 1920,
    aspectClass: 'aspect-[9/16]',
    fileName: 'Vibe-Life-Portrait-Advert-1080x1920.png',
  },
  cover: {
    label: '16:9 Facebook Page Cover & Banner (1640×924)',
    shortLabel: '16:9 Cover / Ad',
    width: 1640,
    height: 924,
    aspectClass: 'aspect-video',
    fileName: 'Vibe-Life-Facebook-Page-Cover-1640x924.png',
  },
};

const AD_VARIANTS: AdVariant[] = [
  {
    id: 'launch',
    tabLabel: 'Old Advert · Free App',
    ctaLabel: 'Install Free App',
    primaryText:
      'Meet Vibelife — the new social space built for real connections, zero noise, and 100% free mobile access.\n\n• Share 24-hour statuses, photos, reactions & scheduled posts\n• Come out LIVE with spectators and bring friends onto your stage\n• Host group video chat rooms & 1-on-1 video calls\n• Find friends-of-friends through People You May Know\n\nNo app store fees. Open the link and tap "Free App" to install straight onto Android, Huawei, iPhone, or Desktop in seconds.',
    headline: 'Vibelife — Free Social Feeds, Video Calls & Live Rooms',
    description: '100% free installable social app ($0) for Android, Huawei, iPhone & Web.',
    bullets: [
      'Share 24h statuses, photos, reactions & scheduled posts',
      'Come out LIVE with spectators & co-host stage guests',
      'Host group video rooms & private 1-on-1 video calls',
    ],
    hashtags: '#VibeLife #Vibelife #GoLive #VideoChat #FreeApp #ConnectWithFriends',
    posterTagline: 'Statuses · Feeds · Group Video Rooms · Live Broadcasts · Free App',
  },
  {
    id: 'conference',
    tabLabel: 'Group Video Rooms',
    ctaLabel: 'Join Video Room',
    primaryText:
      'Host live group video meetings in a Vibe Life Video Conference Room — with screen sharing, live WhatsApp-style room chat, and session recording.\n\n• Free access right from your smartphone browser\n• Share your screen, record meetings, and export clips to WhatsApp\n• Data Saver mode keeps mobile bandwidth low',
    headline: 'Group Video Rooms with Screen Share & Recording',
    description: 'Start or join a live group video room free in your browser.',
    bullets: [
      'Group live video rooms with crystal-clear audio',
      'Instant screen sharing & WhatsApp-style synced chat',
      'Record sessions & export straight to WhatsApp or Facebook',
    ],
    hashtags: '#VibeLife #VideoConference #ScreenShare #FreeTesting #LiveRoom',
    posterTagline: 'Group Rooms · Private Calls · Screen Share · Data Saver',
  },
  {
    id: 'live',
    tabLabel: 'Come Out Live',
    ctaLabel: 'Go Live Free',
    primaryText:
      'Ready to go live with your own community?\n\nOn Vibelife, anyone can come out LIVE with camera or screen share while spectators watch, chat in real time, send emoji bursts, and request to join your live stage.\n\nPlus: jump straight into multi-person Video Chat Rooms or private 1-on-1 Video Calls with friends—free on web and mobile.',
    headline: 'Go Live on Vibelife — Spectators & Stage Co-Hosts',
    description: 'Start a live broadcast or group video room free in your browser or phone app.',
    bullets: [
      'Stream live with camera or full screen sharing',
      'Spectators chat, send reactions & request stage mic',
      '1-tap co-host stage approval by the room host',
    ],
    hashtags: '#VibeLife #LiveBroadcast #LiveStream #VideoRooms #Creators',
    posterTagline: 'Come Out Live · Spectators · Co-Host Stage · 1-on-1 Video Calls',
  },
  {
    id: 'friends',
    tabLabel: 'Friends & Circles',
    ctaLabel: 'Find Friends',
    primaryText:
      'Tired of missing real updates from people you actually know?\n\nOn Vibelife you can search People, Posts, and Creator Pages, pick any friend in your list to explore who they know, and discover mutual connections in People You May Know.\n\nInstall the free app directly to your home screen on Android, Huawei, iPhone, or Desktop.',
    headline: 'Find Friends & Mutual Circles on Vibelife',
    description: 'Search people, posts, and creator pages — free to join and install.',
    bullets: [
      'Search People, Posts & Creator Pages in one view',
      'Discover mutual friends via People You May Know',
      'Install free on Android, Huawei, iPhone & Desktop',
    ],
    hashtags: '#VibeLife #PeopleYouMayKnow #Community #SocialApp #FreeDownload',
    posterTagline: 'Search People, Posts & Pages · Mutual Friends · 100% Free App',
  },
];

const VIBE_LIFE_PAGE_BIO =
  'Vibe Life (Vibelife) — Free group video rooms with screen sharing, private 1-on-1 video calls, live broadcasts with stage guests, real-time chat, statuses, and social feeds on mobile & web.';

export const FacebookAdKit: React.FC = () => {
  const [selectedAngle, setSelectedAngle] = useState<AdAngleId>('launch');
  const [selectedFormat, setSelectedFormat] = useState<AdFormatId>('square');
  const [selectedBackdrop, setSelectedBackdrop] = useState<BackdropId>('commercial');
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [customHeadline, setCustomHeadline] = useState(AD_VARIANTS[0].headline);
  const [customTagline, setCustomTagline] = useState(AD_VARIANTS[0].posterTagline);
  const [customBulletsText, setCustomBulletsText] = useState(AD_VARIANTS[0].bullets.join('\n'));
  const [includeLogo, setIncludeLogo] = useState(true);
  const [includeGraphics, setIncludeGraphics] = useState(true);
  const [includeOldAdvert, setIncludeOldAdvert] = useState(true);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [imgBroken, setImgBroken] = useState(false);
  const [logoBroken, setLogoBroken] = useState(false);
  const [isExportingPoster, setIsExportingPoster] = useState(false);
  const [isExportingLogoPng, setIsExportingLogoPng] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const variant = AD_VARIANTS.find((v) => v.id === selectedAngle) || AD_VARIANTS[0];
  const format = AD_FORMATS[selectedFormat];

  const activeBackdropSrc =
    selectedBackdrop === 'uploaded' && uploadedPhotoUrl
      ? uploadedPhotoUrl
      : BACKDROP_SOURCES[selectedBackdrop === 'uploaded' ? 'commercial' : selectedBackdrop].src;

  const activeBullets = customBulletsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4);

  const handleSelectAngle = (angleId: AdAngleId) => {
    setSelectedAngle(angleId);
    const next = AD_VARIANTS.find((v) => v.id === angleId) || AD_VARIANTS[0];
    setCustomHeadline(next.headline);
    setCustomTagline(next.posterTagline);
    setCustomBulletsText(next.bullets.join('\n'));
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleUploadOldAdvertPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setExportStatus('Please choose an image file (PNG, JPG, or WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPhotoUrl(reader.result);
        setSelectedBackdrop('uploaded');
        setImgBroken(false);
        setExportStatus('Loaded your old advertisement photo into the studio canvas.');
      }
    };
    reader.readAsDataURL(file);
  };

  const loadImageSafe = (src: string): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });

  const handleDownloadTransparentBadgePng = async () => {
    setIsExportingLogoPng(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const logoImg = await loadImageSafe(OFFICIAL_LOGO_JPG);
      if (logoImg) {
        // Draw rounded square badge clipping with subtle glow rim
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(48, 48, 928, 928, 196);
        ctx.clip();
        ctx.drawImage(logoImg, 48, 48, 928, 928);
        ctx.restore();

        ctx.strokeStyle = '#00d2ff';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.roundRect(48, 48, 928, 928, 196);
        ctx.stroke();
      } else {
        // Fallback crisp vector badge
        const bgGrad = ctx.createLinearGradient(0, 0, 1024, 1024);
        bgGrad.addColorStop(0, '#0d1322');
        bgGrad.addColorStop(1, '#07090f');
        ctx.fillStyle = bgGrad;
        ctx.beginPath();
        ctx.roundRect(48, 48, 928, 928, 196);
        ctx.fill();

        const strokeGrad = ctx.createLinearGradient(250, 260, 774, 700);
        strokeGrad.addColorStop(0, '#00d2ff');
        strokeGrad.addColorStop(1, '#f5c542');
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = 68;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(300, 320);
        ctx.lineTo(512, 690);
        ctx.lineTo(724, 320);
        ctx.stroke();

        ctx.fillStyle = '#f4f6fb';
        ctx.font = '800 92px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('VIBE LIFE', 512, 855);
      }

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = 'Vibe-Life-Logo-1024x1024.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportStatus('Downloaded Vibe-Life-Logo-1024x1024.png');
    } finally {
      setIsExportingLogoPng(false);
    }
  };

  const renderCommercialPhotoDataUrl = async (targetFormatId: AdFormatId): Promise<string | null> => {
    const fmt = AD_FORMATS[targetFormatId];
    const canvas = document.createElement('canvas');
    canvas.width = fmt.width;
    canvas.height = fmt.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 1. Background fill
    ctx.fillStyle = '#07090f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const bgImg = await loadImageSafe(activeBackdropSrc);
    if (bgImg) {
      const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
      const canvasAspect = canvas.width / canvas.height;
      let sx = 0;
      let sy = 0;
      let sw = bgImg.naturalWidth;
      let sh = bgImg.naturalHeight;
      if (imgAspect > canvasAspect) {
        sw = bgImg.naturalHeight * canvasAspect;
        sx = (bgImg.naturalWidth - sw) / 2;
      } else {
        sh = bgImg.naturalWidth / canvasAspect;
        sy = (bgImg.naturalHeight - sh) / 2;
      }
      ctx.drawImage(bgImg, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    }

    // 2. Editorial dark scrims so old advert text stays crisp
    const topGrad = ctx.createLinearGradient(0, 0, 0, canvas.height * 0.34);
    topGrad.addColorStop(0, 'rgba(7, 9, 15, 0.88)');
    topGrad.addColorStop(1, 'rgba(7, 9, 15, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height * 0.34);

    const bottomGrad = ctx.createLinearGradient(0, canvas.height * 0.3, 0, canvas.height);
    bottomGrad.addColorStop(0, 'rgba(7, 9, 15, 0)');
    bottomGrad.addColorStop(0.42, 'rgba(7, 9, 15, 0.82)');
    bottomGrad.addColorStop(1, 'rgba(7, 9, 15, 0.97)');
    ctx.fillStyle = bottomGrad;
    ctx.fillRect(0, canvas.height * 0.3, canvas.width, canvas.height * 0.7);

    const pad = Math.round(canvas.width * 0.052);
    const isCover = targetFormatId === 'cover';

    // 3. Vibe Life Dynamic Graphics (cyan/gold border frame, architectural grid rails, audio waveform bars)
    if (includeGraphics) {
      // Subtle cyan-gold border rail
      const railGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      railGrad.addColorStop(0, 'rgba(0, 210, 255, 0.75)');
      railGrad.addColorStop(0.5, 'rgba(245, 197, 66, 0.45)');
      railGrad.addColorStop(1, 'rgba(0, 210, 255, 0.75)');
      ctx.strokeStyle = railGrad;
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

      // Corner ticks
      ctx.strokeStyle = '#f5c542';
      ctx.lineWidth = 5;
      const tick = 34;
      ctx.beginPath();
      ctx.moveTo(18, 18 + tick);
      ctx.lineTo(18, 18);
      ctx.lineTo(18 + tick, 18);
      ctx.moveTo(canvas.width - 18 - tick, canvas.height - 18);
      ctx.lineTo(canvas.width - 18, canvas.height - 18);
      ctx.lineTo(canvas.width - 18, canvas.height - 18 - tick);
      ctx.stroke();

      // Glowing waveform / signal bars top-right
      const waveX = canvas.width - pad - 150;
      const waveY = pad + 18;
      const heights = [16, 30, 44, 24, 52, 34, 20, 40, 28, 14];
      heights.forEach((h, idx) => {
        ctx.fillStyle = idx % 2 === 0 ? 'rgba(0, 210, 255, 0.85)' : 'rgba(245, 197, 66, 0.85)';
        ctx.beginPath();
        ctx.roundRect(waveX + idx * 14, waveY + (52 - h) / 2, 7, h, 4);
        ctx.fill();
      });
    }

    // 4. Vibe Life Logo Badge Top-Left
    if (includeLogo) {
      const badgeSize = isCover ? 104 : 116;
      const logoImg = await loadImageSafe(OFFICIAL_LOGO_JPG);
      if (logoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(pad, pad, badgeSize, badgeSize, 24);
        ctx.clip();
        ctx.drawImage(logoImg, pad, pad, badgeSize, badgeSize);
        ctx.restore();

        ctx.strokeStyle = '#00d2ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(pad, pad, badgeSize, badgeSize, 24);
        ctx.stroke();
      }

      const textX = pad + badgeSize + 20;
      ctx.fillStyle = '#00d2ff';
      ctx.font = `800 ${isCover ? 42 : 44}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText('VIBE LIFE', textX, pad + 48);

      ctx.fillStyle = '#f5c542';
      ctx.font = `700 ${isCover ? 20 : 21}px "DM Sans", system-ui, sans-serif`;
      ctx.fillText('100% FREE SOCIAL & GROUP VIDEO APP', textX, pad + 84);
    }

    // 5. Old Advertisement Typography, Feature Bullets & CTA
    if (includeOldAdvert) {
      const ctaH = isCover ? 60 : 68;
      const ctaY = canvas.height - pad - ctaH;
      const ctaW = isCover ? 300 : 330;

      // CTA Button
      ctx.fillStyle = '#00d2ff';
      ctx.beginPath();
      ctx.roundRect(pad, ctaY, ctaW, ctaH, 16);
      ctx.fill();

      ctx.fillStyle = '#050811';
      ctx.font = `800 ${isCover ? 23 : 26}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(variant.ctaLabel, pad + 32, ctaY + (isCover ? 38 : 43));

      ctx.fillStyle = '#c7d0e2';
      ctx.font = `600 ${isCover ? 20 : 21}px "DM Sans", system-ui, sans-serif`;
      ctx.fillText('Android · Huawei · iPhone · Web', pad + ctaW + 24, ctaY + (isCover ? 37 : 42));

      // Tagline right above CTA
      const taglineY = ctaY - (isCover ? 26 : 32);
      ctx.fillStyle = '#00d2ff';
      ctx.font = `700 ${isCover ? 21 : 23}px "DM Sans", system-ui, sans-serif`;
      ctx.fillText(customTagline, pad, taglineY);

      // Bullets above tagline
      const bulletStep = isCover ? 32 : 38;
      let cursorY = taglineY - (isCover ? 30 : 36);
      for (let i = activeBullets.length - 1; i >= 0; i -= 1) {
        const bText = `• ${activeBullets[i]}`;
        ctx.fillStyle = '#e6ebf5';
        ctx.font = `500 ${isCover ? 21 : 24}px "DM Sans", system-ui, sans-serif`;
        ctx.fillText(bText.slice(0, 76), pad, cursorY);
        cursorY -= bulletStep;
      }

      // Main Headline wrapped cleanly above bullets
      ctx.fillStyle = '#ffffff';
      const titleFontSize = isCover ? 44 : 48;
      ctx.font = `800 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const words = customHeadline.split(' ');
      const maxWidth = canvas.width - pad * 2;
      const lines: string[] = [];
      let current = '';
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && current) {
          lines.push(current);
          current = word;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);

      const lineHeight = Math.round(titleFontSize * 1.15);
      const headlineBaseY = cursorY - 12 - (lines.length - 1) * lineHeight;
      lines.forEach((line, idx) => {
        ctx.fillText(line, pad, headlineBaseY + idx * lineHeight);
      });
    }

    return canvas.toDataURL('image/png');
  };

  const handleDownloadCommercialPhoto = async (targetFormatId: AdFormatId = selectedFormat) => {
    setIsExportingPoster(true);
    setExportStatus(null);
    try {
      const dataUrl = await renderCommercialPhotoDataUrl(targetFormatId);
      if (!dataUrl) {
        setExportStatus('Unable to render commercial photo canvas.');
        return;
      }
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = AD_FORMATS[targetFormatId].fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportStatus(`Downloaded ${AD_FORMATS[targetFormatId].fileName} — ready to upload to Facebook!`);
    } finally {
      setIsExportingPoster(false);
    }
  };

  const fullFacebookPostText = `${customHeadline}\n\n${variant.primaryText}\n\nJoin free here: ${SHARED_APP_URL}\n\n${variant.hashtags}`;
  const facebookSharerUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(SHARED_APP_URL)}`;

  return (
    <section
      id="facebook-advert"
      className="border-t border-[#21293e] pt-12 space-y-8"
    >
      {/* 1. DOWNLOADABLE VIBE LIFE LOGO KIT */}
      <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#f5c542]">
              Official Brand Kit · Ready for Facebook Profile, Page &amp; Commercials
            </div>
            <h2 className="font-display font-bold text-xl sm:text-2xl text-[#f4f6fb]">
              Download the Vibe Life Logo
            </h2>
            <p className="text-xs sm:text-sm text-[#93a0ba] max-w-2xl">
              Download the official Vibe Life brand logo in high-resolution JPG, 1024×1024 PNG,
              scalable SVG vector, or the full ZIP kit with Facebook Page assets.
            </p>
          </div>

          <a
            href={apiUrl('/api/download/logo/pack')}
            download="Vibe-Life-Logo-And-Page-Kit.zip"
            className="min-h-[44px] px-5 rounded-xl bg-[#f5c542] text-[#050811] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <FileArchive className="w-4 h-4" />
            <span>Download Full Logo Kit (.zip)</span>
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          <div className="md:col-span-5 flex items-center gap-4 bg-[#161c2c] border border-[#21293e] rounded-xl p-4">
            <div className="w-24 h-24 rounded-2xl overflow-hidden border border-[#00d2ff]/50 bg-[#07090f] shrink-0">
              {!logoBroken ? (
                <img
                  src={OFFICIAL_LOGO_JPG}
                  alt="Official Vibe Life Brand Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoBroken(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={VECTOR_LOGO_SVG}
                  alt="Vibe Life Vector Crest Logo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain p-2"
                />
              )}
            </div>
            <div className="space-y-1 min-w-0">
              <div className="font-display font-bold text-base text-[#f4f6fb]">
                Vibe Life Official Emblem
              </div>
              <div className="text-xs text-[#93a0ba]">
                Square 1:1 · Facebook Profile &amp; Ad Watermark
              </div>
              <div className="text-[11px] text-[#00d2ff] font-medium">
                Cyan &amp; Gold Wave Crest
              </div>
            </div>
          </div>

          <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <a
              href={apiUrl('/api/download/logo/brand-jpg')}
              download="Vibe-Life-Official-Logo.jpg"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Logo (.jpg)</span>
            </a>

            <button
              type="button"
              onClick={handleDownloadTransparentBadgePng}
              disabled={isExportingLogoPng}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#161c2c] border border-[#00d2ff]/50 hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{isExportingLogoPng ? 'Saving...' : '1024px PNG'}</span>
            </button>

            <a
              href={apiUrl('/api/download/logo/svg')}
              download="Vibelife-Vector-Logo.svg"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#f5c542] text-xs font-semibold text-[#f4f6fb] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#f5c542] shrink-0" />
              <span>Vector (.svg)</span>
            </a>
          </div>
        </div>
      </div>

      {/* 2. COMMERCIAL PHOTO STUDIO (VIBE LIFE GRAPHICS + LOGO + OLD ADVERTISEMENT) */}
      <div className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-medium text-[#00d2ff] inline-flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5" />
              <span>Commercial Photo Studio · Old Advert + Logo + Graphics</span>
            </div>
            <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight text-[#f4f6fb]">
              Create Your Vibe Life Commercial Photo for Facebook
            </h2>
            <p className="text-sm text-[#93a0ba] leading-relaxed">
              Combine your commercial photo or uploaded old advert with Vibe Life graphics, the
              official Vibe Life logo, and the old advertisement layout—ready to post on Facebook.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[#101420] border border-[#21293e] rounded-xl p-1">
            {AD_VARIANTS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectAngle(item.id)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedAngle === item.id
                    ? 'bg-[#00d2ff] text-[#050811]'
                    : 'text-[#93a0ba] hover:text-white'
                }`}
              >
                {item.tabLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Main Split: Commercial Photo Preview (Left) + Studio Editor & Export (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Realistic Facebook Post + Commercial Photo Preview */}
          <div className="lg:col-span-6 bg-[#101420] border border-[#21293e] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#21293e] flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#c7d0e2]">
                Live Commercial Photo Preview
              </span>
              <div className="inline-flex bg-[#161c2c] border border-[#21293e] rounded-lg p-0.5 gap-0.5">
                {(Object.keys(AD_FORMATS) as AdFormatId[]).map((fmtKey) => (
                  <button
                    key={fmtKey}
                    type="button"
                    onClick={() => setSelectedFormat(fmtKey)}
                    className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      selectedFormat === fmtKey
                        ? 'bg-[#00d2ff] text-[#050811]'
                        : 'text-[#93a0ba] hover:text-white'
                    }`}
                  >
                    {AD_FORMATS[fmtKey].shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-5 bg-[#0b0e18]">
              <div className="bg-[#161c2c] border border-[#21293e] rounded-xl overflow-hidden">
                {/* FB Page Header */}
                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={OFFICIAL_LOGO_JPG}
                      alt="Vibe Life Page Avatar"
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border border-[#00d2ff]/60 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#f4f6fb] truncate">
                        Vibe Life
                      </div>
                      <div className="text-[11px] text-[#93a0ba]">
                        Facebook Page Post · Sponsored Ready
                      </div>
                    </div>
                  </div>
                </div>

                {/* Composite Commercial Photo Frame */}
                <div className={`relative w-full bg-[#07090f] overflow-hidden ${format.aspectClass}`}>
                  {!imgBroken ? (
                    <img
                      src={activeBackdropSrc}
                      alt="Vibe Life commercial photo preview"
                      referrerPolicy="no-referrer"
                      onError={() => setImgBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 gap-2 text-center">
                      <ImageIcon className="w-8 h-8 text-[#00d2ff]" />
                      <span className="text-xs text-[#c7d0e2]">Vibe Life Commercial Canvas</span>
                    </div>
                  )}

                  {/* Editorial Dark Contrast Scrim */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#07090f]/95 via-[#07090f]/35 to-[#07090f]/75 pointer-events-none"
                  />

                  {/* Vibe Life Graphics Overlay */}
                  {includeGraphics && (
                    <>
                      <div
                        aria-hidden="true"
                        className="absolute inset-2.5 border border-[#00d2ff]/60 pointer-events-none"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute top-4 right-4 flex items-center gap-1 pointer-events-none"
                      >
                        {[12, 22, 30, 18, 34, 24, 14].map((h, i) => (
                          <span
                            key={i}
                            style={{ height: `${h}px` }}
                            className={`w-1 rounded-full ${
                              i % 2 === 0 ? 'bg-[#00d2ff]' : 'bg-[#f5c542]'
                            }`}
                          />
                        ))}
                      </div>
                    </>
                  )}

                  {/* Vibe Life Logo Badge Top-Left */}
                  {includeLogo && (
                    <div className="absolute top-4 left-4 right-20 flex items-center gap-2.5 pointer-events-none">
                      <img
                        src={OFFICIAL_LOGO_JPG}
                        alt="Vibe Life Logo Overlay"
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-xl object-cover border border-[#00d2ff] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-display font-extrabold text-sm sm:text-base text-[#00d2ff] leading-none">
                          VIBE LIFE
                        </div>
                        <div className="text-[10px] font-bold text-[#f5c542] mt-1 truncate">
                          100% FREE SOCIAL &amp; GROUP VIDEO APP
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Old Advertisement Overlay */}
                  {includeOldAdvert && (
                    <div className="absolute bottom-4 left-4 right-4 space-y-2 pointer-events-none">
                      <div className="font-display font-extrabold text-sm sm:text-lg text-white leading-tight">
                        {customHeadline}
                      </div>
                      <ul className="space-y-0.5 text-[11px] text-[#e6ebf5]">
                        {activeBullets.map((line, i) => (
                          <li key={i} className="truncate">
                            • {line}
                          </li>
                        ))}
                      </ul>
                      <div className="text-[10px] font-bold text-[#00d2ff] truncate">
                        {customTagline}
                      </div>
                      <div className="pt-1 flex items-center gap-2.5">
                        <span className="px-3 py-1.5 rounded-lg bg-[#00d2ff] text-[#050811] text-[11px] font-extrabold">
                          {variant.ctaLabel}
                        </span>
                        <span className="text-[10px] font-semibold text-[#c7d0e2] truncate">
                          Android · Huawei · iPhone · Web
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* FB Link CTA Bar */}
                <div className="p-3.5 bg-[#101420] border-t border-[#21293e] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#93a0ba] truncate">
                      {SHARED_APP_HOST_LABEL}
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-[#f4f6fb] truncate">
                      {customHeadline}
                    </div>
                  </div>
                  <a
                    href={SHARED_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[34px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <span>{variant.ctaLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {/* FB Engagement Row */}
                <div className="px-3.5 py-2.5 border-t border-[#21293e] grid grid-cols-3 text-center text-xs text-[#93a0ba]">
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <ThumbsUp className="w-3.5 h-3.5" /> Like
                  </span>
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5" /> Comment
                  </span>
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <Share2 className="w-3.5 h-3.5" /> Share
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Backdrop Selector, Custom Upload, Graphics/Logo Toggles, Export & Copy */}
          <div className="lg:col-span-6 bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-4">
            {/* Backdrop Source */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#f4f6fb]">
                  1. Choose Photo Backdrop or Upload Old Advert Photo
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[32px] px-3 rounded-lg bg-[#161c2c] border border-[#00d2ff]/50 hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Old Advert Photo</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadOldAdvertPhoto}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(Object.keys(BACKDROP_SOURCES) as Array<Exclude<BackdropId, 'uploaded'>>).map(
                  (key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSelectedBackdrop(key);
                        setImgBroken(false);
                      }}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold text-left truncate cursor-pointer transition-colors ${
                        selectedBackdrop === key
                          ? 'bg-[#00d2ff]/15 border-[#00d2ff] text-[#00d2ff]'
                          : 'bg-[#161c2c] border-[#21293e] text-[#c7d0e2] hover:border-[#00d2ff]/60'
                      }`}
                    >
                      {BACKDROP_SOURCES[key].label}
                    </button>
                  )
                )}
              </div>
              {uploadedPhotoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBackdrop('uploaded');
                    setImgBroken(false);
                  }}
                  className={`w-full min-h-[36px] px-3 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                    selectedBackdrop === 'uploaded'
                      ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                      : 'bg-[#161c2c] border-[#21293e] text-[#c7d0e2]'
                  }`}
                >
                  Using Uploaded Custom / Old Advert Photo
                </button>
              )}
            </div>

            {/* Layers / Elements Toggles */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#21293e]">
              <button
                type="button"
                onClick={() => setIncludeLogo((v) => !v)}
                className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  includeLogo
                    ? 'bg-[#00d2ff]/15 border-[#00d2ff] text-[#00d2ff]'
                    : 'bg-[#161c2c] border-[#21293e] text-[#93a0ba]'
                }`}
              >
                {includeLogo ? 'Logo: ON' : 'Logo: OFF'}
              </button>
              <button
                type="button"
                onClick={() => setIncludeGraphics((v) => !v)}
                className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  includeGraphics
                    ? 'bg-[#f5c542]/15 border-[#f5c542] text-[#f5c542]'
                    : 'bg-[#161c2c] border-[#21293e] text-[#93a0ba]'
                }`}
              >
                {includeGraphics ? 'Graphics: ON' : 'Graphics: OFF'}
              </button>
              <button
                type="button"
                onClick={() => setIncludeOldAdvert((v) => !v)}
                className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  includeOldAdvert
                    ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                    : 'bg-[#161c2c] border-[#21293e] text-[#93a0ba]'
                }`}
              >
                {includeOldAdvert ? 'Old Advert: ON' : 'Old Advert: OFF'}
              </button>
            </div>

            {/* Editable Old Advertisement Headline & Bullets */}
            <div className="space-y-2.5 pt-2 border-t border-[#21293e]">
              <div>
                <label className="block text-[11px] font-semibold text-[#93a0ba] mb-1">
                  Advertisement Headline
                </label>
                <input
                  type="text"
                  value={customHeadline}
                  onChange={(e) => setCustomHeadline(e.target.value)}
                  maxLength={90}
                  className="w-full min-h-[40px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#93a0ba] mb-1">
                  Old Advertisement Highlights (1 per line)
                </label>
                <textarea
                  rows={3}
                  value={customBulletsText}
                  onChange={(e) => setCustomBulletsText(e.target.value)}
                  maxLength={240}
                  className="w-full bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl p-2.5 text-xs text-[#f4f6fb] outline-none resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#93a0ba] mb-1">
                  Feature Strip Tagline
                </label>
                <input
                  type="text"
                  value={customTagline}
                  onChange={(e) => setCustomTagline(e.target.value)}
                  maxLength={80}
                  className="w-full min-h-[38px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] outline-none"
                />
              </div>
            </div>

            {/* Export & Post Actions */}
            <div className="space-y-2.5 pt-2 border-t border-[#21293e]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleDownloadCommercialPhoto(selectedFormat)}
                  disabled={isExportingPoster}
                  className="min-h-[44px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>
                    {isExportingPoster ? 'Rendering PNG...' : 'Download Commercial Photo (.png)'}
                  </span>
                </button>

                <a
                  href={facebookSharerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166fe5] text-white text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>Post / Share on Facebook</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy('full', fullFacebookPostText)}
                  className="min-h-[36px] px-3 rounded-lg bg-[#161c2c] border border-[#f5c542]/50 hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'full' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Facebook Caption Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Full Facebook Post Text</span>
                    </>
                  )}
                </button>

                <a
                  href={apiUrl('/api/download/logo/backdrop')}
                  download="Vibelife-Commercial-Backdrop.jpg"
                  className="min-h-[36px] px-3 rounded-lg bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1.5"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#00d2ff]" />
                  <span>Clean Studio Photo (.jpg)</span>
                </a>
              </div>

              {exportStatus && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3 py-2 text-xs text-emerald-300">
                  {exportStatus}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. CREATE A FACEBOOK PAGE FOR VIBE LIFE */}
      <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              <span>Facebook Page Launchpad · Official Setup Kit</span>
            </div>
            <h3 className="font-display font-bold text-xl text-[#f4f6fb]">
              Create the Official Vibe Life Facebook Page
            </h3>
            <p className="text-xs sm:text-sm text-[#93a0ba] leading-relaxed">
              Facebook requires Page creation to start inside Facebook&apos;s official Page wizard.
              Use the 1-click Profile Logo, 16:9 Cover Photo, and copy-paste details below to launch
              your <strong className="text-[#f4f6fb]">Vibe Life</strong> Page in under 2 minutes—then
              publish your Commercial Photo directly from <strong className="text-[#00d2ff]">Search → Facebook &amp; Ads</strong>.
            </p>
          </div>

          <a
            href="https://www.facebook.com/pages/creation/"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166fe5] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            <span>Create Vibe Life Page on Facebook</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#93a0ba]">Page Name</span>
              <button
                type="button"
                onClick={() => handleCopy('pg-name', 'Vibe Life')}
                className="text-xs font-semibold text-[#00d2ff] hover:underline cursor-pointer"
              >
                {copiedKey === 'pg-name' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="text-sm font-bold text-[#f4f6fb]">Vibe Life</div>
          </div>

          <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#93a0ba]">Category</span>
              <button
                type="button"
                onClick={() => handleCopy('pg-cat', 'Social Media Agency')}
                className="text-xs font-semibold text-[#00d2ff] hover:underline cursor-pointer"
              >
                {copiedKey === 'pg-cat' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="text-sm font-semibold text-[#f4f6fb]">Social Media Agency · App</div>
          </div>

          <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#93a0ba]">Page Bio</span>
              <button
                type="button"
                onClick={() => handleCopy('pg-bio', VIBE_LIFE_PAGE_BIO)}
                className="text-xs font-semibold text-[#00d2ff] hover:underline cursor-pointer"
              >
                {copiedKey === 'pg-bio' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="text-xs text-[#c7d0e2] line-clamp-2">{VIBE_LIFE_PAGE_BIO}</div>
          </div>

          <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-2">
            <span className="text-[11px] font-semibold text-[#93a0ba] block">
              Page Cover &amp; Profile Images
            </span>
            <div className="flex flex-wrap gap-2">
              <a
                href={apiUrl('/api/download/logo/brand-jpg')}
                download="Vibe-Life-Official-Logo.jpg"
                className="text-xs font-semibold text-[#00d2ff] hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Profile Logo</span>
              </a>
              <button
                type="button"
                onClick={() => handleDownloadCommercialPhoto('cover')}
                className="text-xs font-semibold text-[#f5c542] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>16:9 Cover PNG</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
