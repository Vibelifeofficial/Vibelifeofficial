import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BadgeCheck,
  Building2,
  Check,
  MessageCircle,
  Plus,
  Search,
  Send,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { PagesView } from './PagesView';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import { apiUrl } from '../lib/apiBase';
import { STARTER_GROUP_POSTS, STARTER_GROUPS } from '../data/starterData';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import {
  acceptFriendRequest,
  removeFriendship,
  sendFriendRequest,
  type PrivacyAlertRecord,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeFriendship,
  type VibeGroup,
  type VibeGroupPost,
  type VibePage,
  type VibePublicProfile,
} from '../types/vibe';

interface FriendsHubViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin?: boolean;
  getAuthToken: () => Promise<string | null>;
  allPeople: VibePublicProfile[];
  myFriendships: VibeFriendship[];
  myFriendIds: string[];
  followingIds: string[];
  followerCounts: Record<string, number>;
  pages: VibePage[];
  followedPagesMap: Record<string, boolean>;
  verifiedUserIds?: string[];
  verifiedPageIds?: string[];
  leakProtectionEnabled: boolean;
  onToggleFollowCreator: (targetId: string, targetName?: string) => Promise<void>;
  onToggleFollowPage: (page: VibePage) => Promise<void>;
  onOpenVerification?: (targetType?: 'user' | 'page', pageId?: string) => void;
  onReportLeak: (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => Promise<void>;
  onStartDirectMessage: (person: VibePublicProfile) => void;
  onStartDirectVideoCall: (person: VibePublicProfile) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

type FriendsSubTab = 'friends' | 'following' | 'groups' | 'pages';

export function FriendsHubView({
  user,
  authMember,
  isAdmin = false,
  getAuthToken,
  allPeople,
  myFriendships,
  myFriendIds,
  followingIds,
  followerCounts,
  pages,
  followedPagesMap,
  verifiedUserIds = [],
  verifiedPageIds = [],
  leakProtectionEnabled,
  onToggleFollowCreator,
  onToggleFollowPage,
  onOpenVerification,
  onReportLeak,
  onStartDirectMessage,
  onStartDirectVideoCall,
  onRequireAuth,
  onNotify,
}: FriendsHubViewProps) {
  const actorUid = user?.uid || authMember?.uid || null;
  const [subTab, setSubTab] = useState<FriendsSubTab>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Groups state
  const [serverGroups, setServerGroups] = useState<VibeGroup[]>([]);
  const [starterJoinedGroupIds, setStarterJoinedGroupIds] = useState<string[]>(['starter_group_kzn']);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groupPosts, setGroupPosts] = useState<VibeGroupPost[]>([]);
  const [starterPostsMap, setStarterPostsMap] =
    useState<Record<string, VibeGroupPost[]>>(STARTER_GROUP_POSTS);
  const [newGroupPostText, setNewGroupPostText] = useState('');
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupCategory, setGroupCategory] = useState('Community & Creators');
  const [groupCity, setGroupCity] = useState('');
  const [groupDesc, setGroupDesc] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(apiUrl('/api/groups'));
        if (!active || !res.ok) return;
        const data = (await res.json().catch(() => null)) as { groups?: VibeGroup[] } | null;
        if (Array.isArray(data?.groups)) setServerGroups(data.groups);
      } catch {
        // Fallback to starter groups
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const allGroups = useMemo(() => {
    const merged = [...serverGroups];
    const seen = new Set(merged.map((g) => g.id));
    for (const sg of STARTER_GROUPS) {
      if (!seen.has(sg.id)) merged.push(sg);
    }
    return merged;
  }, [serverGroups]);

  const activeGroup = useMemo(
    () => allGroups.find((g) => g.id === selectedGroupId) || null,
    [allGroups, selectedGroupId]
  );

  useEffect(() => {
    if (!activeGroup) return;
    if (activeGroup.isStarter) {
      setGroupPosts(starterPostsMap[activeGroup.id] || []);
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await fetch(apiUrl(`/api/groups/${encodeURIComponent(activeGroup.id)}/posts`));
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as { posts?: VibeGroupPost[] };
          if (!active) return;
          setGroupPosts(Array.isArray(data.posts) ? data.posts : []);
        }
      } catch {
        if (active) setGroupPosts([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeGroup?.id, activeGroup?.isStarter, starterPostsMap]);

  const myFriendshipByOtherUid = useMemo(() => {
    const map = new Map<string, VibeFriendship>();
    if (!actorUid) return map;
    for (const edge of myFriendships) {
      const otherUid = edge.userA === actorUid ? edge.userB : edge.userA;
      map.set(otherUid, edge);
    }
    return map;
  }, [myFriendships, actorUid]);

  const incomingRequests = useMemo(() => {
    if (!actorUid) return [];
    return myFriendships
      .filter((f) => f.status === 'pending' && f.requestedBy !== actorUid)
      .map((f) => ({
        edge: f,
        person: allPeople.find((p) => p.uid === f.requestedBy) || null,
      }))
      .filter((item): item is { edge: VibeFriendship; person: VibePublicProfile } =>
        Boolean(item.person)
      );
  }, [myFriendships, actorUid, allPeople]);

  const filteredPeople = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPeople.filter((p) => {
      if (p.uid === actorUid) return false;
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.handle.toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q)
      );
    });
  }, [allPeople, actorUid, searchQuery]);

  const handleSendFriendRequest = async (person: VibePublicProfile) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (person.isStarter) {
      onNotify(`Friend request sent to ${person.displayName}!`);
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before sending friend requests.');
      return;
    }
    setBusyUid(person.uid);
    try {
      await sendFriendRequest(user.uid, person.uid, user);
      onNotify(`Friend request sent to ${person.displayName}.`);
    } finally {
      setBusyUid(null);
    }
  };

  const handleAcceptRequest = async (edge: VibeFriendship, person: VibePublicProfile) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before accepting friend requests.');
      return;
    }
    setBusyUid(person.uid);
    try {
      await acceptFriendRequest(edge.id, {
        acceptorUser: user,
        requesterUid: person.uid,
      });
      onNotify(`You and ${person.displayName} are now friends!`);
    } finally {
      setBusyUid(null);
    }
  };

  const handleRemoveFriend = async (edge: VibeFriendship, name: string) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before updating friend connections.');
      return;
    }
    setBusyUid(edge.id);
    try {
      await removeFriendship(edge.id);
      onNotify(`Updated connection with ${name}.`);
    } finally {
      setBusyUid(null);
    }
  };

  const handleJoinGroup = async (group: VibeGroup) => {
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    if (group.isStarter) {
      setStarterJoinedGroupIds((prev) =>
        prev.includes(group.id) ? prev.filter((id) => id !== group.id) : [...prev, group.id]
      );
      return;
    }
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl(`/api/groups/${encodeURIComponent(group.id)}/join`), {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as { group: VibeGroup };
        setServerGroups((prev) => prev.map((g) => (g.id === data.group.id ? data.group : g)));
      }
    } catch {
      onNotify('Could not update group membership.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    if (!groupName.trim() || !groupDesc.trim()) return;
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/groups'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: groupName.trim(),
          category: groupCategory.trim(),
          city: groupCity.trim(),
          description: groupDesc.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as { group?: VibeGroup; error?: string } | null;
      if (!res.ok || !data?.group) {
        onNotify(data?.error || 'Could not create group.');
        return;
      }
      setServerGroups((prev) => [data.group!, ...prev]);
      setGroupName('');
      setGroupCity('');
      setGroupDesc('');
      setIsCreateGroupOpen(false);
      setSelectedGroupId(data.group.id);
      onNotify('Community group created!');
    } catch {
      onNotify('Network error creating group.');
    }
  };

  const handlePublishGroupPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    const text = newGroupPostText.trim().slice(0, 600);
    if (!text) return;

    if (activeGroup.isStarter) {
      const localPost: VibeGroupPost = {
        id: `local_gpost_${Date.now()}`,
        groupId: activeGroup.id,
        authorId: actorUid,
        authorName: user?.displayName || authMember?.displayName || 'Member',
        authorInitials: authMember?.initials || 'VB',
        text,
        createdAtMs: Date.now(),
      };
      setStarterPostsMap((prev) => ({
        ...prev,
        [activeGroup.id]: [localPost, ...(prev[activeGroup.id] || [])],
      }));
      setNewGroupPostText('');
      return;
    }

    try {
      const token = await getAuthToken();
      const res = await fetch(
        apiUrl(`/api/groups/${encodeURIComponent(activeGroup.id)}/posts`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ text }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { post: VibeGroupPost };
        setGroupPosts((prev) => [data.post, ...prev]);
        setNewGroupPostText('');
      }
    } catch {
      onNotify('Could not post to group.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Friends Hub Sub-navigation */}
      <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3 flex flex-wrap items-center gap-2">
        {(
          [
            {
              id: 'friends',
              label: `Friends & Requests${incomingRequests.length > 0 ? ` (${incomingRequests.length})` : ''}`,
            },
            { id: 'following', label: `Following (${followingIds.length})` },
            { id: 'groups', label: `Groups (${allGroups.length})` },
            { id: 'pages', label: `Pages (${pages.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === tab.id
                ? 'bg-[#F5C542] text-[#070E1A]'
                : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Sub-tab 1: Friends & Requests */}
      {subTab === 'friends' && (
        <div className="space-y-4">
          {incomingRequests.length > 0 && (
            <section className="bg-[#0D1829] border border-[#F5C542]/45 rounded-2xl p-4 space-y-3">
              <h3 className="font-display font-bold text-sm text-[#F5C542]">
                Pending Friend Requests ({incomingRequests.length})
              </h3>
              <div className="space-y-2.5">
                {incomingRequests.map(({ edge, person }) => (
                  <div
                    key={edge.id}
                    className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#070E1A] border border-[#F5C542]/60 text-[#F5C542] font-bold text-xs flex items-center justify-center">
                        {person.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#F4F6FB] truncate">
                          {person.displayName}
                        </div>
                        <div className="text-xs text-[#93A6C4] truncate">
                          @{person.handle} {person.city ? `· ${person.city}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyUid === person.uid}
                        onClick={() => handleAcceptRequest(edge, person)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#10B981] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveFriend(edge, person.displayName)}
                        className="min-h-[40px] px-3 rounded-xl border border-[#1E3252] text-xs font-semibold text-[#93A6C4] hover:text-white cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-[#93A6C4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people by name, handle, or city..."
              className="w-full min-h-[44px] bg-[#0D1829] border border-[#1E3252] focus:border-[#F5C542] rounded-xl pl-10 pr-4 text-sm text-[#F4F6FB] placeholder-[#93A6C4] outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredPeople.map((person) => {
              const edge = myFriendshipByOtherUid.get(person.uid);
              const isFriend = myFriendIds.includes(person.uid) || edge?.status === 'accepted';
              const isPending = edge?.status === 'pending';
              const isVerified = verifiedUserIds.includes(person.uid);

              return (
                <div
                  key={person.uid}
                  className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-full bg-[#13223A] border border-[#F5C542]/50 text-[#F5C542] font-display font-bold text-sm flex items-center justify-center shrink-0">
                      {person.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-semibold text-sm text-[#F4F6FB] truncate">
                          {person.displayName}
                        </h3>
                        {isVerified && <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />}
                      </div>
                      <div className="text-xs text-[#93A6C4] truncate">
                        @{person.handle} {person.city ? `· ${person.city}` : ''}
                      </div>
                      {person.bio && (
                        <p className="text-xs text-[#C7D4EA] mt-1 line-clamp-2">{person.bio}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {isFriend ? (
                      <span className="min-h-[38px] px-3 rounded-xl bg-[#10B981]/15 border border-[#10B981]/45 text-[#34D399] text-xs font-semibold inline-flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Friends</span>
                      </span>
                    ) : isPending && edge ? (
                      edge.requestedBy === actorUid ? (
                        <span className="min-h-[38px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] text-[#93A6C4] text-xs font-semibold inline-flex items-center">
                          Request Sent
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAcceptRequest(edge, person)}
                          className="min-h-[38px] px-3 rounded-xl bg-[#10B981] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Accept Request</span>
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={busyUid === person.uid}
                        onClick={() => handleSendFriendRequest(person)}
                        className="min-h-[38px] px-3 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add Friend</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onStartDirectMessage(person)}
                      className="min-h-[38px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#F5C542]" />
                      <span>Message</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartDirectVideoCall(person)}
                      aria-label={`Video call ${person.displayName}`}
                      className="min-h-[38px] px-2.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#10B981] text-xs font-semibold text-[#34D399] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-tab 2: Follow Creators (One-Way Follow Without Friending) */}
      {subTab === 'following' && (
        <div className="space-y-4">
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4">
            <h2 className="font-display font-bold text-lg text-[#F4F6FB]">
              Follow Creators &amp; Public Voices
            </h2>
            <p className="text-xs text-[#93A6C4] mt-0.5">
              Follow creators to see their Vibes and updates without needing a friend request.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {allPeople
              .filter((p) => p.uid !== actorUid)
              .map((person) => {
                const isFollowing = followingIds.includes(person.uid);
                const count = followerCounts[person.uid] || (person.isStarter ? 120 : 0);
                return (
                  <div
                    key={person.uid}
                    className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-[#13223A] border border-[#F5C542]/50 text-[#F5C542] font-bold text-sm flex items-center justify-center shrink-0">
                        {person.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-sm text-[#F4F6FB] truncate">
                            {person.displayName}
                          </span>
                          {verifiedUserIds.includes(person.uid) && (
                            <BadgeCheck className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />
                          )}
                        </div>
                        <div className="text-xs text-[#93A6C4] font-mono-tabular">
                          @{person.handle} · {count.toLocaleString()} followers
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFollowCreator(person.uid, person.displayName)}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                        isFollowing
                          ? 'bg-[#10B981] text-[#070E1A]'
                          : 'bg-[#13223A] border border-[#F5C542] text-[#F5C542]'
                      }`}
                    >
                      {isFollowing ? <Check className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isFollowing ? 'Following' : 'Follow'}</span>
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Community Groups */}
      {subTab === 'groups' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-xl text-[#F4F6FB]">
                Community Groups
              </h2>
              <p className="text-xs text-[#93A6C4]">
                Create and join interest communities, neighborhood hubs, and creator collectives.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!actorUid) {
                  onRequireAuth();
                  return;
                }
                setIsCreateGroupOpen(true);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Group</span>
            </button>
          </div>

          {activeGroup ? (
            <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#1E3252]">
                <div>
                  <button
                    type="button"
                    onClick={() => setSelectedGroupId(null)}
                    className="text-xs font-semibold text-[#F5C542] hover:underline mb-1 cursor-pointer"
                  >
                    ← Back to all groups
                  </button>
                  <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                    {activeGroup.name}
                  </h3>
                  <p className="text-xs text-[#93A6C4]">
                    {activeGroup.category} · {activeGroup.membersCount.toLocaleString()} members
                    {activeGroup.city ? ` · ${activeGroup.city}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleJoinGroup(activeGroup)}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-bold cursor-pointer ${
                    (activeGroup.isStarter
                      ? starterJoinedGroupIds.includes(activeGroup.id)
                      : Boolean(actorUid && activeGroup.memberIds.includes(actorUid)))
                      ? 'bg-[#10B981] text-[#070E1A]'
                      : 'bg-[#F5C542] text-[#070E1A]'
                  }`}
                >
                  {(activeGroup.isStarter
                    ? starterJoinedGroupIds.includes(activeGroup.id)
                    : Boolean(actorUid && activeGroup.memberIds.includes(actorUid)))
                    ? 'Joined ✓'
                    : 'Join Group'}
                </button>
              </div>

              <form onSubmit={handlePublishGroupPost} className="flex gap-2">
                <input
                  type="text"
                  value={newGroupPostText}
                  onChange={(e) => setNewGroupPostText(e.target.value)}
                  maxLength={500}
                  placeholder={`Post an update in ${activeGroup.name}...`}
                  className="flex-1 min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] placeholder-[#93A6C4] outline-none"
                />
                <button
                  type="submit"
                  disabled={!newGroupPostText.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Post</span>
                </button>
              </form>

              <div className="space-y-3">
                {groupPosts.length === 0 ? (
                  <p className="text-xs text-[#93A6C4] py-4 text-center">
                    No group discussions yet — start the conversation above.
                  </p>
                ) : (
                  groupPosts.map((gp) => (
                    <div
                      key={gp.id}
                      className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[#F5C542]">{gp.authorName}</span>
                        <span className="text-[#93A6C4]">{formatRelativeTime(gp.createdAtMs)}</span>
                      </div>
                      <p className="text-sm text-[#E6EBF5] break-words">{gp.text}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {allGroups.map((group) => {
                const isMember = group.isStarter
                  ? starterJoinedGroupIds.includes(group.id)
                  : Boolean(actorUid && group.memberIds.includes(actorUid));
                return (
                  <div
                    key={group.id}
                    className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <div className="w-9 h-9 rounded-xl bg-[#13223A] border border-[#1E3252] text-[#F5C542] flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm text-[#F4F6FB] truncate">
                            {group.name}
                          </h3>
                          <div className="text-xs text-[#93A6C4] font-mono-tabular">
                            {group.category} · {group.membersCount.toLocaleString()} members
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-[#C7D4EA] leading-relaxed">
                        {group.description}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedGroupId(group.id)}
                        className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] cursor-pointer"
                      >
                        Open Group
                      </button>
                      <button
                        type="button"
                        onClick={() => handleJoinGroup(group)}
                        className={`min-h-[40px] px-4 rounded-xl text-xs font-bold cursor-pointer ${
                          isMember
                            ? 'bg-[#10B981] text-[#070E1A]'
                            : 'bg-[#F5C542] text-[#070E1A]'
                        }`}
                      >
                        {isMember ? 'Joined' : 'Join'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Create Group Modal */}
          {isCreateGroupOpen && (
            <div
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => setIsCreateGroupOpen(false)}
            >
              <form
                onSubmit={handleCreateGroup}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-[#F5C542]" />
                    <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                      Create Community Group
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCreateGroupOpen(false)}
                    aria-label="Close modal"
                    className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-3">
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    maxLength={VIBE_LIMITS.GROUP_NAME_MAX}
                    placeholder="Group name"
                    required
                    className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
                  />
                  <input
                    type="text"
                    value={groupCategory}
                    onChange={(e) => setGroupCategory(e.target.value)}
                    placeholder="Category (e.g. Music, Local Business, Tech)"
                    className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
                  />
                  <input
                    type="text"
                    value={groupCity}
                    onChange={(e) => setGroupCity(e.target.value)}
                    placeholder="City / Region (optional)"
                    className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
                  />
                  <textarea
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    maxLength={VIBE_LIMITS.GROUP_DESC_MAX}
                    rows={3}
                    required
                    placeholder="What is this community about?"
                    className="w-full bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl p-3 text-sm text-[#F4F6FB] resize-none outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateGroupOpen(false)}
                    className="min-h-[44px] px-4 rounded-xl border border-[#1E3252] text-sm font-semibold text-[#93A6C4] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold cursor-pointer"
                  >
                    Create Group
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 4: Creator & Business Pages (existing PagesView preserved!) */}
      {subTab === 'pages' && (
        <PagesView
          user={user}
          authMember={authMember}
          isAdmin={isAdmin}
          pages={pages}
          followedMap={followedPagesMap}
          verifiedPageIds={verifiedPageIds}
          leakProtectionEnabled={leakProtectionEnabled}
          onReportLeak={onReportLeak}
          onToggleFollow={onToggleFollowPage}
          onOpenVerification={onOpenVerification}
          onRequireAuth={onRequireAuth}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
