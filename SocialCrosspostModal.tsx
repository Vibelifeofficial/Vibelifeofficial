import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Instagram,
  Link2,
  Loader2,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Unlink,
  X,
} from 'lucide-react';
import { apiUrl, CLOUD_RUN_ORIGIN, PRIMARY_WEBSITE_APP_URL } from '../lib/apiBase';
import {
  buildSocialShareCaption,
  isSafeShareUrl,
  normalizeSocialPlatforms,
  readSavedSocialPlatforms,
  saveSocialPlatforms,
  SOCIAL_PLATFORM_CATALOG,
  VIBELIFE_SLOGAN_TEXT,
} from '../lib/socialShare';
import type { RegisteredMember, SocialPlatformId, VibeSocialLinkState } from '../types/vibe';

interface SocialCrosspostModalProps {
  isOpen: boolean;
  authMember: RegisteredMember | null;
  socialState: VibeSocialLinkState | null;
  getAuthToken: () => Promise<string | null>;
  onClose: () => void;
  onStateUpdated: (nextState: VibeSocialLinkState) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

export const DEFAULT_FACEBOOK_PROFILE_URL = 'https://www.facebook.com/share/1E8k3rzBwi/';
export const FB_PROFILE_URL_STORAGE_KEY = 'vibelife_fb_profile_url_v1';

export function buildPersonalFacebookShareUrl(shareUrl: string, caption: string): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
    shareUrl
  )}&quote=${encodeURIComponent(caption)}`;
}

function readSavedFacebookProfileUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_FACEBOOK_PROFILE_URL;
  try {
    const saved = window.localStorage.getItem(FB_PROFILE_URL_STORAGE_KEY);
    if (saved && isSafeShareUrl(saved.trim())) return saved.trim();
  } catch {
    // Ignore storage error
  }
  return DEFAULT_FACEBOOK_PROFILE_URL;
}

export function SocialCrosspostModal({
  isOpen,
  authMember,
  socialState,
  getAuthToken,
  onClose,
  onStateUpdated,
  onRequireAuth,
  onNotify,
}: SocialCrosspostModalProps) {
  const defaultShareUrl = useMemo(() => PRIMARY_WEBSITE_APP_URL, []);
  const [selectedPageId, setSelectedPageId] = useState(socialState?.selectedPageId || '');
  const [autoFb, setAutoFb] = useState(socialState?.autoCrosspostFacebook ?? true);
  const [autoIg, setAutoIg] = useState(socialState?.autoCrosspostInstagram ?? true);
  const [autoProfileShare, setAutoProfileShare] = useState(
    socialState?.autoPromptProfileShare ?? true
  );
  const [includeLink, setIncludeLink] = useState(socialState?.includeVibeLifeLink ?? true);
  const [igFallbackCard, setIgFallbackCard] = useState(
    socialState?.instagramTextFallbackCard ?? true
  );
  const [shareUrlInput, setShareUrlInput] = useState(
    socialState?.vibeLifeShareUrl || defaultShareUrl
  );
  const [fbProfileUrlInput, setFbProfileUrlInput] = useState(
    socialState?.fbProfileUrl || readSavedFacebookProfileUrl()
  );
  const [enabledPlatforms, setEnabledPlatforms] = useState<SocialPlatformId[]>(() =>
    normalizeSocialPlatforms(socialState?.enabledPlatforms || readSavedSocialPlatforms())
  );

  const [isConnecting, setIsConnecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);
  const popupPollTimerRef = useRef<number | null>(null);
  const oauthPopupRef = useRef<Window | null>(null);

  const clearOAuthPopupState = useCallback(() => {
    if (popupPollTimerRef.current !== null) {
      window.clearInterval(popupPollTimerRef.current);
      popupPollTimerRef.current = null;
    }
    oauthPopupRef.current = null;
  }, []);

  useEffect(() => {
    if (!isOpen) {
      clearOAuthPopupState();
      setIsConnecting(false);
    }
    return () => {
      clearOAuthPopupState();
    };
  }, [isOpen, clearOAuthPopupState]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!socialState) return;
    setSelectedPageId(socialState.selectedPageId || socialState.pages[0]?.id || '');
    setAutoFb(socialState.autoCrosspostFacebook);
    setAutoIg(socialState.autoCrosspostInstagram);
    setAutoProfileShare(socialState.autoPromptProfileShare);
    setIncludeLink(socialState.includeVibeLifeLink);
    setIgFallbackCard(socialState.instagramTextFallbackCard);
    setShareUrlInput(socialState.vibeLifeShareUrl || defaultShareUrl);
    if (socialState.fbProfileUrl) {
      setFbProfileUrlInput(socialState.fbProfileUrl);
    }
    if (Array.isArray(socialState.enabledPlatforms) && socialState.enabledPlatforms.length > 0) {
      setEnabledPlatforms(normalizeSocialPlatforms(socialState.enabledPlatforms));
    }
  }, [socialState, defaultShareUrl]);

  const togglePlatform = (platformId: SocialPlatformId) => {
    setEnabledPlatforms((prev) => {
      if (prev.includes(platformId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== platformId);
      }
      return [...prev, platformId];
    });
  };

  const selectedPage = useMemo(() => {
    const pages = socialState?.pages || [];
    return pages.find((p) => p.id === selectedPageId) || pages[0] || null;
  }, [socialState, selectedPageId]);

  const copyValue = async (key: string, val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      onNotify(`${label} copied.`);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      onNotify('Copy failed — please select and copy the URL manually.');
    }
  };

  // Listen for Meta OAuth popup callback postMessage
  useEffect(() => {
    if (!isOpen) return;
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin && (!CLOUD_RUN_ORIGIN || event.origin !== CLOUD_RUN_ORIGIN)) return;
      if (!oauthPopupRef.current || event.source !== oauthPopupRef.current) return;
      if (oauthPopupRef.current.closed) {
        clearOAuthPopupState();
        setIsConnecting(false);
        return;
      }
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'FACEBOOK_OAUTH_ERROR') {
        clearOAuthPopupState();
        setIsConnecting(false);
        setErrorMessage(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Facebook authorization was cancelled or declined.'
        );
        return;
      }

      if (data.type === 'FACEBOOK_OAUTH_SUCCESS' && typeof data.sessionToken === 'string') {
        clearOAuthPopupState();
        setErrorMessage(null);
        try {
          const authToken = await getAuthToken();
          const bindRes = await fetch(apiUrl('/api/social-links/bind'), {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              metaSessionToken: data.sessionToken,
              selectedPageId: selectedPageId || undefined,
              autoCrosspostFacebook: autoFb,
              autoCrosspostInstagram: autoIg,
              autoPromptProfileShare: autoProfileShare,
              includeVibeLifeLink: includeLink,
              instagramTextFallbackCard: igFallbackCard,
              vibeLifeShareUrl: shareUrlInput,
            }),
          });
          const bindJson = await bindRes.json().catch(() => null);
          if (!bindRes.ok || !bindJson?.state) {
            setErrorMessage(bindJson?.error || 'Connected to Facebook, but could not save Page link.');
          } else {
            onStateUpdated(bindJson.state as VibeSocialLinkState);
            const pageCount = (bindJson.state as VibeSocialLinkState).pages.length;
            onNotify(
              pageCount > 0
                ? `Linked ${pageCount} Facebook Page(s) to VibeLife for auto cross-posting!`
                : 'Facebook profile linked! Use 1-tap Share to post to your personal timeline.'
            );
          }
        } catch {
          setErrorMessage('Network error while saving your linked Facebook Page.');
        } finally {
          setIsConnecting(false);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [
    isOpen,
    getAuthToken,
    selectedPageId,
    autoFb,
    autoIg,
    autoProfileShare,
    includeLink,
    igFallbackCard,
    shareUrlInput,
    onStateUpdated,
    onNotify,
    clearOAuthPopupState,
  ]);

  const handleStartConnect = async (includeIg = true) => {
    if (!authMember) {
      onRequireAuth();
      return;
    }
    setErrorMessage(null);
    setIsConnecting(true);
    try {
      const res = await fetch(
        apiUrl(`/api/facebook/auth/url?includeIg=${includeIg ? '1' : '0'}`)
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        setIsConnecting(false);
        setErrorMessage(
          data?.error ||
            'Meta App credentials (FACEBOOK_APP_ID / FACEBOOK_APP_SECRET) are not configured on the server yet.'
        );
        return;
      }

      let isApprovedOAuthUrl = false;
      try {
        const parsedAuthUrl = new URL(String(data.url));
        const host = parsedAuthUrl.hostname.toLowerCase();
        isApprovedOAuthUrl =
          parsedAuthUrl.protocol === 'https:' &&
          (host === 'facebook.com' ||
            host === 'www.facebook.com' ||
            host === 'm.facebook.com' ||
            host === 'web.facebook.com');
      } catch {
        isApprovedOAuthUrl = false;
      }
      if (!isApprovedOAuthUrl) {
        setIsConnecting(false);
        setErrorMessage('Received an invalid Facebook authorization URL from the server.');
        return;
      }

      clearOAuthPopupState();
      const popup = window.open(
        String(data.url),
        'vibelife_meta_crosspost_oauth',
        'width=560,height=700,scrollbars=yes,resizable=yes'
      );
      if (!popup) {
        setIsConnecting(false);
        setErrorMessage('Popup was blocked by this browser. Allow popups for VibeLife and try again.');
        return;
      }
      oauthPopupRef.current = popup;

      const pollId = window.setInterval(() => {
        if (popup.closed) {
          if (oauthPopupRef.current === popup) {
            clearOAuthPopupState();
            setIsConnecting(false);
          } else {
            window.clearInterval(pollId);
            if (popupPollTimerRef.current === pollId) {
              popupPollTimerRef.current = null;
            }
          }
        }
      }, 600);
      popupPollTimerRef.current = pollId;
    } catch {
      clearOAuthPopupState();
      setIsConnecting(false);
      setErrorMessage('Could not reach VibeLife server to start Facebook connection.');
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedFbUrl = fbProfileUrlInput.trim() || DEFAULT_FACEBOOK_PROFILE_URL;
    if (!isSafeShareUrl(cleanedFbUrl)) {
      setErrorMessage('Enter a valid Facebook profile URL starting with https://');
      return;
    }
    const cleanedShareUrl = shareUrlInput.trim() || defaultShareUrl;
    if (!authMember && !isSafeShareUrl(cleanedShareUrl)) {
      setErrorMessage(
        'Enter a valid VibeLife share URL starting with https:// (or localhost for development).'
      );
      return;
    }
    try {
      window.localStorage.setItem(FB_PROFILE_URL_STORAGE_KEY, cleanedFbUrl);
    } catch {
      // Ignore storage error
    }
    const cleanPlatforms = normalizeSocialPlatforms(enabledPlatforms);
    saveSocialPlatforms(cleanPlatforms);

    if (!authMember) {
      if (socialState) {
        onStateUpdated({
          ...socialState,
          fbProfileUrl: cleanedFbUrl,
          autoPromptProfileShare: autoProfileShare,
          includeVibeLifeLink: includeLink,
          vibeLifeShareUrl: cleanedShareUrl,
          enabledPlatforms: cleanPlatforms,
        });
      }
      onNotify('Social cross-posting settings saved on this device!');
      onClose();
      return;
    }
    setErrorMessage(null);
    setIsSaving(true);
    try {
      const authToken = await getAuthToken();
      const res = await fetch(apiUrl('/api/social-links/preferences'), {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          fbProfileUrl: cleanedFbUrl,
          selectedPageId,
          autoCrosspostFacebook: autoFb,
          autoCrosspostInstagram: autoIg,
          autoPromptProfileShare: autoProfileShare,
          includeVibeLifeLink: includeLink,
          instagramTextFallbackCard: igFallbackCard,
          vibeLifeShareUrl: shareUrlInput,
          enabledPlatforms: cleanPlatforms,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.state) {
        if (socialState) {
          onStateUpdated({
            ...socialState,
            fbProfileUrl: cleanedFbUrl,
            autoPromptProfileShare: autoProfileShare,
            includeVibeLifeLink: includeLink,
            vibeLifeShareUrl: shareUrlInput,
            enabledPlatforms: cleanPlatforms,
          });
        }
        onNotify('Facebook & multi-platform cross-posting saved on this device!');
        onClose();
        return;
      }
      onStateUpdated({
        ...(data.state as VibeSocialLinkState),
        enabledPlatforms: cleanPlatforms,
      });
      onNotify('Facebook & social cross-posting settings saved.');
      onClose();
    } catch {
      if (socialState) {
        onStateUpdated({
          ...socialState,
          fbProfileUrl: cleanedFbUrl,
          autoPromptProfileShare: autoProfileShare,
          includeVibeLifeLink: includeLink,
          vibeLifeShareUrl: shareUrlInput,
          enabledPlatforms: cleanPlatforms,
        });
      }
      onNotify('Facebook & multi-platform cross-posting saved on this device!');
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    if (!authMember) return;
    clearOAuthPopupState();
    setIsConnecting(false);
    setErrorMessage(null);
    setIsDisconnecting(true);
    try {
      const authToken = await getAuthToken();
      const res = await fetch(apiUrl('/api/social-links'), {
        method: 'DELETE',
        credentials: 'include',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.state) {
        onStateUpdated(data.state as VibeSocialLinkState);
        onNotify('Facebook & Instagram link removed.');
      }
    } catch {
      setErrorMessage('Could not disconnect Facebook account.');
    } finally {
      setIsDisconnecting(false);
    }
  };

  if (!isOpen) return null;

  const isFbConfigured = socialState?.configured ?? false;
  const isConnected = socialState?.fbConnected ?? false;
  const pages = socialState?.pages || [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Link Facebook Page & Instagram Cross-Post"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#00d2ff] flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5" />
              <span>Auto Cross-Post &amp; Growth</span>
            </div>
            <h2 className="font-display font-bold text-lg sm:text-xl text-[#f4f6fb]">
              Cross-Post to Facebook &amp; Social Media
            </h2>
            <p className="text-xs text-[#93a0ba] leading-relaxed">
              Cross-post VibeLife updates directly to Facebook, Instagram, WhatsApp, X (Twitter),
              LinkedIn, Telegram, Threads, and your phone&apos;s installed apps (TikTok, IG, FB)
              with your VibeLife link attached.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Facebook and Instagram link dialog"
            className="min-w-[36px] min-h-[36px] rounded-xl bg-[#161c2c] border border-[#21293e] text-[#f4f6fb] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!authMember && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-200">
              Sign in to VibeLife first so your linked Facebook Page &amp; preferences stay saved.
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-bold cursor-pointer"
            >
              Sign In Now
            </button>
          </div>
        )}

        {/* Easy 1-Step Facebook Quick Link (Zero Developer Setup) */}
        <section className="bg-[#161c2c] border border-[#1877F2]/55 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-[#f4f6fb]">
                Quick Link Facebook (Easiest Way)
              </span>
              <span className="text-[11px] font-semibold text-emerald-400 inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                Ready · No Keys Needed
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={
                  isSafeShareUrl(fbProfileUrlInput)
                    ? fbProfileUrlInput.trim()
                    : DEFAULT_FACEBOOK_PROFILE_URL
                }
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-semibold text-[#00d2ff] hover:underline inline-flex items-center gap-1"
              >
                <span>Open Facebook</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() =>
                  copyValue(
                    'fb_profile_url',
                    fbProfileUrlInput || DEFAULT_FACEBOOK_PROFILE_URL,
                    'Facebook Profile URL'
                  )
                }
                className="text-[11px] font-semibold text-[#c7d0e2] hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedKey === 'fb_profile_url' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>Copy</span>
              </button>
            </div>
          </div>

          <input
            type="url"
            aria-label="Personal Facebook Profile or Page URL"
            value={fbProfileUrlInput}
            onChange={(e) => setFbProfileUrlInput(e.target.value)}
            placeholder={DEFAULT_FACEBOOK_PROFILE_URL}
            className="w-full min-h-[42px] bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] font-mono-tabular outline-none"
          />
          <p className="text-[11px] text-[#c7d0e2] leading-relaxed">
            Paste your Facebook Profile or Page link above and save. Whenever you publish in VibeLife,
            you get a <strong className="text-[#00d2ff]">1-Tap Send to Facebook App (with Photo)</strong>{' '}
            button immediately — no Meta Developer account required!
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <a
              href={buildPersonalFacebookShareUrl(
                shareUrlInput || defaultShareUrl,
                buildSocialShareCaption(
                  VIBELIFE_SLOGAN_TEXT,
                  shareUrlInput || defaultShareUrl,
                  includeLink
                )
              )}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                const caption = buildSocialShareCaption(
                  VIBELIFE_SLOGAN_TEXT,
                  shareUrlInput || defaultShareUrl,
                  includeLink
                );
                navigator.clipboard?.writeText(caption).catch(() => {});
                onNotify('VibeLife slogan copied! Paste if needed in Facebook.');
              }}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#1877F2] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Post VibeLife Slogan to Facebook Now</span>
            </a>
          </div>
        </section>

        {/* Optional Meta Page API Connection (Collapsible unless connected/configured) */}
        <section className="bg-[#161c2c] border border-[#21293e] rounded-2xl p-4 space-y-3">
          {isConnected && socialState?.fbProfile ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {socialState.fbProfile.pictureUrl ? (
                  <img
                    src={socialState.fbProfile.pictureUrl}
                    alt={socialState.fbProfile.name}
                    className="w-10 h-10 rounded-full border border-[#00d2ff]/50 object-cover shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[#1877F2]/20 border border-[#1877F2]/50 text-[#67b0ff] font-display font-bold text-sm flex items-center justify-center shrink-0">
                    FB
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-[#f4f6fb] truncate">
                      {socialState.fbProfile.name}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Page API Linked
                    </span>
                  </div>
                  <p className="text-xs text-[#93a0ba] truncate">
                    {pages.length > 0
                      ? `${pages.length} managed Facebook Page(s) auto-posting`
                      : 'Facebook profile linked (use 1-Tap Send to Facebook App)'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isConnecting}
                  onClick={() => handleStartConnect(true)}
                  className="min-h-[36px] px-3 rounded-xl bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs font-medium text-[#c7d0e2] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isConnecting ? 'animate-spin' : ''}`} />
                  <span>Refresh Pages</span>
                </button>
                <button
                  type="button"
                  disabled={isDisconnecting}
                  onClick={handleDisconnect}
                  className="min-h-[36px] px-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs font-medium text-red-300 hover:bg-red-500/20 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Unlink</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setShowAdvancedMeta((prev) => !prev)}
                aria-expanded={isFbConfigured || showAdvancedMeta}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold text-[#f4f6fb]">
                    Optional: Silent Background Page Auto-Post (Meta API)
                  </h3>
                  <p className="text-[11px] text-[#93a0ba] mt-0.5">
                    {isFbConfigured
                      ? 'Meta keys active — connect a Facebook Page for automatic background posting.'
                      : 'Not needed for 1-Tap Facebook sharing. Only expand if you have a Meta Developer App.'}
                  </p>
                </div>
                {isFbConfigured || showAdvancedMeta ? (
                  <ChevronUp className="w-4 h-4 text-[#93a0ba] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#93a0ba] shrink-0" />
                )}
              </button>

              {(isFbConfigured || showAdvancedMeta) && (
                <div className="space-y-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isConnecting || !isFbConfigured}
                      onClick={() => handleStartConnect(true)}
                      className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
                    >
                      {isConnecting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Link2 className="w-4 h-4" />
                      )}
                      <span>
                        {isConnecting ? 'Waiting for Facebook...' : 'Connect Facebook Page & Instagram'}
                      </span>
                    </button>

                    {isFbConfigured && (
                      <button
                        type="button"
                        disabled={isConnecting}
                        onClick={() => handleStartConnect(false)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] cursor-pointer"
                      >
                        Facebook Page Only
                      </button>
                    )}
                  </div>

                  {!isFbConfigured && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 space-y-2 text-xs text-amber-100">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-amber-300">
                            Requires Meta Developer App keys (optional)
                          </p>
                          <p className="text-[#d6deee] mt-0.5 leading-relaxed">
                            In{' '}
                            <a
                              href="https://developers.facebook.com/apps/"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#00d2ff] underline hover:text-white"
                            >
                              Meta for Developers
                            </a>
                            , add both Valid OAuth Redirect URIs below, then save{' '}
                            <code className="text-[#00d2ff]">FACEBOOK_APP_ID</code> and{' '}
                            <code className="text-[#00d2ff]">FACEBOOK_APP_SECRET</code> in{' '}
                            <strong>AI Studio → Settings → Secrets</strong>.
                          </p>
                        </div>
                      </div>
                      {socialState && (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between gap-2 bg-[#101420] border border-[#21293e] rounded-lg px-2.5 py-1.5">
                            <span className="truncate text-[11px] font-mono-tabular text-[#c7d0e2]">
                              {socialState.sharedCallbackUrl}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                copyValue('shared_cb', socialState.sharedCallbackUrl, 'Shared callback URL')
                              }
                              className="text-[11px] font-semibold text-[#00d2ff] shrink-0 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedKey === 'shared_cb' ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>Copy</span>
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-[#101420] border border-[#21293e] rounded-lg px-2.5 py-1.5">
                            <span className="truncate text-[11px] font-mono-tabular text-[#c7d0e2]">
                              {socialState.devCallbackUrl}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                copyValue('dev_cb', socialState.devCallbackUrl, 'Dev callback URL')
                              }
                              className="text-[11px] font-semibold text-[#00d2ff] shrink-0 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedKey === 'dev_cb' ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>Copy</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Cross-post preferences form */}
        <form onSubmit={handleSavePreferences} className="space-y-4">
          {pages.length > 0 && (
            <div className="space-y-1.5">
              <label
                htmlFor="vibelife-fb-page-select"
                className="block text-xs font-semibold text-[#c7d0e2]"
              >
                Target Facebook Page
              </label>
              <select
                id="vibelife-fb-page-select"
                value={selectedPage?.id || ''}
                onChange={(e) => setSelectedPageId(e.target.value)}
                className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.igAccount ? ` (IG: @${p.igAccount.username})` : ''}
                  </option>
                ))}
              </select>

              {selectedPage?.igAccount ? (
                <div className="flex items-center gap-2 text-xs text-pink-300 bg-pink-500/10 border border-pink-500/30 rounded-xl px-3 py-2">
                  <Instagram className="w-4 h-4 shrink-0" />
                  <span>
                    Linked Instagram Business detected: <strong>@{selectedPage.igAccount.username}</strong>
                  </span>
                </div>
              ) : (
                <p className="text-[11px] text-[#93a0ba]">
                  To auto-post to Instagram too, link an Instagram Business or Creator account to this
                  Facebook Page in Meta Business Suite.
                </p>
              )}
            </div>
          )}

          {/* Auto-post Switches */}
          <div className="space-y-2.5">
            <label className="flex items-start justify-between gap-3 bg-[#161c2c] border border-[#21293e] rounded-xl p-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#f4f6fb]">
                  Auto-crosspost posts to Facebook Page
                </div>
                <div className="text-[11px] text-[#93a0ba] mt-0.5">
                  Publishes text, VibeLife link card, and uploaded photos automatically when you post.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoFb}
                onChange={(e) => setAutoFb(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#00d2ff] cursor-pointer"
              />
            </label>

            <label className="flex items-start justify-between gap-3 bg-[#161c2c] border border-[#21293e] rounded-xl p-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#f4f6fb]">
                  Auto-crosspost to linked Instagram account
                </div>
                <div className="text-[11px] text-[#93a0ba] mt-0.5">
                  Posts to your Page&apos;s connected Instagram Business/Creator profile.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoIg}
                onChange={(e) => setAutoIg(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#00d2ff] cursor-pointer"
              />
            </label>

            {autoIg && (
              <label className="flex items-start justify-between gap-3 bg-[#101420] border border-[#21293e] rounded-xl p-3 ml-3 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[#c7d0e2]">
                    Use VibeLife cover card on Instagram for text-only posts
                  </div>
                  <div className="text-[11px] text-[#93a0ba] mt-0.5">
                    Instagram requires a photo on every post; this attaches the official VibeLife card
                    when your post has no image.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={igFallbackCard}
                  onChange={(e) => setIgFallbackCard(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#00d2ff] cursor-pointer"
                />
              </label>
            )}

            <label className="flex items-start justify-between gap-3 bg-[#161c2c] border border-[#21293e] rounded-xl p-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#f4f6fb]">
                  Open Multi-Platform Share Hub After Every Post
                </div>
                <div className="text-[11px] text-[#93a0ba] mt-0.5">
                  Shows 1-tap cross-post buttons for Facebook and all selected social media
                  platforms immediately after publishing.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoProfileShare}
                onChange={(e) => setAutoProfileShare(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#00d2ff] cursor-pointer"
              />
            </label>
          </div>

          {/* Active Cross-Post Platforms Selection */}
          <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#f4f6fb]">
                Active Social Media Cross-Post Platforms
              </span>
              <span className="text-[11px] text-[#00d2ff] font-mono-tabular">
                {enabledPlatforms.length} selected
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SOCIAL_PLATFORM_CATALOG.map((plat) => {
                const isSelected = enabledPlatforms.includes(plat.id);
                return (
                  <button
                    key={plat.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => togglePlatform(plat.id)}
                    className={`text-left rounded-xl p-2.5 border transition-colors cursor-pointer ${
                      isSelected
                        ? plat.activeClass
                        : 'bg-[#101420] border-[#21293e] text-[#93a0ba] hover:text-[#f4f6fb]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{plat.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                    <p className="text-[11px] opacity-85 mt-0.5 leading-snug">
                      {plat.description}
                    </p>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#93a0ba] leading-relaxed">
              TikTok &amp; other installed phone apps also appear when you tap{' '}
              <strong className="text-[#f4f6fb]">Share via Phone Apps</strong> after posting.
            </p>
          </div>

          {/* VibeLife Invite Link attached to cross-posts */}
          <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#00d2ff]">
                <Sparkles className="w-4 h-4" />
                <span>Attach VibeLife Invite Link to Every Cross-Post</span>
              </div>
              <input
                type="checkbox"
                checked={includeLink}
                onChange={(e) => setIncludeLink(e.target.checked)}
                className="w-4 h-4 accent-[#00d2ff] cursor-pointer"
              />
            </label>

            <div className="space-y-1.5">
              <label htmlFor="vibelife-share-url" className="sr-only">
                VibeLife Join URL
              </label>
              <input
                id="vibelife-share-url"
                type="url"
                value={shareUrlInput}
                onChange={(e) => setShareUrlInput(e.target.value)}
                placeholder={defaultShareUrl}
                className="w-full min-h-[40px] bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] font-mono-tabular outline-none"
              />
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setShareUrlInput(PRIMARY_WEBSITE_APP_URL)}
                  className="text-[#00d2ff] hover:underline cursor-pointer"
                >
                  Use Website Link (workers.dev/app/)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setShareUrlInput(new URL('/login', PRIMARY_WEBSITE_APP_URL).toString())
                  }
                  className="text-[#93a0ba] hover:underline cursor-pointer"
                >
                  Use VibeLife Login Link
                </button>
                {typeof window !== 'undefined' && (
                  <button
                    type="button"
                    onClick={() => setShareUrlInput(`${window.location.origin}/app/`)}
                    className="text-[#f5c542] hover:underline cursor-pointer"
                  >
                    Use Current Domain Link
                  </button>
                )}
              </div>
            </div>
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="text-xs text-red-300 bg-red-500/10 border border-red-500/35 rounded-xl px-3 py-2"
            >
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-[#21293e] text-xs font-semibold text-[#c7d0e2] hover:text-white cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[42px] px-5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs sm:text-sm font-bold hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              {isSaving ? 'Saving...' : 'Save Cross-Post Settings'}
            </button>
          </div>
        </form>

        {/* Recent Cross-post History */}
        {socialState && socialState.recentLogs.length > 0 && (
          <section className="pt-3 border-t border-[#21293e] space-y-2.5">
            <h3 className="text-xs font-semibold text-[#93a0ba] uppercase tracking-wider">
              Recent Cross-Posts
            </h3>
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {socialState.recentLogs.slice(0, 6).map((log) => (
                <div
                  key={log.id}
                  className="bg-[#161c2c] border border-[#21293e] rounded-xl px-3 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#f4f6fb] truncate">
                      {log.postExcerpt || 'Photo / Flyer post'}
                    </span>
                    <span className="text-[11px] text-[#71809e] shrink-0">
                      {new Date(log.createdAtMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <span
                      className={
                        log.facebookStatus === 'published'
                          ? 'text-emerald-400'
                          : log.facebookStatus === 'failed'
                            ? 'text-red-300'
                            : 'text-[#93a0ba]'
                      }
                    >
                      Facebook: {log.facebookStatus}
                      {log.facebookPageName ? ` (${log.facebookPageName})` : ''}
                    </span>
                    {log.facebookPostUrl && isSafeShareUrl(log.facebookPostUrl) && (
                      <a
                        href={log.facebookPostUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#00d2ff] hover:underline inline-flex items-center gap-1"
                      >
                        <span>View Post</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <span
                      className={
                        log.instagramStatus === 'published'
                          ? 'text-pink-300'
                          : log.instagramStatus === 'failed'
                            ? 'text-red-300'
                            : 'text-[#93a0ba]'
                      }
                    >
                      Instagram: {log.instagramStatus}
                      {log.instagramUsername ? ` (@${log.instagramUsername})` : ''}
                    </span>
                  </div>
                  {(log.facebookError || log.instagramError) && (
                    <p className="text-[11px] text-amber-300">
                      {log.facebookError || log.instagramError}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
