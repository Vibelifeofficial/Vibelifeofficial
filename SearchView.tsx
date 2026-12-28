import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { apiUrl, isSafeHttpUrl } from '../lib/apiBase';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  ExternalLink,
  FileText,
  Globe,
  Heart,
  Layers,
  MapPin,
  Megaphone,
  MessageSquare,
  Search,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_MY_STARTER_FRIENDS,
  STARTER_FRIEND_EDGES,
  STARTER_PEOPLE,
} from '../data/starterData';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import {
  acceptFriendRequest,
  removeFriendship,
  sendFriendRequest,
  subscribeMyFriendships,
  subscribePublicProfiles,
  updateMyPublicProfile,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  makeFriendshipId,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeFriendship,
  type VibePage,
  type VibePeopleRecommendation,
  type VibePost,
  type VibePublicProfile,
  type VibeTab,
  type VibeVideoRoom,
  type WebSearchResult,
} from '../types/vibe';
import { FacebookFriendsAdsPanel } from './FacebookFriendsAdsPanel';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import { ReactionBar } from './ReactionBar';

interface SearchViewProps {
  user: User | null;
  authMember?: RegisteredMember | null;
  posts: VibePost[];
  pages: VibePage[];
  videoRooms?: VibeVideoRoom[];
  likedMap: Record<string, boolean>;
  followedMap: Record<string, boolean>;
  verifiedUserIds?: string[];
  verifiedPageIds?: string[];
  onToggleLike: (post: VibePost) => Promise<void>;
  onToggleFollow: (page: VibePage) => Promise<void>;
  onNavigateTab: (tab: VibeTab) => void;
  onOpenVerification?: (targetType?: 'user' | 'page', pageId?: string) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

type SearchSection = 'vibelife' | 'facebook' | 'online';
type SearchCategoryFilter = 'people' | 'posts' | 'pages';
const ALL_CATEGORY_FILTERS: SearchCategoryFilter[] = ['people', 'posts', 'pages'];

const STARTER_FRIENDS_STORAGE_KEY = 'vibelife_starter_friends_v1';

function loadSavedStarterFriendIds(): string[] {
  if (typeof window === 'undefined') return DEFAULT_MY_STARTER_FRIENDS;
  try {
    const raw = window.localStorage.getItem(STARTER_FRIENDS_STORAGE_KEY);
    if (!raw) return DEFAULT_MY_STARTER_FRIENDS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is string => typeof id === 'string');
    }
    return DEFAULT_MY_STARTER_FRIENDS;
  } catch {
    return DEFAULT_MY_STARTER_FRIENDS;
  }
}

