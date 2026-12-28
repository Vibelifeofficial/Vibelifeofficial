import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Download,
  ExternalLink,
  ImagePlus,
  Megaphone,
  Trash2,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/apiBase';
import { createAdInFirestore, resizeImageFileToDataUrl } from '../lib/vibeStore';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import type {
  RegisteredMember,
  VibeAd,
  VibeAdFormat,
  VibeAdPlan,
  VibeAdPlanId,
  VibeAdTheme,
} from '../types/vibe';

export const DEFAULT_AD_PLANS: VibeAdPlan[] = [
  {
    id: '1_week',
    weeks: 1,
    days: 7,
    label: '1 Week',
    priceZar: 0,
    priceCents: 0,
    currency: 'ZAR',
    savingsLabel: 'Free while growing',
  },
  {
    id: '2_weeks',
    weeks: 2,
    days: 14,
    label: '2 Weeks',
    priceZar: 0,
    priceCents: 0,
    currency: 'ZAR',
    savingsLabel: 'Free while growing',
  },
  {
    id: '3_weeks',
    weeks: 3,
    days: 21,
    label: '3 Weeks',
    priceZar: 0,
    priceCents: 0,
    currency: 'ZAR',
    savingsLabel: 'Free while growing',
  },
  {
    id: '4_weeks',
    weeks: 4,
    days: 28,
    label: '4 Weeks',
    priceZar: 0,
    priceCents: 0,
    currency: 'ZAR',
    savingsLabel: 'Free while growing',
  },
];

interface AdCreatorModalProps {
  isOpen: boolean;
  initialPlanId?: VibeAdPlanId;
  authMember: RegisteredMember | null;
  firebaseUser?: User | null;
  getAuthToken: () => Promise<string | null>;
  isDataSaverActive?: boolean;
  onClose: () => void;
  onRequireAuth: () => void;
  onAdCreated: (ad: VibeAd) => void;
  onNotify: (message: string) => void;
}

const AD_FORMAT_OPTIONS: Array<{
  id: VibeAdFormat;
  label: string;
  sizeLabel: string;
  width: number;
  height: number;
  aspectClass: string;
}> = [
  {
    id: 'portrait_9_16',
    label: '9:16 Portrait',
    sizeLabel: '1080×1920',
    width: 1080,
    height: 1920,
    aspectClass: 'aspect-[9/16] max-w-[260px]',
  },
  {
    id: 'portrait_4_5',
    label: '4:5 Feed Portrait',
    sizeLabel: '1080×1350',
    width: 1080,
    height: 1350,
    aspectClass: 'aspect-[4/5] max-w-[300px]',
  },
  {
    id: 'square_1_1',
    label: '1:1 Square',
    sizeLabel: '1080×1080',
    width: 1080,
    height: 1080,
    aspectClass: 'aspect-square max-w-[320px]',
  },
  {
    id: 'cover_16_9',
    label: '16:9 Banner',
    sizeLabel: '1280×720',
    width: 1280,
    height: 720,
    aspectClass: 'aspect-video w-full',
  },
];

const AD_THEMES: Array<{
  id: VibeAdTheme;
  label: string;
  bgClass: string;
  accentHex: string;
  gradientStart: string;
  gradientEnd: string;
}> = [
  {
    id: 'obsidian_cyan',
    label: 'Cyan Night',
    bgClass: 'from-[#081224] via-[#0d1c36] to-[#050811]',
    accentHex: '#00d2ff',
    gradientStart: '#081224',
    gradientEnd: '#00d2ff',
  },
  {
    id: 'gold_prestige',
    label: 'Gold Studio',
    bgClass: 'from-[#1b1407] via-[#261c0b] to-[#080a10]',
    accentHex: '#f5c542',
    gradientStart: '#1f1607',
    gradientEnd: '#f5c542',
  },
  {
    id: 'emerald_live',
    label: 'Emerald Signal',
    bgClass: 'from-[#061d17] via-[#0b2a22] to-[#050811]',
    accentHex: '#34d399',
    gradientStart: '#061d17',
    gradientEnd: '#34d399',
  },
  {
    id: 'midnight_violet',
    label: 'Royal Indigo',
    bgClass: 'from-[#160f2b] via-[#1f163d] to-[#07090f]',
    accentHex: '#a78bfa',
    gradientStart: '#160f2b',
    gradientEnd: '#a78bfa',
  },
];

