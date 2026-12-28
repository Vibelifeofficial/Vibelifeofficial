import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import type { VibeVideoRoom } from '../types/vibe';
import { apiUrl, CLOUD_RUN_ORIGIN } from '../lib/apiBase';

interface FacebookFriendsAdsPanelProps {
  videoRooms: VibeVideoRoom[];
  onNotify: (message: string) => void;
}

interface MetaProfile {
  id: string;
  name: string;
  pictureUrl?: string;
}

interface MetaStatusResponse {
  configured: boolean;
  connected: boolean;
  profile: MetaProfile | null;
  grantedScopes: string[];
  graphVersion: string;
  redirectUri: string;
  devCallbackUrl: string;
  sharedCallbackUrl: string;
}

interface FacebookFriendItem {
  id: string;
  name: string;
  pictureUrl?: string;
}

interface MetaAdAccount {
  id: string;
  accountId: string;
  name: string;
  currency: string;
  accountStatus: number;
}

interface MetaPageItem {
  id: string;
  name: string;
}

interface MetaCampaignItem {
  id: string;
  name: string;
  status: string;
  objective?: string;
  daily_budget?: string;
  created_time?: string;
}

interface CreatedAdResult {
  adAccountId: string;
  campaignId: string;
  adSetId: string;
  creativeId: string | null;
  adId: string | null;
  status: string;
  partialNote: string | null;
  adsManagerUrl: string;
}

interface SavedAdDraft {
  id: string;
  campaignName: string;
  dailyBudget: string;
  countryCode: string;
  minAge: number;
  maxAge: number;
  headline: string;
  primaryText: string;
  callToAction: 'LEARN_MORE' | 'SIGN_UP' | 'WATCH_MORE';
  destinationUrl: string;
  savedAtMs: number;
}

const AD_DRAFTS_STORAGE_KEY = 'vibelife_fb_ad_drafts_v1';

const COUNTRY_OPTIONS = [
  { code: 'ZA', label: 'South Africa (ZA)' },
  { code: 'NG', label: 'Nigeria (NG)' },
  { code: 'KE', label: 'Kenya (KE)' },
  { code: 'GH', label: 'Ghana (GH)' },
  { code: 'BW', label: 'Botswana (BW)' },
  { code: 'NA', label: 'Namibia (NA)' },
  { code: 'ZW', label: 'Zimbabwe (ZW)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
  { code: 'US', label: 'United States (US)' },
];

function loadSavedDrafts(): SavedAdDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AD_DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedAdDraft =>
        Boolean(item && typeof item.id === 'string' && typeof item.campaignName === 'string')
    );
  } catch {
    return [];
  }
}

