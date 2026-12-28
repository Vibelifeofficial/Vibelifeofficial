import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookOpen,
  BookmarkPlus,
  Check,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  Home,
  Laptop,
  MessageCircle,
  QrCode,
  Radio,
  ShieldCheck,
  Smartphone,
  Video,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { apiUrl, getPublicAppOrigin } from '../lib/apiBase';
import { DAILY_BREAD_VERSES } from '../data/bibleCatalog';
import type { VibePost, VibeTab } from '../types/vibe';

type AppPlatformTab = 'android' | 'huawei' | 'ios' | 'desktop';
type PhonePreviewTab = 'feed' | 'bible' | 'rooms' | 'vibes';

interface AppCenterViewProps {
  posts: VibePost[];
  videoRoomsCount: number;
  liveCount: number;
  friendsCount: number;
  onNavigateTab: (tab: VibeTab) => void;
  onOpenBible: () => void;
  onOpenRooms: () => void;
  onNotify: (msg: string) => void;
}

export const AppCenterView: React.FC<AppCenterViewProps> = ({
  posts,
  videoRoomsCount,
  liveCount,
  friendsCount,
  onNavigateTab,
  onOpenBible,
  onOpenRooms,
  onNotify,
}) => {
  const { isInstallable, isInstalled, isIOS, isHuawei, isAndroid, install } =
    usePWAInstall();
  const isOnline = useOnlineStatus();

  const [selectedOS, setSelectedOS] = useState<AppPlatformTab>('android');
  const [previewTab, setPreviewTab] = useState<PhonePreviewTab>('feed');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (isIOS) {
      setSelectedOS('ios');
    } else if (isHuawei) {
      setSelectedOS('huawei');
    } else if (isAndroid) {
      setSelectedOS('android');
    }
  }, [isIOS, isHuawei, isAndroid]);

  const publicOrigin = getPublicAppOrigin();
  const installUrl = `${publicOrigin}/app`;
  const dailyVerse = DAILY_BREAD_VERSES[0];
  const latestPost = posts[0];

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(installUrl, {
      width: 200,
      margin: 1,
      color: {
        dark: '#080E1A',
        light: '#FFFFFF',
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
  }, [installUrl]);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onNotify('VibeLife App installed onto your home screen!');
      }
      return;
    }
    window.open(installUrl, '_blank', 'noopener,noreferrer');
    onNotify('Opened standalone app link — choose Add to Home screen / Install app in your browser menu.');
  };

  const handleCopyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(installUrl);
      setCopiedLink(true);
      onNotify(`App link copied: ${installUrl}`);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      onNotify(`App link: ${installUrl}`);
    }
  };

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Install the free VibeLife App (Social Feeds, Vibes, Group Video Rooms & Holy Bible): ${installUrl}`
  )}`;

  return (
    <div className="space-y-6 pb-8">
      {/* Main Hero + Interactive Phone App Preview */}
      <section className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-5 sm:p-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Copy & Instant Install Actions */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8EA3C7]">
              <span>VibeLife App</span>
              <span aria-hidden="true">·</span>
              <span>Android, Huawei, iOS &amp; Desktop</span>
              <span aria-hidden="true">·</span>
              <span className={isOnline ? 'text-emerald-400' : 'text-amber-400'}>
                {isOnline ? 'Online & Cached' : 'Offline Ready'}
              </span>
            </div>

            <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#F4F6FB] tracking-tight text-balance">
              Install VibeLife as a Native Mobile &amp; Desktop App
            </h1>

            <p className="text-sm text-[#C7D4EA] leading-relaxed max-w-xl">
              Run VibeLife in full-screen standalone mode with offline Bible reading, home-screen app shortcuts, group video rooms, 1-on-1 calls, and zero app store fees.
            </p>

            {/* Primary Action Row */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {isInstalled ? (
                <div className="min-h-[44px] px-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Running Inside Installed VibeLife App</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <BookmarkPlus className="w-4 h-4 shrink-0" />
                  <span>
                    {isInstallable
                      ? 'Install VibeLife App ($0)'
                      : 'Launch & Install Standalone App'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyAppLink}
                className="min-h-[44px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-400">Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#00D2FF]" />
                    <span>Copy App Link</span>
                  </>
                )}
              </button>

              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-emerald-400 text-emerald-300 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Share on WhatsApp</span>
              </a>
            </div>

            {/* Quiet Runtime Summary Row (Tabular Numerals, Unboxed) */}
            <div className="pt-3 border-t border-[#1C2942] grid grid-cols-3 gap-4 text-left">
              <div>
                <div className="text-[11px] text-[#8EA3C7]">Live Rooms</div>
                <div className="text-base font-bold font-mono-tabular text-[#F4F6FB]">
                  {videoRoomsCount} rooms · {liveCount} live
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#8EA3C7]">Bible Books</div>
                <div className="text-base font-bold font-mono-tabular text-[#F5C542]">
                  66 · 4 versions
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#8EA3C7]">Community</div>
                <div className="text-base font-bold font-mono-tabular text-[#00D2FF]">
                  {posts.length} posts · {friendsCount} friends
                </div>
              </div>
            </div>
          </div>

          {/* Right Interactive Phone App Simulator */}
          <div className="lg:col-span-5 flex justify-center">
            <div className="w-[280px] rounded-[32px] bg-[#080E1A] border-[3px] border-[#1E3252] p-3 shadow-2xl space-y-3">
              {/* Phone Top Status Bar */}
              <div className="flex items-center justify-between px-2 pt-0.5 text-[10px] font-mono-tabular text-[#8EA3C7]">
                <span>VibeLife App</span>
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3 text-amber-400" />}
                  <span>{isOnline ? '5G' : 'Offline'}</span>
                </span>
              </div>

              {/* Phone Screen Viewport */}
              <div className="h-[300px] rounded-2xl bg-[#0B1220] border border-[#1C2942] p-3.5 flex flex-col justify-between overflow-hidden">
                {previewTab === 'feed' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-[#F4F6FB]">
                        Newsfeed
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#8EA3C7]">
                        {posts.length} posts
                      </span>
                    </div>
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#00D2FF]">
                        {latestPost ? latestPost.authorName : 'VibeLife Community'}
                      </div>
                      <p className="text-xs text-[#C7D4EA] line-clamp-4 leading-relaxed">
                        {latestPost
                          ? latestPost.text
                          : 'Share 24h stories, vertical Vibes, group video rooms, and daily Scripture.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-[#8EA3C7]">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Privacy Leak Shield active</span>
                    </div>
                  </div>
                )}

                {previewTab === 'bible' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-[#F5C542]">
                        Holy Bible &amp; Study
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#8EA3C7]">
                        66 Books
                      </span>
                    </div>
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#F5C542]">
                        Daily Bread · {dailyVerse.reference}
                      </div>
                      <p className="text-xs text-[#F4F6FB] leading-relaxed line-clamp-4">
                        &ldquo;{dailyVerse.text}&rdquo;
                      </p>
                    </div>
                    <div className="text-[11px] text-[#8EA3C7]">
                      Includes KJV, WEB, ASV, BBE · Trivia · Live Study Rooms
                    </div>
                  </div>
                )}

                {previewTab === 'rooms' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-[#F4F6FB]">
                        Group Video Rooms
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#3B82F6]">
                        {videoRoomsCount} open
                      </span>
                    </div>
                    <div className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F6FB]">
                        <Video className="w-4 h-4 text-[#00D2FF]" />
                        <span>Host Live Group Rooms</span>
                      </div>
                      <p className="text-[11px] text-[#8EA3C7] leading-relaxed">
                        Join group video rooms, private 1-on-1 calls, or go live with stage guests right from your phone.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-rose-300">
                      <Radio className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-mono-tabular">{liveCount} live broadcasts now</span>
                    </div>
                  </div>
                )}

                {previewTab === 'vibes' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-[#F4F6FB]">
                        Vibes Reels
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#00D2FF]">
                        Full Screen
                      </span>
                    </div>
                    <div className="bg-gradient-to-br from-[#131C30] to-[#0E2242] border border-[#1C2942] rounded-xl p-4 space-y-2">
                      <Clapperboard className="w-6 h-6 text-[#00D2FF]" />
                      <div className="text-xs font-semibold text-[#F4F6FB]">
                        Vertical Short Videos &amp; Sounds
                      </div>
                      <p className="text-[11px] text-[#C7D4EA] leading-relaxed">
                        Swipe through creator Vibes, remix audio tracks, and publish directly to friends.
                      </p>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (previewTab === 'bible') onOpenBible();
                    else if (previewTab === 'rooms') onOpenRooms();
                    else if (previewTab === 'vibes') onNavigateTab('vibes');
                    else onNavigateTab('home');
                  }}
                  className="w-full min-h-[38px] rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {previewTab === 'bible'
                    ? 'Open Holy Bible in App'
                    : previewTab === 'rooms'
                      ? 'Open Group Video Rooms'
                      : previewTab === 'vibes'
                        ? 'Open Vibes Reels'
                        : 'Open Newsfeed'}
                </button>
              </div>

              {/* Phone Bottom Navigation Strip */}
              <div className="grid grid-cols-4 gap-1 bg-[#0B1220] border border-[#1C2942] rounded-2xl p-1">
                {(
                  [
                    { id: 'feed', label: 'Feed', icon: Home },
                    { id: 'vibes', label: 'Vibes', icon: Clapperboard },
                    { id: 'bible', label: 'Bible', icon: BookOpen },
                    { id: 'rooms', label: 'Rooms', icon: Video },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = previewTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPreviewTab(item.id)}
                      className={`min-h-[40px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#192642] text-[#F4F6FB]'
                          : 'text-[#8EA3C7] hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* QR Code + Platform App Builders (Android APK, Huawei, iOS, Desktop) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: QR Code & Direct App Shortcuts */}
        <div className="lg:col-span-5 bg-[#0B1220] border border-[#1C2942] rounded-2xl p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display font-bold text-base text-[#F4F6FB]">
              Scan to Install on Your Phone
            </h2>
            <p className="text-xs text-[#8EA3C7] leading-relaxed">
              Point any Android, Huawei, or iPhone camera at this QR code to open VibeLife and add the app icon to your home screen.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-28 h-28 rounded-2xl bg-white p-2 shrink-0 flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR code to install the VibeLife mobile app"
                  className="w-full h-full object-contain"
                />
              ) : (
                <QrCode className="w-10 h-10 text-[#080E1A]" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-xs font-semibold text-[#F4F6FB]">
                App URL
              </div>
              <div className="text-xs font-mono text-[#00D2FF] break-all">
                {installUrl}
              </div>
              <a
                href={installUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#00D2FF]" />
                <span>Open Standalone Link</span>
              </a>
            </div>
          </div>

          <div className="pt-3 border-t border-[#1C2942] space-y-2">
            <div className="text-xs font-semibold text-[#F4F6FB]">
              Included Home-Screen App Shortcuts
            </div>
            <p className="text-xs text-[#8EA3C7] leading-relaxed">
              Long-press the installed VibeLife app icon to jump straight into Newsfeed &amp; Stories, Holy Bible &amp; Trivia, Group Video Rooms, or Live Broadcasts.
            </p>
          </div>
        </div>

        {/* Right: Native & Desktop App Builds */}
        <div className="lg:col-span-7 bg-[#0B1220] border border-[#1C2942] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-[#F4F6FB]">
                Device Install &amp; App Package Downloads
              </h2>
              <p className="text-xs text-[#8EA3C7]">
                Choose your platform for one-tap install steps or native Android APK / Xcode / Desktop packages.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-[#131C30] p-1 rounded-xl border border-[#1C2942]">
            {(
              [
                { id: 'android', label: 'Android APK', icon: Smartphone },
                { id: 'huawei', label: 'Huawei', icon: Smartphone },
                { id: 'ios', label: 'iPhone / iOS', icon: Smartphone },
                { id: 'desktop', label: 'Desktop App', icon: Laptop },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedOS(tab.id)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    selectedOS === tab.id
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#8EA3C7] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {selectedOS === 'android' && (
            <div className="space-y-4">
              <ol className="text-xs text-[#C7D4EA] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  <strong className="text-white">Instant Android App ($0, No Store Needed):</strong> Open the QR link in Chrome on Android, tap <strong className="text-white">⋮ → Add to Home screen → Install</strong>.
                </li>
                <li>
                  <strong className="text-white">Build Standalone .apk File:</strong> Download the complete Kotlin + WebRTC Android Studio &amp; GitHub Actions project below and run <strong className="text-white">Build &gt; Build APK(s)</strong> (or push to GitHub Actions to generate <code className="text-[#00D2FF]">app-debug.apk</code> from your phone).
                </li>
              </ol>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={apiUrl('/api/download/android-app')}
                  download="Vibelife-Android-App-Project.zip"
                  className="min-h-[42px] px-4 rounded-xl bg-[#131C30] border border-emerald-500/40 hover:border-emerald-400 text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <FileArchive className="w-4 h-4 shrink-0" />
                  <span>Download Android APK Project (.zip)</span>
                </a>
                <a
                  href={apiUrl('/api/download/bundle')}
                  download="VibeLife-Mobile-And-PWA-Bundle.zip"
                  className="min-h-[42px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <FileArchive className="w-4 h-4 text-[#00D2FF] shrink-0" />
                  <span>Full Cross-Platform Kit (.zip)</span>
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <a
                  href={apiUrl('/api/download/mobile/android')}
                  download="Vibe-Android-Huawei-MainActivity.kt"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-medium text-[#C7D4EA] inline-flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileCode2 className="w-3.5 h-3.5 text-[#00D2FF] shrink-0" />
                    <span className="truncate">MainActivity.kt</span>
                  </span>
                  <Download className="w-3.5 h-3.5 text-[#8EA3C7] shrink-0" />
                </a>
                <a
                  href={apiUrl('/api/download/mobile/android-manifest')}
                  download="Vibe-AndroidManifest.xml"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-medium text-[#C7D4EA] inline-flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileCode2 className="w-3.5 h-3.5 text-[#00D2FF] shrink-0" />
                    <span className="truncate">AndroidManifest.xml</span>
                  </span>
                  <Download className="w-3.5 h-3.5 text-[#8EA3C7] shrink-0" />
                </a>
                <a
                  href={apiUrl('/api/download/mobile/capacitor')}
                  download="capacitor.config.json"
                  className="min-h-[38px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-medium text-[#C7D4EA] inline-flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileCode2 className="w-3.5 h-3.5 text-[#00D2FF] shrink-0" />
                    <span className="truncate">capacitor.config.json</span>
                  </span>
                  <Download className="w-3.5 h-3.5 text-[#8EA3C7] shrink-0" />
                </a>
              </div>
            </div>
          )}

          {selectedOS === 'huawei' && (
            <div className="space-y-4">
              <ol className="text-xs text-[#C7D4EA] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  Open the VibeLife app link in <strong className="text-white">Huawei Browser</strong> on EMUI or HarmonyOS and choose <strong className="text-white">Add to Home screen</strong>.
                </li>
                <li>
                  Zero Google Play Services required — camera, microphone, group video rooms, and Holy Bible offline reading work natively.
                </li>
              </ol>
              <a
                href={apiUrl('/api/download/android-app')}
                download="Vibelife-Android-App-Project.zip"
                className="min-h-[42px] px-4 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <FileArchive className="w-4 h-4 text-[#00D2FF]" />
                <span>Download AppGallery-Ready APK Source (.zip)</span>
              </a>
            </div>
          )}

          {selectedOS === 'ios' && (
            <div className="space-y-4">
              <ol className="text-xs text-[#C7D4EA] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  Open <strong className="text-[#00D2FF]">{installUrl}</strong> in <strong className="text-white">Apple Safari</strong> on your iPhone or iPad.
                </li>
                <li>
                  Tap the <strong className="text-white">Share</strong> button in Safari, then tap <strong className="text-white">Add to Home Screen</strong> to install VibeLife for $0.
                </li>
              </ol>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={apiUrl('/api/download/mobile/ios')}
                  download="Vibe-iOS-VibeApp.swift"
                  className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-medium text-[#C7D4EA] inline-flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-[#00D2FF]" />
                    <span>VibeApp.swift (Xcode SwiftUI)</span>
                  </span>
                  <Download className="w-4 h-4 text-[#8EA3C7]" />
                </a>
                <a
                  href={apiUrl('/api/download/mobile/ios-plist')}
                  download="Vibe-iOS-Info.plist"
                  className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-medium text-[#C7D4EA] inline-flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-[#00D2FF]" />
                    <span>Info.plist</span>
                  </span>
                  <Download className="w-4 h-4 text-[#8EA3C7]" />
                </a>
              </div>
            </div>
          )}

          {selectedOS === 'desktop' && (
            <div className="space-y-4">
              <ol className="text-xs text-[#C7D4EA] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  Click the <strong className="text-white">Install VibeLife</strong> icon inside Chrome or Edge&apos;s address bar (or open <strong className="text-white">⋮ → Cast, save, and share → Install page as app</strong>).
                </li>
                <li>
                  Pin VibeLife to your Windows taskbar, Mac Dock, or Chromebook shelf with right-click shortcuts for Newsfeed, Holy Bible, and Group Video Rooms.
                </li>
              </ol>
              <a
                href={apiUrl('/api/download/launcher')}
                download="Vibelife-Free-App-Launcher.html"
                className="min-h-[42px] px-4 rounded-xl bg-[#131C30] border border-[#F5C542]/40 hover:border-[#F5C542] text-[#F5C542] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Download Desktop App Launcher (.html)</span>
              </a>
            </div>
          )}
        </div>
      </section>

      {/* Full Source Project Download */}
      <section className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <h2 className="font-display font-bold text-base text-[#F4F6FB]">
            Full VibeLife Source Project Files (.zip)
          </h2>
          <p className="text-xs text-[#8EA3C7] leading-relaxed">
            Download the complete source archive including React frontend, Express server, Holy Bible library, Cloudflare config, Firebase rules, and Android &amp; iOS mobile projects (<code className="text-[#C7D4EA]">package.json</code>, <code className="text-[#C7D4EA]">server.ts</code>, <code className="text-[#C7D4EA]">src/</code>, <code className="text-[#C7D4EA]">mobile/</code>).
          </p>
        </div>
        <a
          href={apiUrl('/api/download/project')}
          download="VibeLife-Full-Project.zip"
          className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          <FileArchive className="w-4 h-4 shrink-0" />
          <span>Download Full Project (.zip)</span>
        </a>
      </section>
    </div>
  );
};