const CATEGORY_OPTIONS = [
  'Live Training',
  'Video Room',
  'Product Drop',
  'Community Event',
  'Business Service',
];

const CTA_OPTIONS = [
  'Join Now',
  'Learn More',
  'Register Free',
  'Open Link',
  'Book Session',
];

export function isSafeAdHref(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function AdCreatorModal({
  isOpen,
  initialPlanId = '1_week',
  authMember,
  firebaseUser,
  getAuthToken,
  isDataSaverActive = false,
  onClose,
  onRequireAuth,
  onAdCreated,
  onNotify,
}: AdCreatorModalProps) {
  const [brandName, setBrandName] = useState(authMember?.displayName || 'VibeLife Creator');
  const [headline, setHeadline] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState(CATEGORY_OPTIONS[0]);
  const [ctaLabel, setCtaLabel] = useState(CTA_OPTIONS[0]);
  const [targetUrl, setTargetUrl] = useState('/today');
  const [format, setFormat] = useState<VibeAdFormat>('portrait_9_16');
  const [theme, setTheme] = useState<VibeAdTheme>('obsidian_cyan');
  const [planId, setPlanId] = useState<VibeAdPlanId>(initialPlanId);
  const [imageData, setImageData] = useState<string | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPlanId(initialPlanId);
    if (authMember?.displayName && brandName === 'VibeLife Creator') {
      setBrandName(authMember.displayName);
    }
  }, [isOpen, initialPlanId, authMember?.displayName, brandName]);

  if (!isOpen) return null;

  const plans = DEFAULT_AD_PLANS;
  const activePlan = plans.find((p) => p.id === planId) || plans[0];

  const activeFormatMeta =
    AD_FORMAT_OPTIONS.find((f) => f.id === format) || AD_FORMAT_OPTIONS[0];
  const activeThemeMeta = AD_THEMES.find((t) => t.id === theme) || AD_THEMES[0];

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const resized = isDataSaverActive
        ? await resizeImageFileToDataUrl(file, 720, 0.65)
        : await resizeImageFileToDataUrl(file, 1080, 0.82);
      setImageData(resized);
    } catch {
      onNotify('Could not process that image file.');
    }
    e.target.value = '';
  };

  const handleDownloadAdPng = async () => {
    setIsExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = activeFormatMeta.width;
      canvas.height = activeFormatMeta.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, activeThemeMeta.gradientStart);
      grad.addColorStop(1, '#050811');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (imageData) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            ctx.globalAlpha = 0.55;
            ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
            ctx.globalAlpha = 1;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = imageData;
        });
      }

      const overlay = ctx.createLinearGradient(0, canvas.height * 0.25, 0, canvas.height);
      overlay.addColorStop(0, 'rgba(5, 8, 17, 0.15)');
      overlay.addColorStop(1, 'rgba(5, 8, 17, 0.92)');
      ctx.fillStyle = overlay;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const pad = Math.round(canvas.width * 0.08);
      ctx.fillStyle = activeThemeMeta.accentHex;
      ctx.font = `700 ${Math.round(canvas.width * 0.032)}px system-ui, sans-serif`;
      ctx.fillText(
        `${(brandName || 'VibeLife').toUpperCase()} · SPONSORED · ${category.toUpperCase()}`,
        pad,
        pad + 30
      );

      ctx.fillStyle = '#f4f6fb';
      const titleFontSize = Math.round(canvas.width * 0.068);
      ctx.font = `800 ${titleFontSize}px system-ui, sans-serif`;
      const words = (headline || 'Host Live Video Training Free on VibeLife').split(/\s+/);
      const lines: string[] = [];
      let current = '';
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > canvas.width - pad * 2) {
          if (current) lines.push(current);
          current = word;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);

      let y = Math.round(canvas.height * 0.58);
      for (const line of lines.slice(0, 4)) {
        ctx.fillText(line, pad, y);
        y += titleFontSize * 1.18;
      }

      ctx.fillStyle = '#cbd5e1';
      const bodyFontSize = Math.round(canvas.width * 0.036);
      ctx.font = `500 ${bodyFontSize}px system-ui, sans-serif`;
      const bodyWords = (
        body || 'Portrait video rooms, waiting-room music, and live PowerPoint & Outlook presentations.'
      ).split(/\s+/);
      const bodyLines: string[] = [];
      let bCurrent = '';
      for (const word of bodyWords) {
        const test = bCurrent ? `${bCurrent} ${word}` : word;
        if (ctx.measureText(test).width > canvas.width - pad * 2) {
          if (bCurrent) bodyLines.push(bCurrent);
          bCurrent = word;
        } else {
          bCurrent = test;
        }
      }
      if (bCurrent) bodyLines.push(bCurrent);

      y += 18;
      for (const bl of bodyLines.slice(0, 4)) {
        ctx.fillText(bl, pad, y);
        y += bodyFontSize * 1.35;
      }

      const btnW = Math.min(canvas.width - pad * 2, 460);
      const btnH = 88;
      const btnY = canvas.height - pad - btnH;
      ctx.fillStyle = activeThemeMeta.accentHex;
      ctx.beginPath();
      ctx.roundRect(pad, btnY, btnW, btnH, 20);
      ctx.fill();

      ctx.fillStyle = '#050811';
      ctx.font = `800 ${Math.round(canvas.width * 0.038)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ctaLabel || 'Learn More', pad + btnW / 2, btnY + btnH / 2);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `VibeLife-Ad-${format}.png`;
      a.click();
      onNotify(`Ad creative (${activeFormatMeta.sizeLabel} PNG) downloaded.`);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePublishAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    if (headline.trim().length < 3) {
      setErrorMsg('Enter an ad headline (at least 3 characters).');
      return;
    }
    if (body.trim().length < 5) {
      setErrorMsg('Enter short ad copy describing your event, product, or service.');
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/ads'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({
          brandName: brandName.trim() || authMember.displayName,
          headline: headline.trim(),
          body: body.trim(),
          category,
          ctaLabel,
          targetUrl: targetUrl.trim() || '/today',
          format,
          theme,
          planId: activePlan.id,
          ...(imageData ? { imageData } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        onRequireAuth();
        return;
      }
      if (!res.ok || !data?.ad) {
        setErrorMsg(data?.error || 'Could not create ad campaign right now.');
        return;
      }

      const createdAd = data.ad as VibeAd;

      if (
        firebaseUser &&
        (createdAd.billingStatus === 'paid' || createdAd.billingStatus === 'pending_payment')
      ) {
        await createAdInFirestore(firebaseUser, {
          id: createdAd.id,
          brandName: createdAd.brandName,
          headline: createdAd.headline,
          body: createdAd.body,
          ctaLabel: createdAd.ctaLabel,
          targetUrl: createdAd.targetUrl,
          category: createdAd.category,
          format: createdAd.format,
          theme: createdAd.theme,
          planId: activePlan.id,
          billingStatus: createdAd.billingStatus,
          expiresAtMs: createdAd.expiresAtMs,
          ...(createdAd.imageData ? { imageData: createdAd.imageData } : {}),
        }).catch(() => null);
      }

      onAdCreated(createdAd);
      setHeadline('');
      setBody('');
      setImageData(undefined);
      onNotify(
        createdAd.billingStatus === 'paid'
          ? `Ad campaign published live for ${activePlan.label} (${activePlan.days} days)!`
          : `Ad submitted as pending (${activePlan.label}) until payment confirmation or admin approval.`
      );
      onClose();
    } catch {
      setErrorMsg('Network error while creating ad campaign.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 sm:p-6 my-auto space-y-5 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#1E3252] pb-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5">
              <Megaphone className="w-4 h-4" />
              <span>VibeLife Promo Studio · Free While Growing</span>
            </div>
            <h2 className="font-display font-bold text-xl text-[#f4f6fb]">
              Create a Free Community Promo
            </h2>
            <p className="text-xs text-[#93a0ba]">
              All VibeLife features and promotions are 100% free with no ad payments while our community grows.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Ad Creator"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#13223A] border border-[#1E3252] text-[#93a0ba] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Form */}
          <form onSubmit={handlePublishAd} className="lg:col-span-7 space-y-4">
            {/* Free Campaign Duration Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#f4f6fb]">
                  Promo Duration
                </span>
                <span className="font-mono-tabular text-emerald-400">
                  100% Free ($0 / R0)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {plans.map((plan) => {
                  const selected = plan.id === activePlan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setPlanId(plan.id)}
                      aria-pressed={selected}
                      className={`min-h-[64px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between ${
                        selected
                          ? 'bg-[#f5c542]/12 border-[#f5c542] text-[#f4f6fb]'
                          : 'bg-[#13223A] border-[#1E3252] text-[#93a0ba] hover:border-[#00d2ff]/60 hover:text-[#f4f6fb]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-1 w-full">
                        <span className="text-xs font-semibold whitespace-nowrap">
                          {plan.label}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            selected ? 'text-[#f5c542]' : 'text-emerald-400'
                          }`}
                        >
                          Free
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#93a0ba]">
                        {plan.days} days
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#c7d0e2] mb-1">
                  Brand / Creator Name
                </label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. VibeLife Academy"
                  className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#c7d0e2] mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c7d0e2] mb-1">
                Headline
              </label>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                maxLength={100}
                required
                placeholder="e.g. Join Live Coaching & Business Workshop This Friday"
                className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c7d0e2] mb-1">
                Ad Copy
              </label>
              <textarea
                rows={3}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={320}
                required
                placeholder="Describe your event, offer, or product clearly..."
                className="w-full bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl p-3 text-sm text-[#f4f6fb] resize-none outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#c7d0e2] mb-1">
                  Action Button Label
                </label>
                <select
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                >
                  {CTA_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#c7d0e2] mb-1">
                  Destination Link
                </label>
                <input
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  maxLength={320}
                  placeholder="/today or https://your-site.com"
                  className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                />
              </div>
            </div>

            {/* Format selector */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#c7d0e2]">Ad Format</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {AD_FORMAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold text-center cursor-pointer transition-colors ${
                      format === opt.id
                        ? 'bg-[#00d2ff]/15 border-[#00d2ff] text-[#00d2ff]'
                        : 'bg-[#13223A] border-[#1E3252] text-[#93a0ba] hover:text-white'
                    }`}
                  >
                    <div>{opt.label}</div>
                    <div className="text-[10px] opacity-80">{opt.sizeLabel}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Theme & Image upload */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#c7d0e2]">Backdrop Theme</div>
                <div className="flex flex-wrap gap-1.5">
                  {AD_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTheme(t.id)}
                      className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                        theme === t.id
                          ? 'border-[#f5c542] bg-[#f5c542]/15 text-[#f5c542]'
                          : 'border-[#1E3252] bg-[#13223A] text-[#93a0ba]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#c7d0e2]">Ad Photo / Poster</div>
                <div className="flex items-center gap-2">
                  <label className="min-h-[38px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-4 h-4" />
                    <span>{imageData ? 'Replace Image' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                  {imageData && (
                    <button
                      type="button"
                      onClick={() => setImageData(undefined)}
                      className="min-h-[38px] px-2.5 rounded-xl border border-[#1E3252] text-xs text-red-300 hover:bg-red-500/10 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-red-500/10 border border-red-500/40 px-3 py-2 text-xs text-red-200"
              >
                {errorMsg}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E3252]">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-[44px] px-5 rounded-xl bg-[#f5c542] text-[#050811] text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Megaphone className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Publishing Promo...'
                      : `Publish ${activePlan.label} Promo · Free`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadAdPng}
                  disabled={isExporting}
                  className="min-h-[44px] px-4 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{isExporting ? 'Exporting...' : 'Download PNG'}</span>
                </button>
              </div>
              <div className="text-[11px] font-mono-tabular text-emerald-400">
                {activePlan.label} ({activePlan.days} days) · Free
              </div>
            </div>
          </form>

          {/* Live Preview */}
          <div className="lg:col-span-5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-[#93a0ba]">
              <span>Live {activeFormatMeta.label} Preview</span>
              <span className="font-mono-tabular text-emerald-400">
                {activePlan.label} · Free
              </span>
            </div>
            <div className="bg-[#07090f] border border-[#1E3252] rounded-2xl p-4 flex items-center justify-center">
              <div
                className={`relative w-full ${activeFormatMeta.aspectClass} rounded-2xl overflow-hidden border border-[#1E3252] bg-gradient-to-br ${activeThemeMeta.bgClass} flex flex-col justify-between p-4`}
              >
                {imageData && (
                  <img
                    src={imageData}
                    alt="Ad background preview"
                    className="absolute inset-0 w-full h-full object-cover opacity-50"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-[#050811]/45 to-transparent" />

                <div className="relative z-10 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[#f4f6fb] truncate">
                    {brandName || 'VibeLife Creator'}
                  </span>
                  <span
                    style={{ color: activeThemeMeta.accentHex }}
                    className="font-semibold shrink-0"
                  >
                    Sponsored · {category}
                  </span>
                </div>

                <div className="relative z-10 space-y-2.5 mt-auto pt-8">
                  <h3 className="font-display font-bold text-base sm:text-lg leading-snug text-[#f4f6fb] break-words">
                    {headline.trim() || 'Your Ad Headline Appears Here'}
                  </h3>
                  <p className="text-xs text-[#c7d0e2] leading-relaxed line-clamp-3 break-words">
                    {body.trim() ||
                      'Promote your training room, live show, business page, or product drop directly to VibeLife members.'}
                  </p>
                  <div
                    style={{ backgroundColor: activeThemeMeta.accentHex }}
                    className="w-full min-h-[38px] rounded-xl text-[#050811] font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <span>{ctaLabel}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SponsoredAdCardProps {
  ad: VibeAd;
  canDelete: boolean;
  isOwnerVerified?: boolean;
  onTrackClick: (ad: VibeAd) => void;
  onDelete: (ad: VibeAd) => void;
  onNavigateInternal?: (path: string) => void;
}

export function SponsoredAdCard({
  ad,
  canDelete,
  isOwnerVerified = false,
  onTrackClick,
  onDelete,
  onNavigateInternal,
}: SponsoredAdCardProps) {
  const formatMeta =
    AD_FORMAT_OPTIONS.find((f) => f.id === ad.format) || AD_FORMAT_OPTIONS[0];
  const themeMeta = AD_THEMES.find((t) => t.id === ad.theme) || AD_THEMES[0];
  const safeHref = isSafeAdHref(ad.targetUrl) ? ad.targetUrl : '/today';
  const isInternalPath = safeHref.startsWith('/') && !safeHref.startsWith('//');

  const durationText = ad.durationWeeks
    ? `${ad.durationWeeks} ${ad.durationWeeks === 1 ? 'Week' : 'Weeks'}`
    : null;

  return (
    <article className="bg-[#0D1829] border border-[#f5c542]/40 rounded-2xl p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            style={{ backgroundColor: `${themeMeta.accentHex}22`, color: themeMeta.accentHex }}
            className="w-10 h-10 rounded-full border border-[#1E3252] font-display font-bold text-sm flex items-center justify-center shrink-0"
          >
            {ad.ownerInitials}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-[15px] text-[#f4f6fb] truncate">
                {ad.brandName}
              </span>
              {isOwnerVerified && <VerifiedBadgeIcon kind="user" sizeClass="w-4 h-4" />}
            </div>
            <div className="text-xs text-[#93a0ba] flex flex-wrap items-center gap-1.5">
              <span className="text-[#f5c542] font-semibold">Community Promo</span>
              <span aria-hidden="true">·</span>
              <span>{ad.category}</span>
              {durationText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {durationText}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{ad.clicksCount} clicks</span>
            </div>
          </div>
        </div>

        {canDelete && (
          <button
            type="button"
            onClick={() => onDelete(ad)}
            aria-label={`Remove ad ${ad.headline}`}
            className="min-w-[40px] min-h-[40px] rounded-xl text-[#93a0ba] hover:text-red-400 hover:bg-[#13223A] flex items-center justify-center cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex justify-center bg-[#07090f] border border-[#1E3252] rounded-xl p-3">
        <div
          className={`relative w-full ${formatMeta.aspectClass} rounded-xl overflow-hidden bg-gradient-to-br ${themeMeta.bgClass} flex flex-col justify-end p-4`}
        >
          {ad.imageData && (
            <img
              src={ad.imageData}
              alt={ad.headline}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-[#050811]/55 to-transparent" />
          <div className="relative z-10 space-y-2">
            <h3 className="font-display font-bold text-lg text-[#f4f6fb] leading-snug break-words">
              {ad.headline}
            </h3>
            <p className="text-xs sm:text-sm text-[#e6ebf5] leading-relaxed break-words">
              {ad.body}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-xs text-[#93a0ba] truncate">By {ad.ownerName}</span>
        {isInternalPath && onNavigateInternal ? (
          <button
            type="button"
            onClick={() => {
              onTrackClick(ad);
              onNavigateInternal(safeHref);
            }}
            style={{ backgroundColor: themeMeta.accentHex }}
            className="min-h-[40px] px-4 rounded-xl text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{ad.ctaLabel}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        ) : (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onTrackClick(ad)}
            style={{ backgroundColor: themeMeta.accentHex }}
            className="min-h-[40px] px-4 rounded-xl text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <span>{ad.ctaLabel}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>
    </article>
  );
}
