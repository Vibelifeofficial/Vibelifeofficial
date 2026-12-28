import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookmarkPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  MessageCircle,
  QrCode,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { apiUrl, getPublicAppOrigin } from '../lib/apiBase';

type MobilePlatformTab = 'android' | 'huawei' | 'ios' | 'desktop';

interface PWAInstallButtonProps {
  variant?: 'card' | 'menu' | 'compact';
  onAfterClick?: () => void;
  onOpenAppCenter?: () => void;
  openSignal?: number;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'card',
  onAfterClick,
  onOpenAppCenter,
  openSignal = 0,
}) => {
  const { isInstallable, isInstalled, isIOS, isHuawei, isAndroid, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [selectedOS, setSelectedOS] = useState<MobilePlatformTab>('android');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (isIOS) {
      setSelectedOS('ios');
    } else if (isHuawei) {
      setSelectedOS('huawei');
    } else {
      setSelectedOS('android');
    }
  }, [isIOS, isHuawei]);

  useEffect(() => {
    if (openSignal > 0) {
      setShowGuideModal(true);
    }
  }, [openSignal]);

  const publicOrigin = getPublicAppOrigin();
  const installUrl = `${publicOrigin}/app`;

  useEffect(() => {
    if (!showGuideModal) return;
    let active = true;
    QRCode.toDataURL(installUrl, {
      width: 180,
      margin: 1,
      color: {
        dark: '#080E1A',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [showGuideModal, installUrl]);

  const handleAction = async () => {
    if (isInstallable) {
      await install();
      onAfterClick?.();
      return;
    }
    if (onOpenAppCenter) {
      onOpenAppCenter();
      onAfterClick?.();
      return;
    }
    setShowGuideModal(true);
  };

  const shortTestUrl = `${publicOrigin}/app`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shortTestUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Join & log in to VibeLife (free Chrome & mobile app): ${publicOrigin}/login`
  )}`;

  const label = isInstallable
    ? 'Install App ($0)'
    : isIOS
    ? 'Get App (iPhone / iPad)'
    : isHuawei
    ? 'Get App (Huawei)'
    : isAndroid
    ? 'Install Android App'
    : 'Get Mobile App ($0)';

  return (
    <>
      {!isInstalled && (
        variant === 'menu' ? (
          <button
            type="button"
            onClick={handleAction}
            className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-[#00d2ff] hover:bg-[#161c2c] flex items-center gap-2 cursor-pointer"
          >
            <BookmarkPlus className="w-4 h-4 shrink-0" />
            <span>{label}</span>
          </button>
        ) : variant === 'compact' ? (
          <button
            type="button"
            onClick={handleAction}
            aria-label={label}
            className="min-h-[36px] px-2.5 sm:px-3 rounded-xl bg-[#00d2ff]/15 border border-[#00d2ff]/50 text-xs font-semibold text-[#00d2ff] hover:bg-[#00d2ff]/25 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
            <span>{isInstallable ? 'Install App' : isAndroid ? 'Android App' : 'Get App'}</span>
          </button>
        ) : (
          <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-display font-bold text-sm text-[#f4f6fb]">
              <img src="/icon.svg" alt="" className="w-5 h-5 rounded-md shrink-0" />
              <span>Install VibeLife Mobile App ($0)</span>
            </div>
            <p className="text-xs text-[#93a0ba] leading-relaxed">
              Add VibeLife directly to your <strong className="text-[#e6ebf5]">Android</strong>,{' '}
              <strong className="text-[#e6ebf5]">Huawei</strong>,{' '}
              <strong className="text-[#e6ebf5]">iPhone</strong>, or{' '}
              <strong className="text-[#e6ebf5]">Desktop</strong> home screen in seconds with zero store fees.
            </p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleAction}
                className="w-full min-h-[40px] rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>{label}</span>
              </button>
              <a
                href={installUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[38px] rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-[#00d2ff]" />
                <span>Open Standalone App in Chrome</span>
              </a>
            </div>
          </div>
        )
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[#101420] border border-[#21293e] rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img src="/icon.svg" alt="VibeLife icon" className="w-6 h-6 rounded-lg shrink-0" />
                <h3 className="font-display font-bold text-base text-[#f4f6fb]">
                  Install VibeLife on Your Phone ($0)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close install instructions"
                className="min-w-[36px] min-h-[36px] rounded-xl text-[#93a0ba] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#c7d0e2] leading-relaxed bg-[#161c2c] border border-[#00d2ff]/35 rounded-xl p-3 space-y-1.5">
              <div className="font-semibold text-white">
                Instant Android Phone App (No PC or Play Store needed)
              </div>
              <p>
                Tap <strong className="text-[#00d2ff]">Open VibeLife App in Chrome</strong> below, then tap Chrome&apos;s{' '}
                <strong className="text-white">⋮</strong> menu → <strong className="text-white">Add to Home screen</strong> →{' '}
                <strong className="text-white">Install</strong>. It installs a real <strong className="text-white">VibeLife</strong> icon onto your Android phone.
              </p>
            </div>

            <div className="space-y-2">
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => install()}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <BookmarkPlus className="w-4 h-4 shrink-0" />
                  <span>Install VibeLife App Now</span>
                </button>
              )}
              <a
                href={installUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`w-full min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                  isInstallable
                    ? 'bg-[#161c2c] border border-[#00d2ff]/40 text-[#f4f6fb] hover:border-[#00d2ff]'
                    : 'bg-[#00d2ff] text-[#050811] hover:opacity-90'
                }`}
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Open VibeLife App in Chrome to Install</span>
              </a>
              <a
                href={apiUrl('/api/download/android-app')}
                download="Vibelife-Android-App-Project.zip"
                className="w-full min-h-[38px] px-4 rounded-xl bg-[#161c2c] border border-emerald-500/40 text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-2 hover:border-emerald-400 transition-colors"
              >
                <FileArchive className="w-4 h-4 shrink-0" />
                <span>Android Studio Source (.zip — for PC / GitHub APK)</span>
              </a>
              <a
                href={apiUrl('/api/download/launcher')}
                download="Vibelife-Free-App-Launcher.html"
                className="w-full min-h-[38px] px-4 rounded-xl bg-[#161c2c] border border-[#f5c542]/40 text-[#f5c542] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:border-[#f5c542] transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Desktop Shortcut Launcher (.html)</span>
              </a>
              <a
                href={apiUrl('/api/download/bundle')}
                download="Vibe-Mobile-And-PWA-Bundle.zip"
                className="w-full min-h-[38px] px-4 rounded-xl bg-[#161c2c] border border-[#21293e] text-[#c7d0e2] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:border-[#00d2ff] transition-colors"
              >
                <FileArchive className="w-4 h-4 text-[#00d2ff] shrink-0" />
                <span>Full Mobile Source Kit (Android + iOS .zip)</span>
              </a>
            </div>

            {/* Phone QR Code Install Box */}
            <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 flex items-center gap-3.5">
              <div className="w-[84px] h-[84px] rounded-lg bg-white p-1.5 shrink-0 flex items-center justify-center">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="QR code to install free Vibelife app on Android, Huawei, or iPhone"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <QrCode className="w-8 h-8 text-[#07090f]" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-xs font-semibold text-[#f4f6fb]">
                  Direct App Link &amp; QR Code
                </div>
                <p className="text-[11px] text-[#93a0ba] leading-snug break-all">
                  App link: <strong className="text-[#00d2ff]">{shortTestUrl}</strong>
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#00d2ff] hover:underline cursor-pointer"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">App link copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy app link</span>
                      </>
                    )}
                  </button>
                  <a
                    href={whatsappShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Send on WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1 bg-[#161c2c] p-1 rounded-xl border border-[#21293e]">
              {(
                [
                  { id: 'android', label: 'Android' },
                  { id: 'huawei', label: 'Huawei' },
                  { id: 'ios', label: 'iOS' },
                  { id: 'desktop', label: 'Desktop' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedOS(tab.id)}
                  className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedOS === tab.id
                      ? 'bg-[#00d2ff] text-[#050811]'
                      : 'text-[#93a0ba] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {selectedOS === 'android' && (
              <div className="space-y-3">
                <ol className="text-xs text-[#c7d0e2] space-y-2 list-decimal list-inside leading-relaxed">
                  <li>
                    <strong className="text-white">Install on Phone Now (Recommended, $0):</strong> Tap <strong className="text-[#00d2ff]">Open Vibelife App in Chrome to Install</strong> above, then tap Chrome&apos;s <strong className="text-white">⋮</strong> menu → <strong className="text-white">Add to Home screen / Install app</strong>.
                  </li>
                  <li>
                    <strong className="text-white">Build Standalone .apk (PC / GitHub):</strong> The <code className="text-emerald-300">.zip</code> source project is for Android Studio (<strong className="text-white">Build &gt; Build APK(s)</strong>) or GitHub Actions to compile <code className="text-[#00d2ff]">app-debug.apk</code>; it is not a direct phone installer by itself.
                  </li>
                </ol>
                <div className="grid grid-cols-1 gap-2 pt-1">
                  <a
                    href={apiUrl('/api/download/mobile/android')}
                    download="Vibe-Android-Huawei-MainActivity.kt"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      MainActivity.kt (9:16 Portrait + WebRTC)
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                  <a
                    href={apiUrl('/api/download/mobile/android-manifest')}
                    download="Vibe-AndroidManifest.xml"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      AndroidManifest.xml
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                  <a
                    href={apiUrl('/api/download/mobile/capacitor')}
                    download="capacitor.config.json"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      capacitor.config.json
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                </div>
              </div>
            )}

            {selectedOS === 'huawei' && (
              <div className="space-y-3">
                <ol className="text-xs text-[#c7d0e2] space-y-2 list-decimal list-inside leading-relaxed">
                  <li>Scan the QR code or tap <strong className="text-white">Open Standalone in Browser to Add Shortcut</strong> in Huawei Browser on EMUI or HarmonyOS.</li>
                  <li>
                    Tap the menu (<strong className="text-white">⋮</strong> /{' '}
                    <strong className="text-white">≡</strong>) and choose{' '}
                    <strong className="text-white">Add to Home screen</strong>.
                  </li>
                  <li>
                    No Google Play Services required — or download the AppGallery-ready APK wrapper files:
                  </li>
                </ol>
                <div className="grid grid-cols-1 gap-2 pt-1">
                  <a
                    href={apiUrl('/api/download/mobile/android')}
                    download="Vibe-Android-Huawei-MainActivity.kt"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      MainActivity.kt (HMS / HarmonyOS Ready)
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                  <a
                    href={apiUrl('/api/download/mobile/android-manifest')}
                    download="Vibe-AndroidManifest.xml"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      AndroidManifest.xml
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                  <a
                    href={apiUrl('/api/download/mobile/capacitor')}
                    download="capacitor.config.json"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      capacitor.config.json
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                </div>
              </div>
            )}

            {selectedOS === 'ios' && (
              <div className="space-y-3">
                <ol className="text-xs text-[#c7d0e2] space-y-2 list-decimal list-inside leading-relaxed">
                  <li>
                    <strong className="text-white">Free iOS App ($0, no $99 Apple fee):</strong> Scan the QR code or open Vibelife in Apple Safari.
                  </li>
                  <li>
                    Tap the <strong className="text-white">Share</strong> button in the Safari
                    toolbar, then tap <strong className="text-white">Add to Home Screen</strong>.
                  </li>
                  <li>
                    Or download the free Xcode SwiftUI wrapper below for App Store builds:
                  </li>
                </ol>
                <div className="grid grid-cols-1 gap-2 pt-1">
                  <a
                    href={apiUrl('/api/download/mobile/ios')}
                    download="Vibe-iOS-VibeApp.swift"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      VibeApp.swift (iOS SwiftUI Shell)
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                  <a
                    href={apiUrl('/api/download/mobile/ios-plist')}
                    download="Vibe-iOS-Info.plist"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      Info.plist
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                  <a
                    href={apiUrl('/api/download/mobile/capacitor')}
                    download="capacitor.config.json"
                    className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-medium text-[#e6ebf5] hover:border-[#00d2ff] inline-flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileCode2 className="w-3.5 h-3.5 text-[#00d2ff]" />
                      capacitor.config.json
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#93a0ba]" />
                  </a>
                </div>
              </div>
            )}

            {selectedOS === 'desktop' && (
              <div className="space-y-3">
                <ol className="text-xs text-[#c7d0e2] space-y-2 list-decimal list-inside leading-relaxed">
                  <li>
                    Open Vibelife in <strong className="text-white">Google Chrome</strong> using the short link above (or click <strong className="text-white">Install Chrome App</strong> if prompted).
                  </li>
                  <li>
                    In Chrome, click the <strong className="text-white">Install App</strong> icon in the right side of the address bar, or open <strong className="text-white">⋮ → Cast, save, and share → Install page as app...</strong>.
                  </li>
                  <li>
                    Vibelife launches in its own standalone Chrome App window on Windows, Mac, Linux, or Chromebook — completely free for every tester.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowGuideModal(false);
                onAfterClick?.();
              }}
              className="w-full min-h-[40px] rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-semibold text-[#f4f6fb] hover:border-[#00d2ff] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#050811] shadow-lg max-w-xs"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline — Cached posts ready; changes send when cellular returns</span>
    </div>
  );
};
