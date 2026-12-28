import React from 'react';
import {
  Download,
  Megaphone,
  Music2,
  Presentation,
  Radio,
  Share2,
  Smartphone,
  Sparkles,
  Video,
} from 'lucide-react';
import {
  CLOUDFLARE_SITE_THEMES,
  sanitizeProjectSlug,
  type CloudflareSiteConfig,
} from './cloudflareSiteConfig';

interface SectionProps {
  config: CloudflareSiteConfig;
  backendOrigin: string;
  compact?: boolean;
}

export const VibelifeCfHero: React.FC<SectionProps> = ({
  config,
  backendOrigin,
  compact = false,
}) => {
  const theme = CLOUDFLARE_SITE_THEMES[config.theme];
  const siteName = config.siteName.trim() || 'VibeLife';

  return (
    <section
      className="rounded-2xl border p-5 sm:p-7 space-y-4"
      style={{ backgroundColor: theme.surface, borderColor: theme.border }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: theme.accent }}
          />
          <span className="font-display font-bold text-sm text-[#f4f6fb]">
            {siteName}
          </span>
        </div>
        <span className="text-[11px] font-mono-tabular text-[#93a0ba]">
          https://{sanitizeProjectSlug(config.projectSlug)}.pages.dev
        </span>
      </div>

      <div className="space-y-2.5">
        <h3
          className={`font-display font-extrabold tracking-tight text-[#f4f6fb] leading-tight ${
            compact ? 'text-xl' : 'text-2xl sm:text-3xl'
          }`}
        >
          {config.headline || 'Social Feeds, Portrait Video Rooms & Live Broadcasts'}
        </h3>
        <p className="text-xs sm:text-sm text-[#c7d0e2] leading-relaxed max-w-2xl">
          {config.tagline}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <a
          href={`${backendOrigin}/today`}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[38px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 text-[#050811] hover:opacity-90"
          style={{ backgroundColor: theme.accent }}
        >
          <Video className="w-3.5 h-3.5" />
          <span>Join Video Room</span>
        </a>
        <a
          href={`${backendOrigin}/app`}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[38px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 bg-[#161c2c] border text-[#f4f6fb]"
          style={{ borderColor: theme.border }}
        >
          <Sparkles className="w-3.5 h-3.5" style={{ color: theme.secondary }} />
          <span>Open Live Feed</span>
        </a>
      </div>
    </section>
  );
};

export const VibelifeCfCrossposting: React.FC<SectionProps> = ({
  config,
  backendOrigin,
}) => {
  const theme = CLOUDFLARE_SITE_THEMES[config.theme];

  return (
    <section
      className="rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      style={{ backgroundColor: theme.surface, borderColor: theme.border }}
    >
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold" style={{ color: theme.accent }}>
          1-Post Auto Cross-Posting · Facebook Page &amp; Instagram
        </div>
        <h4 className="font-display font-bold text-base text-[#f4f6fb] flex items-center gap-2">
          <Share2 className="w-4 h-4 text-[#1877F2]" />
          <span>Publish Once on {config.siteName.trim() || 'VibeLife'}, Auto-Post to Facebook</span>
        </h4>
        <p className="text-xs text-[#93a0ba] max-w-lg">
          Link your Facebook Page and Instagram Business account once—every feed post and photo publishes automatically with your VibeLife invite link attached.
        </p>
      </div>
      <a
        href={`${backendOrigin}/feed`}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-[38px] px-4 rounded-xl bg-[#1877F2] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 hover:opacity-90"
      >
        <Share2 className="w-3.5 h-3.5" />
        <span>Open Cross-Post Feed</span>
      </a>
    </section>
  );
};

export const VibelifeCfVideoRooms: React.FC<SectionProps> = ({
  config,
  backendOrigin,
}) => {
  const theme = CLOUDFLARE_SITE_THEMES[config.theme];

  return (
    <section
      className="rounded-2xl border p-5 space-y-4"
      style={{ backgroundColor: theme.surface, borderColor: theme.border }}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold" style={{ color: theme.accent }}>
            9:16 Portrait Video · Host Music · Presentations
          </div>
          <h4 className="font-display font-bold text-base text-[#f4f6fb] mt-0.5">
            Live Video Rooms, 1-on-1 Calls &amp; Go Live
          </h4>
        </div>
        <Radio className="w-5 h-5 shrink-0" style={{ color: theme.accent }} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3 space-y-1">
          <div className="font-semibold text-[#f4f6fb] flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5" style={{ color: theme.accent }} />
            <span>9:16 Portrait Video</span>
          </div>
          <p className="text-[#93a0ba] text-[11px]">
            Mobile-first portrait tiles with 1-click 16:9 landscape expansion.
          </p>
        </div>

        <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3 space-y-1">
          <div className="font-semibold text-[#f4f6fb] flex items-center gap-1.5">
            <Music2 className="w-3.5 h-3.5" style={{ color: theme.secondary }} />
            <span>Waiting-Room Music</span>
          </div>
          <p className="text-[#93a0ba] text-[11px]">
            Play ambient tracks or MP3 audio while waiting for participants.
          </p>
        </div>

        <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3 space-y-1">
          <div className="font-semibold text-[#f4f6fb] flex items-center gap-1.5">
            <Presentation className="w-3.5 h-3.5 text-emerald-400" />
            <span>PowerPoint &amp; Outlook</span>
          </div>
          <p className="text-[#93a0ba] text-[11px]">
            Share desktop screens or upload .pptx &amp; Outlook invites in-call.
          </p>
        </div>
      </div>

      <div>
        <a
          href={`${backendOrigin}/live`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-semibold hover:underline inline-flex items-center gap-1"
          style={{ color: theme.accent }}
        >
          <span>Launch Live Lounge &amp; Video Rooms →</span>
        </a>
      </div>
    </section>
  );
};

export const VibelifeCfAdsShowcase: React.FC<SectionProps> = ({
  config,
  backendOrigin,
}) => {
  const theme = CLOUDFLARE_SITE_THEMES[config.theme];

  return (
    <section
      className="rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      style={{ backgroundColor: theme.surface, borderColor: theme.border }}
    >
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold" style={{ color: theme.secondary }}>
          9:16 Free Community Promos
        </div>
        <h4 className="font-display font-bold text-base text-[#f4f6fb]">
          Free Promo Creator Studio
        </h4>
        <p className="text-xs text-[#93a0ba] max-w-lg">
          Design 9:16 portrait promos with custom images, export high-resolution PNG creatives, and publish free to the live feed.
        </p>
      </div>
      <a
        href={`${backendOrigin}/feed`}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-[38px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 text-[#050811] hover:opacity-90"
        style={{ backgroundColor: theme.secondary }}
      >
        <Megaphone className="w-3.5 h-3.5" />
        <span>Create Free Promo</span>
      </a>
    </section>
  );
};

export const VibelifeCfAndroidCard: React.FC<SectionProps> = ({
  config,
  backendOrigin,
}) => {
  const theme = CLOUDFLARE_SITE_THEMES[config.theme];

  return (
    <section
      className="rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      style={{ backgroundColor: theme.surface, borderColor: theme.border }}
    >
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold text-emerald-400">
          Free Mobile &amp; Android Ready ($0)
        </div>
        <h4 className="font-display font-bold text-base text-[#f4f6fb] flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-emerald-400" />
          <span>Install on Android or Download APK Source</span>
        </h4>
        <p className="text-xs text-[#93a0ba] max-w-lg">
          Install immediately via Chrome Add to Home Screen or download the Kotlin Android Studio &amp; GitHub APK project.
        </p>
      </div>
      <a
        href={`${backendOrigin}/api/download/android-app`}
        download="Vibelife-Android-App-Project.zip"
        className="min-h-[38px] px-4 rounded-xl bg-[#161c2c] border text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 shrink-0"
        style={{ borderColor: theme.border }}
      >
        <Download className="w-3.5 h-3.5 text-emerald-400" />
        <span>Android App (.zip)</span>
      </a>
    </section>
  );
};

export const VibelifeCfCohostFooter: React.FC<SectionProps & { cohostDomains?: string[] }> = ({
  config,
  cohostDomains = [],
}) => {
  const theme = CLOUDFLARE_SITE_THEMES[config.theme];
  const slug = sanitizeProjectSlug(config.projectSlug);

  return (
    <footer
      className="rounded-2xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#93a0ba]"
      style={{ backgroundColor: theme.surface, borderColor: theme.border }}
    >
      <div>
        <strong className="text-[#f4f6fb]">{config.siteName.trim() || 'VibeLife'}</strong> · Hosted free on Cloudflare Pages (
        <span className="font-mono-tabular" style={{ color: theme.accent }}>
          {slug}.pages.dev
        </span>
        )
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {cohostDomains.slice(0, 3).map((d) => (
          <span
            key={d}
            className="px-2 py-0.5 rounded-md bg-[#161c2c] border border-[#21293e] text-[11px] font-mono-tabular text-[#c7d0e2]"
          >
            {d}
          </span>
        ))}
        {cohostDomains.length === 0 && (
          <span className="text-[11px] text-[#93a0ba]">Free SSL · Global Edge CDN</span>
        )}
      </div>
    </footer>
  );
};
