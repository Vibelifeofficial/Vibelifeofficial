import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Eye,
  FileArchive,
  Layers,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { apiUrl, CLOUD_RUN_ORIGIN } from '../lib/apiBase';
import {
  CLOUDFLARE_COMPONENT_LIST,
  CLOUDFLARE_SITE_THEMES,
  DEFAULT_CLOUDFLARE_SITE_CONFIG,
  sanitizeProjectSlug,
  type CloudflareComponentId,
  type CloudflareSiteConfig,
  type CloudflareSiteThemeId,
} from './cloudflare/cloudflareSiteConfig';
import {
  VibelifeCfAdsShowcase,
  VibelifeCfAndroidCard,
  VibelifeCfCohostFooter,
  VibelifeCfCrossposting,
  VibelifeCfHero,
  VibelifeCfVideoRooms,
} from './cloudflare/CloudflareSiteSections';

interface CloudflareWebsiteBuilderProps {
  cohostDomains?: string[];
  onNotify?: (message: string) => void;
}

export const CloudflareWebsiteBuilder: React.FC<CloudflareWebsiteBuilderProps> = ({
  cohostDomains = [],
  onNotify,
}) => {
  const [config, setConfig] = useState<CloudflareSiteConfig>(DEFAULT_CLOUDFLARE_SITE_CONFIG);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [copiedWrangler, setCopiedWrangler] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<'site' | 'components' | null>(null);

  const activeSlug = useMemo(
    () => sanitizeProjectSlug(config.projectSlug),
    [config.projectSlug]
  );

  const selectedIds = useMemo(
    () =>
      CLOUDFLARE_COMPONENT_LIST.filter((c) => config.components[c.id]).map((c) => c.id),
    [config.components]
  );

  const toggleComponent = (id: CloudflareComponentId) => {
    setConfig((prev) => {
      const nextValue = !prev.components[id];
      const next = { ...prev.components, [id]: nextValue };
      const count = Object.values(next).filter(Boolean).length;
      if (count === 0) {
        onNotify?.('Keep at least one component enabled for your Cloudflare site.');
        return prev;
      }
      return { ...prev, components: next };
    });
  };

  const staticSiteDownloadUrl = useMemo(() => {
    const params = new URLSearchParams({
      siteName: config.siteName.trim() || 'VibeLife',
      projectSlug: activeSlug,
      headline: config.headline.trim() || DEFAULT_CLOUDFLARE_SITE_CONFIG.headline,
      tagline: config.tagline.trim() || DEFAULT_CLOUDFLARE_SITE_CONFIG.tagline,
      theme: config.theme,
      components: selectedIds.join(','),
    });
    return apiUrl(`/api/download/cloudflare-site?${params.toString()}`);
  }, [config.siteName, config.headline, config.tagline, config.theme, activeSlug, selectedIds]);

  const reactComponentsDownloadUrl = useMemo(() => {
    const params = new URLSearchParams({
      siteName: config.siteName.trim() || 'VibeLife',
      projectSlug: activeSlug,
      headline: config.headline.trim() || DEFAULT_CLOUDFLARE_SITE_CONFIG.headline,
      tagline: config.tagline.trim() || DEFAULT_CLOUDFLARE_SITE_CONFIG.tagline,
      theme: config.theme,
      components: selectedIds.join(','),
    });
    return apiUrl(`/api/download/cloudflare-components?${params.toString()}`);
  }, [config.siteName, config.headline, config.tagline, config.theme, activeSlug, selectedIds]);

  const wranglerSnippet = `name = "${activeSlug}"\ncompatibility_date = "2026-12-01"\npages_build_output_dir = "dist"`;

  const handleCopyWrangler = async () => {
    try {
      await navigator.clipboard.writeText(wranglerSnippet);
      setCopiedWrangler(true);
      setTimeout(() => setCopiedWrangler(false), 2000);
      onNotify?.('wrangler.toml copied.');
    } catch {
      onNotify?.('Copy blocked by browser.');
    }
  };

  const handleBlobZipDownload = async (
    kind: 'site' | 'components',
    url: string,
    fileName: string
  ) => {
    setDownloadingKey(kind);
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      onNotify?.(`Downloaded ${fileName}.`);
    } catch {
      onNotify?.('ZIP download failed—please ensure you are connected to the latest VibeLife server.');
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <section
      id="cloudflare-component-builder"
      className="border-t border-[#21293e] pt-12 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <div className="text-xs font-semibold text-[#00d2ff] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            <span>Cloudflare Pages Component Studio · Free Direct Upload &amp; React Kit</span>
          </div>
          <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight text-[#f4f6fb]">
            Build your VibeLife website components for Cloudflare
          </h2>
          <p className="text-sm text-[#93a0ba] leading-relaxed">
            Pick the sections you want, customize your headline and theme, preview live, and export either a{' '}
            <strong className="text-[#f4f6fb]">fast lightweight Cloudflare Site (.zip)</strong> for direct upload from phone or desktop, or the{' '}
            <strong className="text-[#f4f6fb]">React Components Kit (.zip)</strong> for GitHub → Cloudflare Pages.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#101420] border border-[#21293e] rounded-xl p-1 self-start">
          <button
            type="button"
            onClick={() => setPreviewMode('desktop')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              previewMode === 'desktop'
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'text-[#93a0ba] hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode('mobile')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              previewMode === 'mobile'
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'text-[#93a0ba] hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Portrait</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Component Controls & Export Actions */}
        <div className="lg:col-span-5 bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[#f5c542]">
              01. Site Identity &amp; Free Cloudflare Subdomain
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#93a0ba] mb-1">
                  Brand / Site Name
                </label>
                <input
                  type="text"
                  value={config.siteName}
                  onChange={(e) => setConfig((p) => ({ ...p, siteName: e.target.value.slice(0, 40) }))}
                  placeholder="VibeLife"
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs text-[#f4f6fb] focus:outline-none focus:border-[#00d2ff]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#93a0ba] mb-1">
                  Cloudflare Project Name
                </label>
                <input
                  type="text"
                  value={config.projectSlug}
                  onChange={(e) => setConfig((p) => ({ ...p, projectSlug: e.target.value.slice(0, 48) }))}
                  placeholder="vibelife-live"
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-mono-tabular text-[#00d2ff] focus:outline-none focus:border-[#00d2ff]"
                />
              </div>
            </div>

            <div className="text-[11px] text-[#93a0ba]">
              Live Cloudflare URL:{' '}
              <span className="font-mono-tabular text-[#00d2ff]">
                https://{activeSlug}.pages.dev
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#93a0ba] mb-1">
                Hero Headline
              </label>
              <input
                type="text"
                value={config.headline}
                onChange={(e) => setConfig((p) => ({ ...p, headline: e.target.value.slice(0, 110) }))}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs text-[#f4f6fb] focus:outline-none focus:border-[#00d2ff]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#93a0ba] mb-1">
                Tagline
              </label>
              <textarea
                rows={2}
                value={config.tagline}
                onChange={(e) => setConfig((p) => ({ ...p, tagline: e.target.value.slice(0, 220) }))}
                className="w-full px-3 py-2 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs text-[#f4f6fb] focus:outline-none focus:border-[#00d2ff] resize-none"
              />
            </div>

            <div>
              <span className="block text-[11px] font-medium text-[#93a0ba] mb-1.5">
                Theme Palette
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(CLOUDFLARE_SITE_THEMES) as CloudflareSiteThemeId[]).map((tid) => {
                  const t = CLOUDFLARE_SITE_THEMES[tid];
                  const active = config.theme === tid;
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, theme: tid }))}
                      className={`min-h-[36px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-[#161c2c] text-[#f4f6fb] border-[#00d2ff]'
                          : 'bg-[#161c2c]/60 text-[#93a0ba] border-[#21293e] hover:text-white'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.accent }}
                      />
                      <span className="truncate">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Component Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-[#21293e]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#00d2ff]">
                02. Website Components ({selectedIds.length}/{CLOUDFLARE_COMPONENT_LIST.length})
              </span>
            </div>

            <div className="space-y-2">
              {CLOUDFLARE_COMPONENT_LIST.map((comp) => {
                const enabled = config.components[comp.id];
                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => toggleComponent(comp.id)}
                    className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                      enabled
                        ? 'bg-[#161c2c] border-[#00d2ff]/50'
                        : 'bg-[#0b0f18] border-[#21293e] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#f4f6fb] flex items-center gap-2">
                        <span>{comp.label}</span>
                        <span className="text-[10px] font-mono-tabular text-[#93a0ba]">
                          {comp.fileName}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#93a0ba] mt-0.5 leading-snug">
                        {comp.description}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                        enabled
                          ? 'bg-[#00d2ff] text-[#050811]'
                          : 'bg-[#161c2c] border border-[#21293e]'
                      }`}
                    >
                      {enabled && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Export Buttons */}
          <div className="space-y-2.5 pt-2 border-t border-[#21293e]">
            <button
              type="button"
              disabled={downloadingKey !== null}
              onClick={() =>
                handleBlobZipDownload(
                  'site',
                  staticSiteDownloadUrl,
                  `Vibelife-Cloudflare-Site-${activeSlug}.zip`
                )
              }
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              <FileArchive className="w-4 h-4 shrink-0" />
              <span>
                {downloadingKey === 'site'
                  ? 'Preparing Lightweight Site ZIP...'
                  : 'Download Lightweight Cloudflare Site (.zip)'}
              </span>
            </button>

            <button
              type="button"
              disabled={downloadingKey !== null}
              onClick={() =>
                handleBlobZipDownload(
                  'components',
                  reactComponentsDownloadUrl,
                  `Vibelife-Cloudflare-React-Components-${activeSlug}.zip`
                )
              }
              className="w-full min-h-[40px] px-4 rounded-xl bg-[#161c2c] border border-[#f5c542]/50 hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Code2 className="w-4 h-4 shrink-0" />
              <span>
                {downloadingKey === 'components'
                  ? 'Preparing React Kit ZIP...'
                  : 'Download React Components + Wrangler (.zip)'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopyWrangler}
              className="w-full min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[11px] font-semibold text-[#c7d0e2] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedWrangler ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#00d2ff]" />
              )}
              <span>{copiedWrangler ? 'wrangler.toml copied!' : 'Copy wrangler.toml Config'}</span>
            </button>
          </div>
        </div>

        {/* Right: Live Preview of Assembled Cloudflare Components */}
        <div className="lg:col-span-7 bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f6fb]">
              <Eye className="w-4 h-4 text-[#00d2ff]" />
              <span>Live Preview · Ready for Cloudflare Pages</span>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#93a0ba]">
              {previewMode === 'mobile' ? 'Portrait 9:16 Phone View' : 'Desktop Responsive View'}
            </span>
          </div>

          <div
            className={`rounded-2xl bg-[#07090f] border border-[#21293e] p-4 sm:p-5 space-y-4 transition-all ${
              previewMode === 'mobile' ? 'max-w-[380px] mx-auto' : 'w-full'
            }`}
          >
            {config.components.hero && (
              <VibelifeCfHero
                config={config}
                backendOrigin={CLOUD_RUN_ORIGIN}
                compact={previewMode === 'mobile'}
              />
            )}
            {config.components.crossposting && (
              <VibelifeCfCrossposting
                config={config}
                backendOrigin={CLOUD_RUN_ORIGIN}
                compact={previewMode === 'mobile'}
              />
            )}
            {config.components.video_rooms && (
              <VibelifeCfVideoRooms
                config={config}
                backendOrigin={CLOUD_RUN_ORIGIN}
                compact={previewMode === 'mobile'}
              />
            )}
            {config.components.ads_studio && (
              <VibelifeCfAdsShowcase
                config={config}
                backendOrigin={CLOUD_RUN_ORIGIN}
                compact={previewMode === 'mobile'}
              />
            )}
            {config.components.android_app && (
              <VibelifeCfAndroidCard
                config={config}
                backendOrigin={CLOUD_RUN_ORIGIN}
                compact={previewMode === 'mobile'}
              />
            )}
            {config.components.cohost_footer && (
              <VibelifeCfCohostFooter
                config={config}
                backendOrigin={CLOUD_RUN_ORIGIN}
                cohostDomains={cohostDomains}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