export function FacebookFriendsAdsPanel({
  videoRooms,
  onNotify,
}: FacebookFriendsAdsPanelProps) {
  const defaultOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://vibelife.app';

  // OAuth session token held strictly in memory (never localStorage)
  const [fbSessionToken, setFbSessionToken] = useState<string | null>(null);
  const [statusInfo, setStatusInfo] = useState<MetaStatusResponse | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isConnectingFb, setIsConnectingFb] = useState(false);
  const [fbAuthError, setFbAuthError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const oauthPopupRef = React.useRef<Window | null>(null);
  const popupPollTimerRef = React.useRef<number | null>(null);

  const clearOAuthPopupState = useCallback(() => {
    if (popupPollTimerRef.current !== null) {
      window.clearInterval(popupPollTimerRef.current);
      popupPollTimerRef.current = null;
    }
    oauthPopupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearOAuthPopupState();
    };
  }, [clearOAuthPopupState]);

  // Facebook Friends Search state
  const [friendQuery, setFriendQuery] = useState('');
  const [fbFriends, setFbFriends] = useState<FacebookFriendItem[]>([]);
  const [fbFriendsTotalCount, setFbFriendsTotalCount] = useState<number | null>(null);
  const [isSearchingFriends, setIsSearchingFriends] = useState(false);
  const [friendsError, setFriendsError] = useState<string | null>(null);
  const [selectedInviteRoomId, setSelectedInviteRoomId] = useState<string>('');

  // Meta Ad Accounts, Pages & Campaigns state
  const [adAccounts, setAdAccounts] = useState<MetaAdAccount[]>([]);
  const [fbPages, setFbPages] = useState<MetaPageItem[]>([]);
  const [selectedAdAccountId, setSelectedAdAccountId] = useState<string>('');
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [liveCampaigns, setLiveCampaigns] = useState<MetaCampaignItem[]>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  // Ad Campaign Builder Form state
  const [campaignName, setCampaignName] = useState('Vibelife Group Video Room Friends');
  const [dailyBudget, setDailyBudget] = useState('50');
  const [countryCode, setCountryCode] = useState('ZA');
  const [minAge, setMinAge] = useState(18);
  const [maxAge, setMaxAge] = useState(45);
  const [headline, setHeadline] = useState('Join My Live Group Video Room on Vibelife');
  const [primaryText, setPrimaryText] = useState(
    'Meet friends live, share screens, and join our group video room right from your phone browser with Data Saver.'
  );
  const [callToAction, setCallToAction] = useState<'LEARN_MORE' | 'SIGN_UP' | 'WATCH_MORE'>(
    'LEARN_MORE'
  );
  const [destinationUrl, setDestinationUrl] = useState(`${defaultOrigin}/app`);
  const [launchStatus, setLaunchStatus] = useState<'PAUSED' | 'ACTIVE'>('PAUSED');
  const [isLaunchingAd, setIsLaunchingAd] = useState(false);
  const [adLaunchError, setAdLaunchError] = useState<string | null>(null);
  const [createdAdResult, setCreatedAdResult] = useState<CreatedAdResult | null>(null);

  // Publish Commercial Photo directly to connected Facebook Page
  const [pagePostCaption, setPagePostCaption] = useState(
    'Vibe Life — Free App Launch! Host group video rooms with screen share, private calls & live chat straight from your phone browser.'
  );
  const [pagePhotoDataUrl, setPagePhotoDataUrl] = useState<string>('');
  const [pagePhotoName, setPagePhotoName] = useState<string>('');
  const [isPostingPhoto, setIsPostingPhoto] = useState(false);
  const [pagePostError, setPagePostError] = useState<string | null>(null);
  const [pagePostResult, setPagePostResult] = useState<{
    photoId: string;
    postId: string;
    pageUrl: string;
  } | null>(null);

  // Local reusable Ad Brief drafts (copy/targeting only — zero credentials)
  const [savedDrafts, setSavedDrafts] = useState<SavedAdDraft[]>(loadSavedDrafts);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(AD_DRAFTS_STORAGE_KEY, JSON.stringify(savedDrafts));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedDrafts]);

  const activeRooms = useMemo(
    () => videoRooms.filter((r) => r.status === 'active'),
    [videoRooms]
  );

  const inviteLinkUrl = useMemo(() => {
    if (selectedInviteRoomId) {
      return `${defaultOrigin}/j/${encodeURIComponent(selectedInviteRoomId)}`;
    }
    return `${defaultOrigin}/app`;
  }, [defaultOrigin, selectedInviteRoomId]);

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      onNotify(`${label} copied.`);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      onNotify('Copy failed. Please highlight and copy the link manually.');
    }
  };

  const fetchMetaStatus = useCallback(async (tokenOverride?: string | null) => {
    setIsLoadingStatus(true);
    try {
      const token = tokenOverride !== undefined ? tokenOverride : fbSessionToken;
      const res = await fetch(apiUrl('/api/facebook/status'), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = (await res.json()) as MetaStatusResponse;
        setStatusInfo(data);
        if (!data.connected && token) {
          setFbSessionToken(null);
        }
      }
    } catch {
      // Keep previous status if transient error
    } finally {
      setIsLoadingStatus(false);
    }
  }, [fbSessionToken]);

  useEffect(() => {
    fetchMetaStatus();
  }, [fetchMetaStatus]);

  const loadFriends = useCallback(
    async (token: string, searchTerm: string) => {
      setIsSearchingFriends(true);
      setFriendsError(null);
      try {
        const qs = searchTerm.trim() ? `?q=${encodeURIComponent(searchTerm.trim())}` : '';
        const res = await fetch(apiUrl(`/api/facebook/friends${qs}`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json();
        if (!res.ok) {
          setFriendsError(json.error || 'Could not load Facebook friends.');
          setFbFriends([]);
          return;
        }
        setFbFriends(Array.isArray(json.friends) ? json.friends : []);
        setFbFriendsTotalCount(typeof json.totalCount === 'number' ? json.totalCount : null);
      } catch {
        setFriendsError('Network error while searching Facebook friends.');
      } finally {
        setIsSearchingFriends(false);
      }
    },
    []
  );

  const loadAdAccountsAndPages = useCallback(async (token: string) => {
    setIsLoadingAccounts(true);
    setAccountsError(null);
    try {
      const res = await fetch(apiUrl('/api/facebook/ad-accounts'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) {
        setAccountsError(json.error || 'Unable to load Meta Ad Accounts.');
        setAdAccounts([]);
        setFbPages([]);
        return;
      }
      const nextAccounts: MetaAdAccount[] = Array.isArray(json.adAccounts) ? json.adAccounts : [];
      const nextPages: MetaPageItem[] = Array.isArray(json.pages) ? json.pages : [];
      setAdAccounts(nextAccounts);
      setFbPages(nextPages);
      if (nextAccounts.length > 0) {
        setSelectedAdAccountId((prev) => prev || nextAccounts[0].id);
      }
      if (nextPages.length > 0) {
        setSelectedPageId((prev) => prev || nextPages[0].id);
      }
    } catch {
      setAccountsError('Network error while loading Meta Ad Accounts.');
    } finally {
      setIsLoadingAccounts(false);
    }
  }, []);

  const loadCampaignsForAccount = useCallback(
    async (token: string, accountId: string) => {
      if (!accountId) {
        setLiveCampaigns([]);
        return;
      }
      try {
        const res = await fetch(
          apiUrl(`/api/facebook/ads?adAccountId=${encodeURIComponent(accountId)}`),
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const json = await res.json();
        if (res.ok && Array.isArray(json.campaigns)) {
          setLiveCampaigns(json.campaigns);
        }
      } catch {
        // Ignore transient campaign fetch error
      }
    },
    []
  );

  useEffect(() => {
    if (fbSessionToken && selectedAdAccountId) {
      loadCampaignsForAccount(fbSessionToken, selectedAdAccountId);
    }
  }, [fbSessionToken, selectedAdAccountId, loadCampaignsForAccount]);

  // Listen for OAuth popup postMessage completion
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin &&
        (!CLOUD_RUN_ORIGIN || event.origin !== CLOUD_RUN_ORIGIN)
      ) {
        return;
      }
      if (!oauthPopupRef.current || event.source !== oauthPopupRef.current) return;
      if (oauthPopupRef.current.closed) {
        clearOAuthPopupState();
        setIsConnectingFb(false);
        return;
      }
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'FACEBOOK_OAUTH_SUCCESS' && typeof data.sessionToken === 'string') {
        clearOAuthPopupState();
        const token = data.sessionToken;
        setFbSessionToken(token);
        setFbAuthError(null);
        setIsConnectingFb(false);
        fetchMetaStatus(token);
        loadFriends(token, friendQuery);
        loadAdAccountsAndPages(token);
        onNotify(`Connected Facebook as ${data.profile?.name || 'Member'}.`);
      } else if (data.type === 'FACEBOOK_OAUTH_ERROR') {
        clearOAuthPopupState();
        setIsConnectingFb(false);
        setFbAuthError(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Facebook authorization did not complete.'
        );
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, [clearOAuthPopupState, fetchMetaStatus, friendQuery, loadAdAccountsAndPages, loadFriends, onNotify]);

  const handleConnectFacebook = async () => {
    clearOAuthPopupState();
    setIsConnectingFb(true);
    setFbAuthError(null);
    try {
      const res = await fetch(apiUrl('/api/facebook/auth/url'));
      const json = await res.json();
      if (!res.ok || !json.url) {
        setFbAuthError(
          json.error || 'Facebook App credentials are not configured yet on the server.'
        );
        setIsConnectingFb(false);
        return;
      }

      let isApprovedOAuthUrl = false;
      try {
        const parsedAuthUrl = new URL(String(json.url));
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
        setFbAuthError('Received an invalid Facebook authorization URL from the server.');
        setIsConnectingFb(false);
        return;
      }

      clearOAuthPopupState();
      const authWindow = window.open(
        String(json.url),
        'vibelife_facebook_oauth',
        'width=620,height=720,scrollbars=yes,resizable=yes'
      );
      if (!authWindow) {
        clearOAuthPopupState();
        setFbAuthError(
          'Your browser blocked the Facebook login popup. Please allow popups for this site and click Connect Facebook Account again.'
        );
        setIsConnectingFb(false);
        return;
      }
      oauthPopupRef.current = authWindow;

      const pollId = window.setInterval(() => {
        let isClosed = false;
        try {
          isClosed = authWindow.closed;
        } catch {
          isClosed = true;
        }
        if (isClosed) {
          if (oauthPopupRef.current === authWindow) {
            clearOAuthPopupState();
            setIsConnectingFb(false);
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
      setFbAuthError('Unable to start Facebook connection. Please try again.');
      setIsConnectingFb(false);
    }
  };

  const handleDisconnectFacebook = async () => {
    clearOAuthPopupState();
    setIsConnectingFb(false);
    if (fbSessionToken) {
      await fetch(apiUrl('/api/facebook/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${fbSessionToken}` },
      }).catch(() => {});
    }
    setFbSessionToken(null);
    setFbFriends([]);
    setFbFriendsTotalCount(null);
    setAdAccounts([]);
    setFbPages([]);
    setSelectedAdAccountId('');
    setSelectedPageId('');
    setLiveCampaigns([]);
    setCreatedAdResult(null);
    fetchMetaStatus(null);
    onNotify('Disconnected Facebook account.');
  };

  const handleSearchFriendsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbSessionToken) return;
    await loadFriends(fbSessionToken, friendQuery);
  };

  const handleCreateMetaAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbSessionToken) {
      setAdLaunchError('Connect your Facebook account first to create a live Meta Ad.');
      return;
    }
    if (!selectedAdAccountId) {
      setAdLaunchError('Select a Meta Ad Account (or confirm ads_management permission).');
      return;
    }

    const numericBudget = Number(dailyBudget);
    const dailyBudgetMinor = Math.round(numericBudget * 100);
    if (!Number.isFinite(dailyBudgetMinor) || dailyBudgetMinor < 100) {
      setAdLaunchError('Enter a valid daily budget (minimum 1.00 in account currency).');
      return;
    }

    setIsLaunchingAd(true);
    setAdLaunchError(null);
    setCreatedAdResult(null);

    try {
      const res = await fetch(apiUrl('/api/facebook/ads/create'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fbSessionToken}`,
        },
        body: JSON.stringify({
          adAccountId: selectedAdAccountId,
          pageId: selectedPageId || undefined,
          campaignName: campaignName.trim(),
          dailyBudgetMinor,
          countryCode,
          minAge,
          maxAge,
          headline: headline.trim(),
          primaryText: primaryText.trim(),
          callToAction,
          destinationUrl: destinationUrl.trim(),
          status: launchStatus,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAdLaunchError(json.error || 'Meta Marketing API rejected the ad request.');
        return;
      }
      setCreatedAdResult(json as CreatedAdResult);
      onNotify(`Facebook Ad Campaign ${json.campaignId} created (${json.status}).`);
      loadCampaignsForAccount(fbSessionToken, selectedAdAccountId);
    } catch {
      setAdLaunchError('Network error while creating Meta Ad campaign.');
    } finally {
      setIsLaunchingAd(false);
    }
  };

  const handleSelectCommercialPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setPagePostError('Please choose a PNG, JPEG, or WebP commercial photo.');
      return;
    }
    if (file.size > 5.5 * 1024 * 1024) {
      setPagePostError('Image file must be 5.5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPagePhotoDataUrl(reader.result);
        setPagePhotoName(file.name);
        setPagePostError(null);
      }
    };
    reader.onerror = () => {
      setPagePostError('Could not read selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handlePublishPhotoToPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbSessionToken) {
      setPagePostError('Connect your Facebook account first to post directly to a Page.');
      return;
    }
    if (!selectedPageId) {
      setPagePostError('Select your Vibe Life Facebook Page first.');
      return;
    }
    if (!pagePhotoDataUrl) {
      setPagePostError('Choose your exported Commercial Photo PNG/JPG first.');
      return;
    }
    setIsPostingPhoto(true);
    setPagePostError(null);
    setPagePostResult(null);
    try {
      const res = await fetch(apiUrl('/api/facebook/page/post-photo'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fbSessionToken}`,
        },
        body: JSON.stringify({
          pageId: selectedPageId,
          caption: pagePostCaption.trim(),
          imageDataUrl: pagePhotoDataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPagePostError(json.error || 'Failed to publish photo to your Facebook Page.');
        return;
      }
      setPagePostResult({
        photoId: String(json.photoId || ''),
        postId: String(json.postId || ''),
        pageUrl: String(json.pageUrl || `https://www.facebook.com/${selectedPageId}`),
      });
      onNotify('Commercial photo published to your Facebook Page.');
    } catch {
      setPagePostError('Network error while uploading commercial photo to Facebook.');
    } finally {
      setIsPostingPhoto(false);
    }
  };

  const handleSaveDraft = () => {
    const newDraft: SavedAdDraft = {
      id: `draft_${Date.now()}`,
      campaignName: campaignName.trim() || 'Untitled Friend Ad',
      dailyBudget: dailyBudget.trim() || '50',
      countryCode,
      minAge,
      maxAge,
      headline: headline.trim(),
      primaryText: primaryText.trim(),
      callToAction,
      destinationUrl: destinationUrl.trim(),
      savedAtMs: Date.now(),
    };
    setSavedDrafts((prev) => [newDraft, ...prev].slice(0, 12));
    onNotify('Facebook Ad campaign brief saved.');
  };

  const handleLoadDraft = (draft: SavedAdDraft) => {
    setCampaignName(draft.campaignName);
    setDailyBudget(draft.dailyBudget);
    setCountryCode(draft.countryCode);
    setMinAge(draft.minAge);
    setMaxAge(draft.maxAge);
    setHeadline(draft.headline);
    setPrimaryText(draft.primaryText);
    setCallToAction(draft.callToAction);
    setDestinationUrl(draft.destinationUrl);
    onNotify(`Loaded "${draft.campaignName}" into Ad Builder.`);
  };

  const selectedAccount = adAccounts.find((a) => a.id === selectedAdAccountId) || null;
  const selectedPage = fbPages.find((p) => p.id === selectedPageId) || null;
  const isConnected = Boolean(fbSessionToken && statusInfo?.connected && statusInfo.profile);

  const facebookPeopleLookupUrl = `https://www.facebook.com/search/people/?q=${encodeURIComponent(
    friendQuery.trim() || 'friends'
  )}`;
  const facebookSharerUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
    inviteLinkUrl
  )}`;
  const whatsappInviteUrl = `https://wa.me/?text=${encodeURIComponent(
    `Join me live on Vibelife (free group video room & chat): ${inviteLinkUrl}`
  )}`;

  let previewDomain = 'vibelife.app';
  try {
    previewDomain = new URL(destinationUrl).hostname.toUpperCase();
  } catch {
    previewDomain = 'VIBELIFE.APP';
  }

  return (
    <div className="space-y-5">
      {/* 1. FACEBOOK ACCOUNT CONNECTION CARD */}
      <section className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="font-display font-bold text-base text-[#f4f6fb] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#1877F2]" />
              <span>Facebook Account &amp; Meta Marketing Connection</span>
            </h3>
            <p className="text-xs text-[#93a0ba]">
              Connect Facebook to search mutual app friends and publish Meta Ads that bring friends into your Vibelife video rooms.
            </p>
          </div>

          {isConnected && statusInfo?.profile ? (
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#161c2c] border border-emerald-500/40">
                {statusInfo.profile.pictureUrl ? (
                  <img
                    src={statusInfo.profile.pictureUrl}
                    alt={statusInfo.profile.name}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-[#1877F2] text-white text-[10px] font-bold flex items-center justify-center">
                    FB
                  </div>
                )}
                <span className="text-xs font-semibold text-[#f4f6fb]">
                  {statusInfo.profile.name}
                </span>
              </div>
              <button
                type="button"
                onClick={handleDisconnectFacebook}
                className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-red-400/60 text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleConnectFacebook}
              disabled={isConnectingFb || isLoadingStatus}
              className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166fe5] text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isConnectingFb ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ExternalLink className="w-4 h-4" />
              )}
              <span>{isConnectingFb ? 'Connecting...' : 'Connect Facebook Account'}</span>
            </button>
          )}
        </div>

        {fbAuthError && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
            {fbAuthError}
          </div>
        )}

        {statusInfo && !statusInfo.configured && (
          <div className="rounded-xl bg-[#161c2c] border border-[#21293e] p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#f5c542]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Meta Developer App Setup Required for Live Facebook API Calls</span>
            </div>
            <p className="text-[#c7d0e2] leading-relaxed">
              Add <code className="px-1.5 py-0.5 rounded bg-[#07090f] text-[#00d2ff]">FACEBOOK_APP_ID</code> and{' '}
              <code className="px-1.5 py-0.5 rounded bg-[#07090f] text-[#00d2ff]">FACEBOOK_APP_SECRET</code> to your environment secrets, and register these exact Valid OAuth Redirect URIs in your Meta Developer App:
            </p>
            <div className="grid grid-cols-1 gap-2">
              <div className="flex items-center justify-between gap-2 bg-[#101420] border border-[#21293e] rounded-lg px-3 py-2">
                <span className="font-mono text-[11px] text-[#00d2ff] truncate">
                  {statusInfo.devCallbackUrl}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText('dev-cb', statusInfo.devCallbackUrl, 'Dev Callback URL')
                  }
                  className="text-[11px] font-semibold text-[#f4f6fb] hover:text-[#00d2ff] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedField === 'dev-cb' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy Dev URL</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#101420] border border-[#21293e] rounded-lg px-3 py-2">
                <span className="font-mono text-[11px] text-[#f5c542] truncate">
                  {statusInfo.sharedCallbackUrl}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText('shared-cb', statusInfo.sharedCallbackUrl, 'Shared Callback URL')
                  }
                  className="text-[11px] font-semibold text-[#f4f6fb] hover:text-[#00d2ff] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedField === 'shared-cb' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy Shared URL</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl bg-[#161c2c] border border-[#21293e] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-xs text-[#c7d0e2]">
            <strong className="text-[#f4f6fb]">Vibe Life Logo &amp; Facebook Page:</strong>{' '}
            Download official logo files for your Page profile photo, or open Facebook Page setup.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={apiUrl('/api/download/logo/brand-jpg')}
              download="Vibe-Life-Official-Logo.jpg"
              className="min-h-[34px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Logo (.jpg)</span>
            </a>
            <a
              href={apiUrl('/api/download/logo/png')}
              download="Vibelife-Logo-512x512.png"
              className="min-h-[34px] px-3 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#00d2ff]" />
              <span>Logo (.png)</span>
            </a>
            <a
              href={apiUrl('/api/download/logo/svg')}
              download="Vibelife-Vector-Logo.svg"
              className="min-h-[34px] px-3 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#f5c542]" />
              <span>Vector (.svg)</span>
            </a>
            <a
              href={apiUrl('/api/download/logo/pack')}
              download="Vibe-Life-Logo-And-Page-Kit.zip"
              className="min-h-[34px] px-3 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Full Kit (.zip)</span>
            </a>
            <a
              href="https://www.facebook.com/pages/creation/"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] px-3 rounded-lg bg-[#1877F2] hover:bg-[#166fe5] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Create Vibe Life Page</span>
            </a>
          </div>
        </div>
      </section>

      {/* 2. SEARCH FACEBOOK FRIENDS & INVITE TO VIDEO ROOM */}
      <section className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-[#f4f6fb] flex items-center gap-2">
              <Search className="w-4 h-4 text-[#00d2ff]" />
              <span>Search Facebook Friends &amp; Source Circle</span>
            </h3>
            <p className="text-xs text-[#93a0ba]">
              Find connected Facebook friends who use this app, or look up anyone on Facebook and invite them directly into your video conference.
            </p>
          </div>
          {isConnected && fbSessionToken && (
            <button
              type="button"
              onClick={() => loadFriends(fbSessionToken, friendQuery)}
              disabled={isSearchingFriends}
              className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSearchingFriends ? 'animate-spin' : ''}`} />
              <span>Refresh Friends</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSearchFriendsSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#93a0ba] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={friendQuery}
              onChange={(e) => setFriendQuery(e.target.value)}
              placeholder="Enter Facebook friend's name (e.g. Sipho, Lerato)..."
              className="w-full min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl pl-10 pr-4 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
            />
          </div>

          {isConnected ? (
            <button
              type="submit"
              disabled={isSearchingFriends}
              className="min-h-[44px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>{isSearchingFriends ? 'Searching...' : 'Search Connected Friends'}</span>
            </button>
          ) : null}

          <a
            href={facebookPeopleLookupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-4 rounded-xl bg-[#161c2c] border border-[#1877F2]/60 hover:border-[#1877F2] text-xs font-semibold text-[#f4f6fb] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4 text-[#1877F2]" />
            <span>Search on Facebook People</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#93a0ba]" />
          </a>
        </form>

        {/* Invite Target Room Selector + 1-Click Share Actions */}
        <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f6fb]">
              <Video className="w-4 h-4 text-[#f5c542]" />
              <span>Select Invite Link for Facebook Friends:</span>
            </div>
            <select
              value={selectedInviteRoomId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedInviteRoomId(val);
                setDestinationUrl(
                  val ? `${defaultOrigin}/j/${encodeURIComponent(val)}` : `${defaultOrigin}/app`
                );
              }}
              aria-label="Choose invite target link"
              className="min-h-[38px] bg-[#101420] border border-[#21293e] rounded-lg px-3 text-xs text-[#f4f6fb] outline-none"
            >
              <option value="">Vibelife Platform (/app)</option>
              {activeRooms.map((room) => (
                <option key={room.id} value={room.id}>
                  Group Room: {room.name} (/j/{room.id.slice(0, 12)}...)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => copyText('invite-url', inviteLinkUrl, 'Invite link')}
              className="min-h-[36px] px-3 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedField === 'invite-url' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span>Copy Invite Link</span>
            </button>

            <a
              href={facebookSharerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-lg bg-[#1877F2]/20 border border-[#1877F2]/50 hover:bg-[#1877F2]/30 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5 text-[#68a8ff]" />
              <span>Share Invite on Facebook</span>
            </a>

            <a
              href={whatsappInviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Send via WhatsApp</span>
            </a>
          </div>
        </div>

        {/* Connected Facebook Friends Results */}
        {friendsError && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
            {friendsError}
          </div>
        )}

        {isConnected ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#93a0ba]">
              <span>
                Showing {fbFriends.length} mutual app friend(s)
                {fbFriendsTotalCount !== null
                  ? ` · ${fbFriendsTotalCount.toLocaleString()} total Facebook friends`
                  : ''}
              </span>
              <span className="text-[11px] text-[#71809e]">
                Meta API note: Graph API returns friends who also authorized this app; use Share or Facebook Ads below to reach all other friends.
              </span>
            </div>

            {fbFriends.length === 0 ? (
              <div className="rounded-xl bg-[#161c2c] border border-[#21293e] p-4 text-xs text-[#93a0ba] leading-relaxed">
                No mutual app-connected Facebook friends matched{' '}
                {friendQuery.trim() ? `"${friendQuery.trim()}"` : 'yet'}. Share your invite link above or create a targeted Facebook Ad below so your Facebook friends can join you on Vibelife!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {fbFriends.map((friend) => (
                  <div
                    key={friend.id}
                    className="p-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {friend.pictureUrl ? (
                        <img
                          src={friend.pictureUrl}
                          alt={friend.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-[#21293e] shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#101420] border border-[#21293e] flex items-center justify-center text-xs font-bold text-[#00d2ff] shrink-0">
                          {friend.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-[#f4f6fb] truncate">
                          {friend.name}
                        </div>
                        <div className="text-[11px] text-[#93a0ba]">Facebook Friend</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          `inv-${friend.id}`,
                          `Hey ${friend.name}, join me live in Vibelife: ${inviteLinkUrl}`,
                          `Invite message for ${friend.name}`
                        )
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Copy Invite</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl bg-[#161c2c] border border-[#21293e] p-4 text-xs text-[#93a0ba] leading-relaxed">
            Connect your Facebook account above to query mutual friends via Meta Graph API, or click{' '}
            <strong className="text-[#f4f6fb]">Search on Facebook People</strong> /{' '}
            <strong className="text-[#f4f6fb]">Share Invite on Facebook</strong> right away.
          </div>
        )}
      </section>

      {/* 3. CREATE FACEBOOK AD TO SOURCE FRIENDS */}
      <section className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-[#f4f6fb] flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#f5c542]" />
              <span>Create Facebook Ad to Source Friends</span>
            </h3>
            <p className="text-xs text-[#93a0ba]">
              Build a Facebook Feed traffic campaign to invite new friends and community members directly into Vibelife or your group video room.
            </p>
          </div>
          <a
            href="https://adsmanager.facebook.com/adsmanager/manage/campaigns"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Open Meta Ads Manager</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Ad Builder Form */}
          <form onSubmit={handleCreateMetaAd} className="xl:col-span-7 space-y-3.5">
            {isConnected && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#161c2c] border border-[#21293e]">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-[#c7d0e2]">
                      Meta Ad Account
                    </label>
                    {fbSessionToken && (
                      <button
                        type="button"
                        onClick={() => loadAdAccountsAndPages(fbSessionToken)}
                        className="text-[11px] text-[#00d2ff] hover:underline cursor-pointer"
                      >
                        {isLoadingAccounts ? 'Loading...' : 'Reload'}
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedAdAccountId}
                    onChange={(e) => setSelectedAdAccountId(e.target.value)}
                    className="w-full min-h-[40px] bg-[#101420] border border-[#21293e] rounded-lg px-3 text-xs text-[#f4f6fb] outline-none"
                  >
                    {adAccounts.length === 0 ? (
                      <option value="">No Ad Accounts found</option>
                    ) : (
                      adAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.currency} · {acc.id})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#c7d0e2] mb-1">
                    Facebook Page (for Ad Creative)
                  </label>
                  <select
                    value={selectedPageId}
                    onChange={(e) => setSelectedPageId(e.target.value)}
                    className="w-full min-h-[40px] bg-[#101420] border border-[#21293e] rounded-lg px-3 text-xs text-[#f4f6fb] outline-none"
                  >
                    <option value="">Campaign &amp; Ad Set only (no Page)</option>
                    {fbPages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                {accountsError && (
                  <p className="sm:col-span-2 text-xs text-amber-300">{accountsError}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Campaign Name
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  maxLength={120}
                  required
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Daily Budget ({selectedAccount?.currency || 'ZAR / USD'})
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={dailyBudget}
                  onChange={(e) => setDailyBudget(e.target.value)}
                  required
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Target Country
                </label>
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Min Age (18–65)
                </label>
                <input
                  type="number"
                  min={18}
                  max={65}
                  value={minAge}
                  onChange={(e) => setMinAge(Math.max(18, Math.min(65, Number(e.target.value) || 18)))}
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Max Age ({minAge}–65)
                </label>
                <input
                  type="number"
                  min={minAge}
                  max={65}
                  value={maxAge}
                  onChange={(e) =>
                    setMaxAge(Math.max(minAge, Math.min(65, Number(e.target.value) || 45)))
                  }
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                Ad Headline
              </label>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                maxLength={120}
                required
                className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                Primary Ad Copy
              </label>
              <textarea
                rows={3}
                value={primaryText}
                onChange={(e) => setPrimaryText(e.target.value)}
                maxLength={500}
                required
                className="w-full bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl p-3 text-sm text-[#f4f6fb] outline-none resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Destination Invite URL
                </label>
                <input
                  type="url"
                  value={destinationUrl}
                  onChange={(e) => setDestinationUrl(e.target.value)}
                  required
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-xs text-[#f4f6fb] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                    CTA Button
                  </label>
                  <select
                    value={callToAction}
                    onChange={(e) =>
                      setCallToAction(e.target.value as 'LEARN_MORE' | 'SIGN_UP' | 'WATCH_MORE')
                    }
                    className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] rounded-xl px-2.5 text-xs text-[#f4f6fb] outline-none"
                  >
                    <option value="LEARN_MORE">Learn More</option>
                    <option value="SIGN_UP">Sign Up</option>
                    <option value="WATCH_MORE">Watch More</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                    Initial Status
                  </label>
                  <select
                    value={launchStatus}
                    onChange={(e) => setLaunchStatus(e.target.value as 'PAUSED' | 'ACTIVE')}
                    className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] rounded-xl px-2.5 text-xs text-[#f4f6fb] outline-none"
                  >
                    <option value="PAUSED">Paused (Safe)</option>
                    <option value="ACTIVE">Active (Live)</option>
                  </select>
                </div>
              </div>
            </div>

            {activeRooms.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#93a0ba]">Point ad directly to room:</span>
                {activeRooms.slice(0, 3).map((room) => {
                  const roomUrl = `${defaultOrigin}/j/${encodeURIComponent(room.id)}`;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setDestinationUrl(roomUrl)}
                      className="min-h-[28px] px-2.5 rounded-lg bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[11px] font-medium text-[#00d2ff] cursor-pointer"
                    >
                      {room.name}
                    </button>
                  );
                })}
              </div>
            )}

            {adLaunchError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/35 p-3 text-xs text-red-200 leading-relaxed">
                {adLaunchError}
              </div>
            )}

            {createdAdResult && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5 space-y-2 text-xs text-emerald-200">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>
                    Meta Ad Campaign Created ({createdAdResult.status})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[11px]">
                  <span>Campaign ID: {createdAdResult.campaignId}</span>
                  <span>Ad Set ID: {createdAdResult.adSetId}</span>
                  {createdAdResult.creativeId && (
                    <span>Creative ID: {createdAdResult.creativeId}</span>
                  )}
                  {createdAdResult.adId && <span>Ad ID: {createdAdResult.adId}</span>}
                </div>
                {createdAdResult.partialNote && (
                  <p className="text-[11px] text-amber-200">{createdAdResult.partialNote}</p>
                )}
                <a
                  href={createdAdResult.adsManagerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00d2ff] hover:underline"
                >
                  <span>Review Campaign in Meta Ads Manager</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={isLaunchingAd || !isConnected || !selectedAdAccountId}
                className="min-h-[44px] px-5 rounded-xl bg-[#f5c542] text-[#050811] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                {isLaunchingAd ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>
                  {isLaunchingAd
                    ? 'Publishing to Meta...'
                    : isConnected
                      ? 'Create Facebook Ad Campaign'
                      : 'Connect Facebook Above to Publish'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleSaveDraft}
                className="min-h-[44px] px-4 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-[#00d2ff]" />
                <span>Save Ad Brief</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  copyText(
                    'ad-copy',
                    `${headline}\n\n${primaryText}\nJoin here: ${destinationUrl}`,
                    'Ad copy & invite link'
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Ad Copy</span>
              </button>
            </div>
          </form>

          {/* Live Facebook Sponsored Ad Preview */}
          <div className="xl:col-span-5 space-y-3">
            <div className="text-xs font-semibold text-[#93a0ba] uppercase tracking-wider">
              Live Facebook Feed Ad Preview
            </div>
            <div className="rounded-2xl bg-[#161c2c] border border-[#21293e] overflow-hidden shadow-lg">
              <div className="p-3.5 flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#00d2ff] to-[#1877F2] flex items-center justify-center text-xs font-bold text-white shrink-0">
                  VL
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#f4f6fb] truncate">
                    {selectedPage?.name || 'Vibelife Community'}
                  </div>
                  <div className="text-[11px] text-[#93a0ba]">
                    Sponsored · {countryCode} · Ages {minAge}–{maxAge}
                  </div>
                </div>
              </div>

              <div className="px-3.5 pb-3 text-xs text-[#e6ebf5] leading-relaxed whitespace-pre-wrap break-words">
                {primaryText || 'Invite friends to your live group video room on Vibelife.'}
              </div>

              <div className="bg-gradient-to-br from-[#0c1428] via-[#12203f] to-[#08101f] border-y border-[#21293e] p-5 space-y-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#00d2ff]/15 border border-[#00d2ff]/40 text-[11px] font-semibold text-[#00d2ff]">
                  <Video className="w-3.5 h-3.5" />
                  <span>Group Video Room · Private Calls &amp; Live Chat</span>
                </div>
                <div className="font-display font-bold text-base text-white leading-snug">
                  {headline || 'Join Us Live on Vibelife'}
                </div>
                <div className="text-[11px] text-[#93a0ba] truncate">{destinationUrl}</div>
              </div>

              <div className="p-3.5 bg-[#101420] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#93a0ba] uppercase tracking-wide truncate">
                    {previewDomain}
                  </div>
                  <div className="text-xs font-bold text-[#f4f6fb] truncate">
                    {headline || 'Join Vibelife'}
                  </div>
                </div>
                <span className="min-h-[34px] px-3.5 rounded-lg bg-[#21293e] text-xs font-bold text-[#f4f6fb] inline-flex items-center shrink-0">
                  {callToAction === 'SIGN_UP'
                    ? 'Sign Up'
                    : callToAction === 'WATCH_MORE'
                      ? 'Watch More'
                      : 'Learn More'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Active Meta Campaigns (when connected) & Saved Ad Briefs */}
        {(liveCampaigns.length > 0 || savedDrafts.length > 0) && (
          <div className="pt-4 border-t border-[#21293e] grid grid-cols-1 lg:grid-cols-2 gap-4">
            {liveCampaigns.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#f4f6fb]">
                  Meta Campaigns on {selectedAccount?.name || selectedAdAccountId}
                </h4>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {liveCampaigns.map((camp) => (
                    <div
                      key={camp.id}
                      className="p-3 rounded-xl bg-[#161c2c] border border-[#21293e] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#f4f6fb] truncate">{camp.name}</div>
                        <div className="text-[11px] text-[#93a0ba]">
                          ID: {camp.id} · {camp.objective || 'OUTCOME_TRAFFIC'}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                          camp.status === 'ACTIVE'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {camp.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {savedDrafts.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#f4f6fb]">
                  Saved Friend-Sourcing Ad Briefs ({savedDrafts.length})
                </h4>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {savedDrafts.map((draft) => (
                    <div
                      key={draft.id}
                      className="p-3 rounded-xl bg-[#161c2c] border border-[#21293e] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#f4f6fb] truncate">
                          {draft.campaignName}
                        </div>
                        <div className="text-[11px] text-[#93a0ba] truncate">
                          {draft.countryCode} · Ages {draft.minAge}–{draft.maxAge} · Daily{' '}
                          {draft.dailyBudget}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLoadDraft(draft)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-[11px] font-semibold text-[#00d2ff] cursor-pointer"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSavedDrafts((prev) => prev.filter((d) => d.id !== draft.id))
                          }
                          aria-label={`Delete ${draft.campaignName}`}
                          className="min-w-[30px] min-h-[30px] rounded-lg bg-[#101420] border border-[#21293e] hover:border-red-400/60 text-[#93a0ba] hover:text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. PUBLISH COMMERCIAL PHOTO TO YOUR VIBE LIFE FACEBOOK PAGE */}
      <section className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-[#f4f6fb] flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#00d2ff]" />
              <span>Post Commercial Photo to Your Vibe Life Facebook Page</span>
            </h3>
            <p className="text-xs text-[#93a0ba]">
              Once you create your Vibe Life Page and connect Facebook above, upload your exported Commercial Photo (with old advert + Vibe Life graphics &amp; logo) to publish straight to your Page feed.
            </p>
          </div>
          <a
            href="https://www.facebook.com/pages/creation/"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] px-3 rounded-xl bg-[#1877F2]/20 border border-[#1877F2]/50 hover:bg-[#1877F2]/30 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Open Facebook Page Creator</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <form onSubmit={handlePublishPhotoToPage} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Target Facebook Page
                </label>
                <select
                  value={selectedPageId}
                  onChange={(e) => setSelectedPageId(e.target.value)}
                  disabled={!isConnected || fbPages.length === 0}
                  className="w-full min-h-[42px] bg-[#161c2c] border border-[#21293e] rounded-xl px-3 text-xs text-[#f4f6fb] outline-none disabled:opacity-55"
                >
                  {fbPages.length === 0 ? (
                    <option value="">
                      {isConnected
                        ? 'No managed Pages found yet — create Vibe Life Page first'
                        : 'Connect Facebook Account above first'}
                    </option>
                  ) : (
                    fbPages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (ID: {p.id})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                  Select Exported Commercial Photo
                </label>
                <label className="min-h-[42px] px-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] flex items-center justify-between gap-2 cursor-pointer">
                  <span className="truncate">
                    {pagePhotoName || 'Choose Commercial PNG / JPG...'}
                  </span>
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleSelectCommercialPhotoFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#c7d0e2] mb-1">
                Facebook Page Post Caption
              </label>
              <textarea
                rows={3}
                value={pagePostCaption}
                onChange={(e) => setPagePostCaption(e.target.value)}
                maxLength={2000}
                className="w-full bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl p-3 text-xs sm:text-sm text-[#f4f6fb] outline-none resize-y"
              />
            </div>

            {pagePostError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/35 p-3 text-xs text-red-200">
                {pagePostError}
              </div>
            )}

            {pagePostResult && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Published photo ID <code className="font-mono">{pagePostResult.photoId}</code> to your Facebook Page!
                </span>
                <a
                  href={pagePostResult.pageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#00d2ff] hover:underline inline-flex items-center gap-1"
                >
                  <span>View Facebook Page</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            <button
              type="submit"
              disabled={isPostingPhoto || !isConnected || !selectedPageId || !pagePhotoDataUrl}
              className="min-h-[44px] px-5 rounded-xl bg-[#00d2ff] text-[#050811] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              {isPostingPhoto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isPostingPhoto
                  ? 'Posting Photo to Page...'
                  : 'Publish Commercial Photo to Facebook Page'}
              </span>
            </button>
          </div>

          <div className="lg:col-span-5 rounded-xl bg-[#161c2c] border border-[#21293e] p-3 space-y-2">
            <div className="text-[11px] font-semibold text-[#93a0ba] uppercase tracking-wider">
              Commercial Photo Upload Preview
            </div>
            {pagePhotoDataUrl ? (
              <img
                src={pagePhotoDataUrl}
                alt={pagePhotoName || 'Vibe Life commercial photo preview'}
                referrerPolicy="no-referrer"
                className="w-full max-h-60 object-contain rounded-lg bg-[#07090f]"
              />
            ) : (
              <div className="h-40 rounded-lg border border-dashed border-[#2c3754] bg-[#0c101b] flex flex-col items-center justify-center text-center px-4 text-xs text-[#93a0ba] gap-1.5">
                <ImageIcon className="w-6 h-6 text-[#00d2ff]/70" />
                <span>
                  Export your Commercial Photo PNG from the Vibelife Home Page Studio, then select it here to post directly to your Facebook Page.
                </span>
              </div>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