export function SearchView({
  user,
  authMember = null,
  posts,
  pages,
  videoRooms = [],
  likedMap,
  followedMap,
  verifiedUserIds = [],
  verifiedPageIds = [],
  onToggleLike,
  onToggleFollow,
  onNavigateTab,
  onOpenVerification,
  onRequireAuth,
  onNotify,
}: SearchViewProps) {
  const [section, setSection] = useState<SearchSection>('vibelife');

  // --- Vibelife Search & Category Toggle Filters (People, Posts, Pages) ---
  const [peopleQuery, setPeopleQuery] = useState('');
  const [activeFilters, setActiveFilters] = useState<Set<SearchCategoryFilter>>(
    () => new Set(ALL_CATEGORY_FILTERS)
  );
  const [dbProfiles, setDbProfiles] = useState<VibePublicProfile[]>([]);
  const [dbMyFriendships, setDbMyFriendships] = useState<VibeFriendship[]>([]);
  const [starterFriendIds, setStarterFriendIds] = useState<string[]>(loadSavedStarterFriendIds);
  const [pickedFriendUid, setPickedFriendUid] = useState<string | null>(null);
  const [isEditingMyCard, setIsEditingMyCard] = useState(false);

  const [myDisplayName, setMyDisplayName] = useState('');
  const [myHandle, setMyHandle] = useState('');
  const [myCity, setMyCity] = useState('');
  const [myBio, setMyBio] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // --- Web Search State ---
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [results, setResults] = useState<WebSearchResult[]>([]);
  const [googleUrl, setGoogleUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  // Subscribe to public profiles when signed in with verified Firebase Auth
  useEffect(() => {
    if (!isVerifiedFirebaseUser(user)) {
      setDbProfiles([]);
      return;
    }
    const unsubProfiles = subscribePublicProfiles(setDbProfiles);
    return () => {
      unsubProfiles();
    };
  }, [user]);

  useEffect(() => {
    if (!isVerifiedFirebaseUser(user)) {
      setDbMyFriendships([]);
      return;
    }
    return subscribeMyFriendships(user.uid, setDbMyFriendships);
  }, [user]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        STARTER_FRIENDS_STORAGE_KEY,
        JSON.stringify(starterFriendIds)
      );
      window.dispatchEvent(new Event('vibelife-friends-updated'));
    } catch {
      // Ignore storage quota errors
    }
  }, [starterFriendIds]);

  const selfUid = user?.uid || 'guest_self';

  const myDbProfile = useMemo(
    () => (user ? dbProfiles.find((p) => p.uid === user.uid) || null : null),
    [dbProfiles, user]
  );

  useEffect(() => {
    if (myDbProfile) {
      setMyDisplayName(myDbProfile.displayName);
      setMyHandle(myDbProfile.handle);
      setMyCity(myDbProfile.city || '');
      setMyBio(myDbProfile.bio || '');
    } else if (user) {
      setMyDisplayName(user.displayName || 'Vibe Member');
      setMyHandle((user.displayName || 'vibe').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20));
      setMyCity('');
      setMyBio('');
    }
  }, [myDbProfile, user]);

  // Unified discoverable profiles (Firestore real members + curated starter community)
  const allProfiles = useMemo(() => {
    const map = new Map<string, VibePublicProfile>();
    for (const p of STARTER_PEOPLE) {
      map.set(p.uid, p);
    }
    for (const p of dbProfiles) {
      map.set(p.uid, p);
    }
    return Array.from(map.values()).filter((p) => p.uid !== selfUid);
  }, [dbProfiles, selfUid]);

  const profileById = useMemo(() => {
    const map = new Map<string, VibePublicProfile>();
    for (const p of allProfiles) {
      map.set(p.uid, p);
    }
    return map;
  }, [allProfiles]);

  // Real Firestore pending requests involving current signed-in user
  const incomingRequests = useMemo(() => {
    if (!user) return [];
    return dbMyFriendships.filter(
      (f) => f.status === 'pending' && f.requestedBy !== user.uid
    );
  }, [dbMyFriendships, user]);

  const outgoingRequestsMap = useMemo(() => {
    const map = new Map<string, VibeFriendship>();
    if (!user) return map;
    for (const f of dbMyFriendships) {
      if (f.status === 'pending' && f.requestedBy === user.uid) {
        const otherId = f.userA === user.uid ? f.userB : f.userA;
        map.set(otherId, f);
      }
    }
    return map;
  }, [dbMyFriendships, user]);

  const incomingRequestsMap = useMemo(() => {
    const map = new Map<string, VibeFriendship>();
    if (!user) return map;
    for (const f of dbMyFriendships) {
      if (f.status === 'pending' && f.requestedBy !== user.uid) {
        const otherId = f.userA === user.uid ? f.userB : f.userA;
        map.set(otherId, f);
      }
    }
    return map;
  }, [dbMyFriendships, user]);

  // Complete accepted social adjacency list merging Firestore friendships + starter graph
  const adjacencyMap = useMemo(() => {
    const adj = new Map<string, Set<string>>();
    const addEdge = (a: string, b: string) => {
      if (!a || !b || a === b) return;
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a)!.add(b);
      adj.get(b)!.add(a);
    };

    for (const [a, b] of STARTER_FRIEND_EDGES) {
      addEdge(a, b);
    }
    for (const uid of starterFriendIds) {
      addEdge(selfUid, uid);
    }
    for (const edge of dbMyFriendships) {
      if (edge.status === 'accepted') {
        addEdge(edge.userA, edge.userB);
      }
    }
    return adj;
  }, [starterFriendIds, dbMyFriendships, selfUid]);

  const myDirectFriendIds = useMemo(() => {
    return adjacencyMap.get(selfUid) || new Set<string>();
  }, [adjacencyMap, selfUid]);

  const myFriendsList = useMemo(() => {
    const list: VibePublicProfile[] = [];
    for (const uid of myDirectFriendIds) {
      const p = profileById.get(uid);
      if (p) list.push(p);
    }
    return list.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [myDirectFriendIds, profileById]);

  // Clear picked friend if they were unfriended
  useEffect(() => {
    if (pickedFriendUid && !myDirectFriendIds.has(pickedFriendUid)) {
      setPickedFriendUid(null);
    }
  }, [pickedFriendUid, myDirectFriendIds]);

  const pickedFriendProfile = useMemo(
    () => (pickedFriendUid ? profileById.get(pickedFriendUid) || null : null),
    [pickedFriendUid, profileById]
  );

  // Compute Friend-of-a-Friend (People You May Know) + Mutual Friends
  const { peopleYouMayKnow, widerCommunity } = useMemo(() => {
    const mutualsByCandidate = new Map<string, VibePublicProfile[]>();

    for (const friendId of myDirectFriendIds) {
      const friendProfile = profileById.get(friendId);
      if (!friendProfile) continue;
      const theirFriends = adjacencyMap.get(friendId);
      if (!theirFriends) continue;

      for (const candidateId of theirFriends) {
        if (candidateId === selfUid) continue;
        if (myDirectFriendIds.has(candidateId)) continue;
        if (!profileById.has(candidateId)) continue;
        const arr = mutualsByCandidate.get(candidateId) || [];
        arr.push(friendProfile);
        mutualsByCandidate.set(candidateId, arr);
      }
    }

    const pymk: VibePeopleRecommendation[] = [];
    const wider: VibePeopleRecommendation[] = [];

    for (const profile of allProfiles) {
      if (myDirectFriendIds.has(profile.uid)) continue;
      const mutuals = mutualsByCandidate.get(profile.uid) || [];
      if (mutuals.length > 0) {
        pymk.push({
          profile,
          mutualFriends: mutuals,
          degree: 2,
        });
      } else {
        wider.push({
          profile,
          mutualFriends: [],
          degree: 3,
        });
      }
    }

    pymk.sort((a, b) => b.mutualFriends.length - a.mutualFriends.length);

    return {
      peopleYouMayKnow: pymk,
      widerCommunity: wider,
    };
  }, [myDirectFriendIds, profileById, adjacencyMap, selfUid, allProfiles]);

  // Filter PYMK when a specific friend's circle is picked
  const displayedPymk = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    const matchesSearch = (p: VibePublicProfile) =>
      !q ||
      p.displayName.toLowerCase().includes(q) ||
      p.handle.toLowerCase().includes(q) ||
      (p.city || '').toLowerCase().includes(q) ||
      (p.bio || '').toLowerCase().includes(q);

    if (!pickedFriendUid) {
      return peopleYouMayKnow.filter((rec) => matchesSearch(rec.profile));
    }

    const pickedFriendsSet = adjacencyMap.get(pickedFriendUid) || new Set<string>();
    return peopleYouMayKnow
      .filter(
        (rec) =>
          pickedFriendsSet.has(rec.profile.uid) && matchesSearch(rec.profile)
      );
  }, [peopleYouMayKnow, pickedFriendUid, adjacencyMap, peopleQuery]);

  // Also allow peeking into who in your picked friend's circle you ALREADY know
  const sharedThroughPickedFriend = useMemo(() => {
    if (!pickedFriendUid) return [];
    const pickedFriendsSet = adjacencyMap.get(pickedFriendUid) || new Set<string>();
    const list: VibePublicProfile[] = [];
    for (const uid of pickedFriendsSet) {
      if (uid === selfUid) continue;
      if (myDirectFriendIds.has(uid)) {
        const p = profileById.get(uid);
        if (p) list.push(p);
      }
    }
    return list;
  }, [pickedFriendUid, adjacencyMap, selfUid, myDirectFriendIds, profileById]);

  const filteredFriends = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    if (!q) return myFriendsList;
    return myFriendsList.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.handle.toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q) ||
        (p.bio || '').toLowerCase().includes(q)
    );
  }, [myFriendsList, peopleQuery]);

  const filteredWider = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    if (!q) return widerCommunity;
    return widerCommunity.filter(
      ({ profile: p }) =>
        p.displayName.toLowerCase().includes(q) ||
        p.handle.toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q) ||
        (p.bio || '').toLowerCase().includes(q)
    );
  }, [widerCommunity, peopleQuery]);

  const filteredPosts = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (post.visibility !== 'public') return false;
      if (!q) return true;
      return (
        post.authorName.toLowerCase().includes(q) ||
        post.text.toLowerCase().includes(q)
      );
    });
  }, [posts, peopleQuery]);

  const filteredPages = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (page) =>
        page.name.toLowerCase().includes(q) ||
        page.category.toLowerCase().includes(q) ||
        page.ownerName.toLowerCase().includes(q) ||
        (page.description || '').toLowerCase().includes(q)
    );
  }, [pages, peopleQuery]);

  const peopleTotalCount =
    filteredFriends.length + displayedPymk.length + filteredWider.length;
  const allCategoriesSelected =
    activeFilters.size === ALL_CATEGORY_FILTERS.length;

  const handleToggleCategory = (category: SearchCategoryFilter) => {
    setActiveFilters((prev) => {
      if (prev.size === ALL_CATEGORY_FILTERS.length) {
        return new Set([category]);
      }
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
        if (next.size === 0) {
          return new Set(ALL_CATEGORY_FILTERS);
        }
      } else {
        next.add(category);
      }
      return next;
    });
  };

  const handleResetFilters = () => {
    setActiveFilters(new Set(ALL_CATEGORY_FILTERS));
  };

  const handleAddFriend = async (target: VibePublicProfile) => {
    if (target.isStarter) {
      if (starterFriendIds.includes(target.uid)) return;
      setStarterFriendIds((prev) => [...prev, target.uid]);
      const theirCircleCount = (adjacencyMap.get(target.uid)?.size || 0);
      onNotify(
        theirCircleCount > 0
          ? `Added ${target.displayName} — their friends now appear in People You May Know.`
          : `Added ${target.displayName} to your friends.`
      );
      return;
    }

    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before sending friend requests.');
      return;
    }

    await sendFriendRequest(user.uid, target.uid, user);
    onNotify(`Friend request sent to ${target.displayName}.`);
  };

  const handleRemoveFriend = async (target: VibePublicProfile) => {
    if (target.isStarter) {
      setStarterFriendIds((prev) => prev.filter((id) => id !== target.uid));
      if (pickedFriendUid === target.uid) {
        setPickedFriendUid(null);
      }
      onNotify(`Removed ${target.displayName} from your friends.`);
      return;
    }

    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before updating friend connections.');
      return;
    }
    const pairId = makeFriendshipId(user.uid, target.uid);
    await removeFriendship(pairId);
    onNotify(`Updated connection with ${target.displayName}.`);
  };

  const handleAcceptFriendEdge = async (
    edgeId: string,
    requesterUid: string,
    successMessage: string
  ) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before accepting friend requests.');
      return;
    }
    await acceptFriendRequest(edgeId, {
      acceptorUser: user,
      requesterUid,
    });
    onNotify(successMessage);
  };

  const handleRemoveFriendEdge = async (edgeId: string, successMessage: string) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before updating friend requests.');
      return;
    }
    await removeFriendship(edgeId);
    onNotify(successMessage);
  };

  const handleSaveMyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before saving your public friend card.');
      return;
    }
    setIsSavingProfile(true);
    try {
      await updateMyPublicProfile(
        user.uid,
        {
          displayName: myDisplayName,
          handle: myHandle,
          city: myCity,
          bio: myBio,
        },
        user
      );
      setIsEditingMyCard(false);
      onNotify('Public friend card updated.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // --- Web Search ---
  const runSearch = async (term?: string) => {
    const q = (term ?? query).trim();
    if (!q) return;
    setActiveQuery(q);
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(apiUrl(`/api/search?q=${encodeURIComponent(q)}`));
      if (!res.ok) throw new Error('Search service returned an error.');
      const data = await res.json();
      setResults(Array.isArray(data.results) ? data.results : []);
      setGoogleUrl(
        typeof data.googleUrl === 'string'
          ? data.googleUrl
          : `https://www.google.com/search?q=${encodeURIComponent(q)}`
      );
    } catch {
      setError('Web search is temporarily unavailable. Use Open in Google below.');
      setGoogleUrl(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
      setResults([]);
    } finally {
      setIsLoading(false);
    }
  };

  const quickTopics = [
    'Richards Bay',
    'KwaZulu-Natal',
    'Community Events',
    'Live Video',
  ];

  return (
    <div className="space-y-5">
      {/* Section Header + Top Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#F5C542]">
            {section === 'vibelife'
              ? 'Discover VibeLife'
              : section === 'facebook'
                ? 'Facebook Friends & Ads'
                : 'Web Search'}
          </h2>
          <p className="text-xs text-[#C7D4EA]">
            {section === 'vibelife'
              ? 'Discover posts, people, trending videos and communities across VibeLife'
              : section === 'facebook'
                ? 'Connect Facebook to search mutual friends, invite your circle, and create Meta Ads to source friends'
                : 'Search Wikipedia, instant web answers, and topics cleanly inside VibeLife'}
          </p>
        </div>

        <div className="inline-flex flex-wrap bg-[#0D1829] border border-[#1E3252] rounded-xl p-1 gap-1">
          <button
            type="button"
            onClick={() => setSection('vibelife')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'vibelife'
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Vibelife Search</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('facebook')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'facebook'
                ? 'bg-[#1877F2] text-white'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Facebook &amp; Ads</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('online')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'online'
                ? 'bg-[#f5c542] text-[#050811]'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Search</span>
          </button>
        </div>
      </div>

      {/* ================= VIBELIFE SEARCH (PEOPLE, POSTS, PAGES) ================= */}
      {section === 'vibelife' ? (
        <div className="space-y-5">
          {/* Search Bar, Category Toggle Filters & Profile Setup */}
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#93a0ba] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={peopleQuery}
                  onChange={(e) => setPeopleQuery(e.target.value)}
                  placeholder="Search people, posts, or creator pages..."
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl pl-10 pr-9 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
                />
                {peopleQuery && (
                  <button
                    type="button"
                    onClick={() => setPeopleQuery('')}
                    aria-label="Clear search query"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#93a0ba] hover:text-white p-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {user ? (
                <button
                  type="button"
                  onClick={() => setIsEditingMyCard((prev) => !prev)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isEditingMyCard ? 'Close My Card' : 'Edit My Public Card'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="min-h-[44px] px-4 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In to Join Directory
                </button>
              )}

              {onOpenVerification && (
                <button
                  type="button"
                  onClick={() => onOpenVerification('user')}
                  className={`min-h-[44px] px-4 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    authMember && verifiedUserIds.includes(authMember.uid)
                      ? 'bg-[#00d2ff]/12 border-[#00d2ff]/45 text-[#00d2ff]'
                      : 'bg-[#13223A] border-[#00d2ff]/50 hover:border-[#00d2ff] text-[#00d2ff]'
                  }`}
                >
                  <BadgeCheck className="w-4 h-4" />
                  <span>
                    {authMember && verifiedUserIds.includes(authMember.uid)
                      ? 'Verified Profile'
                      : 'Get Verified · Free'}
                  </span>
                </button>
              )}
            </div>

            {/* Interactive Toggle Filters: All / People / Posts / Pages */}
            <div
              role="group"
              aria-label="Refine Vibelife search results"
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                aria-pressed={allCategoriesSelected}
                onClick={handleResetFilters}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  allCategoriesSelected
                    ? 'bg-[#00d2ff] border-[#00d2ff] text-[#050811]'
                    : 'bg-[#13223A] border-[#1E3252] text-[#c7d0e2] hover:border-[#00d2ff]'
                }`}
              >
                <span>All</span>
                <span className="font-mono-tabular opacity-80">
                  {peopleTotalCount + filteredPosts.length + filteredPages.length}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={activeFilters.has('people')}
                onClick={() => handleToggleCategory('people')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeFilters.has('people') && !allCategoriesSelected
                    ? 'bg-[#00d2ff] border-[#00d2ff] text-[#050811]'
                    : activeFilters.has('people')
                    ? 'bg-[#13223A] border-[#00d2ff]/50 text-[#f4f6fb] hover:border-[#00d2ff]'
                    : 'bg-[#13223A] border-[#1E3252] text-[#93a0ba] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>People</span>
                <span className="font-mono-tabular opacity-80">{peopleTotalCount}</span>
              </button>

              <button
                type="button"
                aria-pressed={activeFilters.has('posts')}
                onClick={() => handleToggleCategory('posts')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeFilters.has('posts') && !allCategoriesSelected
                    ? 'bg-[#00d2ff] border-[#00d2ff] text-[#050811]'
                    : activeFilters.has('posts')
                    ? 'bg-[#13223A] border-[#00d2ff]/50 text-[#f4f6fb] hover:border-[#00d2ff]'
                    : 'bg-[#13223A] border-[#1E3252] text-[#93a0ba] hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Posts</span>
                <span className="font-mono-tabular opacity-80">{filteredPosts.length}</span>
              </button>

              <button
                type="button"
                aria-pressed={activeFilters.has('pages')}
                onClick={() => handleToggleCategory('pages')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeFilters.has('pages') && !allCategoriesSelected
                    ? 'bg-[#00d2ff] border-[#00d2ff] text-[#050811]'
                    : activeFilters.has('pages')
                    ? 'bg-[#13223A] border-[#00d2ff]/50 text-[#f4f6fb] hover:border-[#00d2ff]'
                    : 'bg-[#13223A] border-[#1E3252] text-[#93a0ba] hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Pages</span>
                <span className="font-mono-tabular opacity-80">{filteredPages.length}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#93a0ba]">
              <span>
                Showing:{' '}
                {allCategoriesSelected
                  ? 'People, Posts & Pages'
                  : ALL_CATEGORY_FILTERS.filter((f) => activeFilters.has(f))
                      .map((f) => f[0].toUpperCase() + f.slice(1))
                      .join(', ')}
                {' · '}
                {myFriendsList.length} friends · {peopleYouMayKnow.length} suggested
              </span>
              {pickedFriendProfile && activeFilters.has('people') && (
                <button
                  type="button"
                  onClick={() => setPickedFriendUid(null)}
                  className="text-[#00d2ff] font-semibold hover:underline cursor-pointer"
                >
                  Reset circle filter (show all friends-of-friends)
                </button>
              )}
            </div>

            {/* Editable Public Discovery Profile for Signed-In Members */}
            {user && isEditingMyCard && (
              <form
                onSubmit={handleSaveMyProfile}
                className="pt-3 border-t border-[#1E3252] grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <div>
                  <label className="block text-xs text-[#93a0ba] mb-1">Display Name</label>
                  <input
                    type="text"
                    value={myDisplayName}
                    onChange={(e) => setMyDisplayName(e.target.value)}
                    maxLength={VIBE_LIMITS.PUBLIC_DISPLAY_NAME_MAX}
                    required
                    className="w-full min-h-[40px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#93a0ba] mb-1">Public Handle</label>
                  <input
                    type="text"
                    value={myHandle}
                    onChange={(e) => setMyHandle(e.target.value)}
                    maxLength={VIBE_LIMITS.PUBLIC_HANDLE_MAX}
                    placeholder="yourhandle"
                    className="w-full min-h-[40px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#93a0ba] mb-1">City / Area</label>
                  <input
                    type="text"
                    value={myCity}
                    onChange={(e) => setMyCity(e.target.value)}
                    maxLength={VIBE_LIMITS.PUBLIC_CITY_MAX}
                    placeholder="e.g. Richards Bay, KZN"
                    className="w-full min-h-[40px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#93a0ba] mb-1">Interests / Bio</label>
                  <input
                    type="text"
                    value={myBio}
                    onChange={(e) => setMyBio(e.target.value)}
                    maxLength={VIBE_LIMITS.PUBLIC_BIO_MAX}
                    placeholder="e.g. Live host, community organizer, photographer..."
                    className="w-full min-h-[40px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl px-3 text-sm text-[#f4f6fb] outline-none"
                  />
                </div>
                <div className="sm:col-span-2 flex justify-end gap-2">
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="min-h-[40px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  >
                    {isSavingProfile ? 'Saving...' : 'Save Public Card'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Incoming Firestore Friend Requests */}
          {activeFilters.has('people') && incomingRequests.length > 0 && (
            <div className="bg-[#0D1829] border border-[#00d2ff]/40 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-sm text-[#f4f6fb]">
                  Friend Requests Waiting ({incomingRequests.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {incomingRequests.map((req) => {
                  const sender = profileById.get(req.requestedBy);
                  if (!sender) return null;
                  return (
                    <div
                      key={req.id}
                      className="p-3 rounded-xl bg-[#13223A] border border-[#1E3252] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center font-display font-bold text-xs text-[#00d2ff] shrink-0">
                          {sender.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#f4f6fb] truncate">
                            {sender.displayName}
                          </div>
                          <div className="text-xs text-[#93a0ba] truncate">
                            @{sender.handle}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleAcceptFriendEdge(
                              req.id,
                              req.requestedBy,
                              `You and ${sender.displayName} are now friends.`
                            )
                          }
                          className="min-h-[36px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-semibold hover:opacity-90 cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveFriendEdge(req.id, 'Friend request declined.')
                          }
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1829] border border-[#1E3252] text-xs text-[#93a0ba] hover:text-white cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TWO-COLUMN FRIEND CIRCLE TRACE: Pick a Friend -> See Friends-of-Friends */}
          {activeFilters.has('people') && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT: Your Friend List (Pick any friend to trace their circle) */}
            <section className="lg:col-span-5 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-sm text-[#f4f6fb]">
                    1. Your Friends ({filteredFriends.length})
                  </h3>
                  <p className="text-xs text-[#93a0ba]">
                    Pick any friend to inspect who they know
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickedFriendUid(null)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    pickedFriendUid === null
                      ? 'bg-[#00d2ff] text-[#050811]'
                      : 'bg-[#13223A] border border-[#1E3252] text-[#93a0ba] hover:text-white'
                  }`}
                >
                  All Circles
                </button>
              </div>

              {filteredFriends.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs text-[#93a0ba]">
                  No connected friends match &ldquo;{peopleQuery}&rdquo;.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredFriends.map((friend) => {
                    const isPicked = pickedFriendUid === friend.uid;
                    const circleIds = adjacencyMap.get(friend.uid) || new Set<string>();
                    const newToYouCount = Array.from(circleIds).filter(
                      (uid) =>
                        uid !== selfUid &&
                        !myDirectFriendIds.has(uid) &&
                        profileById.has(uid)
                    ).length;

                    return (
                      <div
                        key={friend.uid}
                        className={`p-3 rounded-xl border transition-colors ${
                          isPicked
                            ? 'bg-[#131e33] border-[#00d2ff]'
                            : 'bg-[#13223A] border-[#1E3252] hover:border-[#344266]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPickedFriendUid((prev) =>
                                prev === friend.uid ? null : friend.uid
                              )
                            }
                            className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div
                              className={`w-10 h-10 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                                isPicked
                                  ? 'bg-[#00d2ff] text-[#050811]'
                                  : 'bg-[#0D1829] border border-[#1E3252] text-[#f5c542]'
                              }`}
                            >
                              {friend.initials}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-sm text-[#f4f6fb] truncate">
                                  {friend.displayName}
                                </span>
                                {verifiedUserIds.includes(friend.uid) && (
                                  <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                                )}
                                {isPicked && (
                                  <ArrowRight className="w-3.5 h-3.5 text-[#00d2ff] shrink-0" />
                                )}
                              </div>
                              <div className="text-xs text-[#93a0ba] truncate">
                                @{friend.handle}
                                {friend.city ? ` · ${friend.city}` : ''}
                              </div>
                              <div className="text-xs text-[#00d2ff] mt-1 font-medium">
                                {newToYouCount > 0
                                  ? `${newToYouCount} friend(s) of theirs you may know`
                                  : 'All their connections are in your circle'}
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemoveFriend(friend)}
                            aria-label={`Remove ${friend.displayName}`}
                            title="Unfriend"
                            className="min-w-[34px] min-h-[34px] rounded-lg text-[#93a0ba] hover:text-red-300 hover:bg-[#0D1829] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <UserMinus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* RIGHT: People You May Know (Dynamic Friends-of-Friends) */}
            <section className="lg:col-span-7 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="space-y-1.5 pb-3 border-b border-[#1E3252]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#f5c542]" />
                    <h3 className="font-display font-bold text-base text-[#f4f6fb]">
                      2. People You May Know
                    </h3>
                  </div>
                  <span className="text-xs font-mono-tabular text-[#93a0ba]">
                    {displayedPymk.length} suggested
                  </span>
                </div>

                {/* Connection Trail Explanation */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#c7d0e2]">
                  <span className="font-semibold text-[#f4f6fb]">You</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#93a0ba]" />
                  <span className="font-semibold text-[#00d2ff]">
                    {pickedFriendProfile
                      ? pickedFriendProfile.displayName
                      : 'Your Friends'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#93a0ba]" />
                  <span>
                    {pickedFriendProfile
                      ? `${pickedFriendProfile.displayName}'s Friends`
                      : 'Friends of Friends'}
                  </span>
                </div>
              </div>

              {displayedPymk.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#13223A] border border-[#1E3252] text-center space-y-2">
                  <p className="text-sm text-[#c7d0e2]">
                    {pickedFriendProfile
                      ? `You are already connected with everyone in ${pickedFriendProfile.displayName}'s list shown here.`
                      : 'No new friends-of-friends match right now.'}
                  </p>
                  {pickedFriendProfile && (
                    <button
                      type="button"
                      onClick={() => setPickedFriendUid(null)}
                      className="text-xs font-semibold text-[#00d2ff] hover:underline cursor-pointer"
                    >
                      View all friends-of-friends instead
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {displayedPymk.map(({ profile, mutualFriends }) => {
                    const outgoing = outgoingRequestsMap.get(profile.uid);
                    const incoming = incomingRequestsMap.get(profile.uid);

                    return (
                      <div
                        key={profile.uid}
                        className="p-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff]/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div className="w-11 h-11 rounded-full bg-[#0D1829] border border-[#1E3252] flex items-center justify-center font-display font-bold text-sm text-[#00d2ff] shrink-0">
                            {profile.initials}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-semibold text-sm text-[#f4f6fb]">
                                {profile.displayName}
                              </span>
                              {verifiedUserIds.includes(profile.uid) && (
                                <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                              )}
                              <span className="text-xs text-[#93a0ba]">
                                @{profile.handle}
                              </span>
                            </div>

                            {/* Clean Unboxed Mutual Provenance */}
                            <div className="text-xs font-medium text-[#f5c542]">
                              {mutualFriends.length === 1
                                ? `Friend of ${mutualFriends[0].displayName}`
                                : `${mutualFriends.length} mutual friends · via ${mutualFriends
                                    .slice(0, 2)
                                    .map((m) => m.displayName)
                                    .join(', ')}${mutualFriends.length > 2 ? ` +${mutualFriends.length - 2}` : ''}`}
                            </div>

                            {profile.bio && (
                              <p className="text-xs text-[#c7d0e2] line-clamp-2 leading-relaxed">
                                {profile.bio}
                              </p>
                            )}

                            {profile.city && (
                              <div className="inline-flex items-center gap-1 text-xs text-[#93a0ba]">
                                <MapPin className="w-3 h-3" />
                                <span>{profile.city}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 sm:self-center">
                          {incoming ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleAcceptFriendEdge(
                                  incoming.id,
                                  incoming.requestedBy,
                                  `Connected with ${profile.displayName}.`
                                )
                              }
                              className="min-h-[38px] px-3.5 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Accept Request</span>
                            </button>
                          ) : outgoing ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveFriendEdge(
                                  outgoing.id,
                                  'Cancelled friend request.'
                                )
                              }
                              className="min-h-[38px] px-3.5 rounded-lg bg-[#0D1829] border border-[#1E3252] text-xs font-semibold text-[#93a0ba] hover:text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <UserCheck className="w-3.5 h-3.5 text-[#00d2ff]" />
                              <span>Requested</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleAddFriend(profile)}
                              className="min-h-[38px] px-3.5 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-semibold hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Add Friend</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Shared Connections when a Friend Circle is Picked */}
              {pickedFriendProfile && sharedThroughPickedFriend.length > 0 && (
                <div className="pt-3 border-t border-[#1E3252] space-y-2">
                  <div className="text-xs font-medium text-[#93a0ba]">
                    Friends you and {pickedFriendProfile.displayName} already share:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sharedThroughPickedFriend.map((shared) => (
                      <button
                        key={shared.uid}
                        type="button"
                        onClick={() => setPickedFriendUid(shared.uid)}
                        className="px-3 py-1.5 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs text-[#c7d0e2] cursor-pointer"
                      >
                        {shared.displayName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
          )}

          {/* 3. WIDER VIBELIFE COMMUNITY DIRECTORY (Direct Search Matches / 3rd Degree) */}
          {activeFilters.has('people') && filteredWider.length > 0 && (
            <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-sm text-[#f4f6fb]">
                    More People on Vibelife ({filteredWider.length})
                  </h3>
                  <p className="text-xs text-[#93a0ba]">
                    Connect directly to unlock their friend circle in People You May Know
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredWider.map(({ profile }) => {
                  const outgoing = outgoingRequestsMap.get(profile.uid);
                  const theirCount = adjacencyMap.get(profile.uid)?.size || 0;

                  return (
                    <div
                      key={profile.uid}
                      className="p-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-full bg-[#0D1829] border border-[#1E3252] flex items-center justify-center font-display font-bold text-xs text-[#f5c542] shrink-0">
                          {profile.initials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-sm text-[#f4f6fb] truncate">
                              {profile.displayName}
                            </span>
                            {verifiedUserIds.includes(profile.uid) && (
                              <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="text-xs text-[#93a0ba] truncate">
                            @{profile.handle}
                            {profile.city ? ` · ${profile.city}` : ''}
                            {theirCount > 0 ? ` · ${theirCount} connections` : ''}
                          </div>
                          {profile.bio && (
                            <p className="text-xs text-[#c7d0e2] mt-1 line-clamp-1">
                              {profile.bio}
                            </p>
                          )}
                        </div>
                      </div>

                      {outgoing ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveFriendEdge(outgoing.id, 'Cancelled friend request.')
                          }
                          className="min-h-[36px] px-3 rounded-lg bg-[#0D1829] border border-[#1E3252] text-xs font-semibold text-[#93a0ba] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Requested
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddFriend(profile)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#0D1829] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Add Friend</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. MATCHING POSTS */}
          {activeFilters.has('posts') && (
            <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-sm text-[#f4f6fb] flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#00d2ff]" />
                    <span>Posts ({filteredPosts.length})</span>
                  </h3>
                  <p className="text-xs text-[#93a0ba]">
                    Community posts matching {peopleQuery.trim() ? `"${peopleQuery.trim()}"` : 'your feed'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('home')}
                  className="min-h-[34px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Open Feed</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {filteredPosts.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs text-[#93a0ba]">
                  No posts match &ldquo;{peopleQuery.trim()}&rdquo;.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPosts.map((post) => {
                    const isLiked = Boolean(likedMap[post.id]);
                    return (
                      <article
                        key={post.id}
                        className="p-4 rounded-xl bg-[#13223A] border border-[#1E3252] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-[#0D1829] border border-[#1E3252] flex items-center justify-center font-display font-bold text-xs text-[#00d2ff] shrink-0">
                              {post.authorInitials}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-sm text-[#f4f6fb] truncate">
                                  {post.authorName}
                                </span>
                                {(post.verified || verifiedUserIds.includes(post.authorId)) && (
                                  <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                                )}
                              </div>
                              <div className="text-xs text-[#93a0ba]">
                                {formatRelativeTime(post.createdAtMs)}
                              </div>
                            </div>
                          </div>
                        </div>

                        {post.text && (
                          <p className="text-sm text-[#e6ebf5] leading-relaxed whitespace-pre-wrap break-words">
                            {post.text}
                          </p>
                        )}

                        {post.imageData && (
                          <div className="rounded-xl overflow-hidden border border-[#1E3252] bg-[#07090f] max-h-72">
                            <img
                              src={post.imageData}
                              alt={`Post by ${post.authorName}`}
                              className="w-full h-full max-h-72 object-cover"
                            />
                          </div>
                        )}

                        <div className="pt-2 border-t border-[#1E3252] flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onToggleLike(post)}
                              className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                isLiked
                                  ? 'bg-[#00d2ff]/15 border-[#00d2ff]/50 text-[#00d2ff]'
                                  : 'bg-[#0D1829] border-[#1E3252] text-[#c7d0e2] hover:border-[#00d2ff]'
                              }`}
                            >
                              <Heart
                                className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`}
                              />
                              <span className="font-mono-tabular">{post.likesCount}</span>
                            </button>

                            <ReactionBar
                              user={user}
                              targetCollection="posts"
                              targetId={post.id}
                              recipientId={post.authorId}
                              targetLabel={post.text.slice(0, 60)}
                              compact
                              showTotalSummary
                              onRequireAuth={onRequireAuth}
                              onLocalReaction={(emoji) =>
                                onNotify(`Reacted ${emoji} to ${post.authorName}'s post`)
                              }
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => onNavigateTab('home')}
                            className="min-h-[34px] px-3 rounded-lg text-xs text-[#93a0ba] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span className="font-mono-tabular">{post.commentsCount}</span>
                            <span>comments</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* 5. MATCHING CREATOR & COMMUNITY PAGES */}
          {activeFilters.has('pages') && (
            <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-sm text-[#f4f6fb] flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#f5c542]" />
                    <span>Pages ({filteredPages.length})</span>
                  </h3>
                  <p className="text-xs text-[#93a0ba]">
                    Creator channels and community pages matching {peopleQuery.trim() ? `"${peopleQuery.trim()}"` : 'your network'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('friends')}
                  className="min-h-[34px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Open Pages</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {filteredPages.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs text-[#93a0ba]">
                  No pages match &ldquo;{peopleQuery.trim()}&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredPages.map((page) => {
                    const isFollowing = Boolean(followedMap[page.id]);
                    return (
                      <div
                        key={page.id}
                        className="p-4 rounded-xl bg-[#13223A] border border-[#1E3252] flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <h4 className="font-display font-bold text-sm text-[#f4f6fb] truncate">
                                  {page.name}
                                </h4>
                                {verifiedPageIds.includes(page.id) && (
                                  <VerifiedBadgeIcon kind="page" sizeClass="w-3.5 h-3.5" />
                                )}
                              </div>
                              <div className="text-xs text-[#00d2ff] truncate">
                                {page.category}
                              </div>
                            </div>
                            <span className="text-xs font-mono-tabular text-[#93a0ba] shrink-0">
                              {page.followersCount.toLocaleString()} followers
                            </span>
                          </div>
                          {page.description && (
                            <p className="text-xs text-[#c7d0e2] line-clamp-2 leading-relaxed">
                              {page.description}
                            </p>
                          )}
                          <div className="text-[11px] text-[#93a0ba]">
                            Host: {page.ownerName}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E3252]">
                          <button
                            type="button"
                            onClick={() => onToggleFollow(page)}
                            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                              isFollowing
                                ? 'bg-[#0D1829] border border-[#00d2ff]/50 text-[#00d2ff]'
                                : 'bg-[#00d2ff] text-[#050811] hover:opacity-90'
                            }`}
                          >
                            {isFollowing ? 'Following' : 'Follow Page'}
                          </button>

                          <button
                            type="button"
                            onClick={() => onNavigateTab('friends')}
                            className="text-xs font-semibold text-[#93a0ba] hover:text-white cursor-pointer"
                          >
                            View in Pages
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      ) : section === 'facebook' ? (
        <FacebookFriendsAdsPanel videoRooms={videoRooms} onNotify={onNotify} />
      ) : (
        /* ================= WEB SEARCH ================= */
        <div className="space-y-5">
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch();
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#93a0ba] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Wikipedia, places, events, and web topics..."
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl pl-10 pr-4 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isLoading || !query.trim()}
                className="min-h-[44px] px-5 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-sm hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                {isLoading ? 'Searching...' : 'Search'}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#93a0ba]">Try:</span>
              {quickTopics.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => {
                    setQuery(topic);
                    runSearch(topic);
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] text-xs font-medium text-[#c7d0e2] hover:border-[#00d2ff] hover:text-white transition-colors cursor-pointer"
                >
                  {topic}
                </button>
              ))}
            </div>

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
                {error}
              </div>
            )}

            {activeQuery && googleUrl && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1E3252]">
                <span className="text-xs font-medium text-[#93a0ba]">
                  {results.length} result(s) for &ldquo;{activeQuery}&rdquo;
                </span>

                <a
                  href={googleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00d2ff] hover:underline whitespace-nowrap shrink-0"
                >
                  <span>Open in Google</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {results.length > 0 && (
              <div className="space-y-2.5 pt-1">
                {results.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff]/70 transition-colors"
                  >
                    <a
                      href={isSafeHttpUrl(item.url) ? item.url : googleUrl || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-3.5 min-w-0 flex-1 group"
                    >
                      <div className="w-12 h-12 rounded-lg bg-[#0D1829] border border-[#1E3252] flex items-center justify-center shrink-0 overflow-hidden">
                        {item.imageUrl && !brokenThumbs[item.id] ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenThumbs((prev) => ({ ...prev, [item.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Globe className="w-5 h-5 text-[#00d2ff]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold text-sm text-[#00d2ff] group-hover:underline truncate">
                            {item.title}
                          </h3>
                        </div>
                        <div className="text-xs text-[#93a0ba] mt-0.5 truncate">
                          {item.subtitle}
                        </div>
                        <p className="text-xs text-[#c7d0e2] mt-1 line-clamp-2 leading-relaxed">
                          {item.snippet}
                        </p>
                      </div>
                    </a>

                    <div className="flex items-center gap-2 shrink-0 sm:self-center">
                      <a
                        href={isSafeHttpUrl(item.url) ? item.url : googleUrl || undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 rounded-lg bg-[#0D1829] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeQuery && !isLoading && results.length === 0 && !error && (
              <div className="text-sm text-[#93a0ba] py-4 text-center space-y-2">
                <p>No instant web summaries found for &ldquo;{activeQuery}&rdquo;.</p>
                {googleUrl && (
                  <a
                    href={googleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00d2ff] hover:underline"
                  >
                    <span>Click Open in Google to view full search results</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
