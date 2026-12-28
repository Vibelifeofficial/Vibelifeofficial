import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Crown,
  Globe,
  HandHeart,
  Headphones,
  HeartHandshake,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Radio,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import { scanForPersonalInfoLeaks } from '../lib/privacyGuard';
import {
  addHomecellPrayerComment,
  approveHomecellJoinRequest,
  createHomecellDiscussionPost,
  createHomecellMeeting,
  createHomecellPrayer,
  createHomecellRoom,
  deleteHomecellDiscussionPost,
  deleteHomecellMeeting,
  deleteHomecellPrayer,
  deleteHomecellPrayerComment,
  deleteHomecellRoom,
  fetchHomecellById,
  fetchMyPrayerSupports,
  inviteUserToHomecell,
  joinPublicHomecell,
  leaveHomecell,
  rejectHomecellJoinRequest,
  removeHomecellMember,
  requestJoinHomecell,
  respondToHomecellInvite,
  subscribeHomecellById,
  subscribeHomecellDiscussions,
  subscribeHomecellMeetings,
  subscribeHomecellMembers,
  subscribeHomecellPrayerComments,
  subscribeHomecellPrayers,
  subscribeHomecellRequests,
  subscribeMyHomecellInvites,
  subscribeMyHomecellMemberships,
  subscribeMyHomecellRequestStatus,
  subscribePublicHomecells,
  toggleHomecellPrayerAnswered,
  toggleHomecellPrayerSupport,
  updateHomecellMemberRole,
  updateHomecellMeetingStatus,
  updateHomecellRoom,
  uploadHomecellCoverImage,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  getInitials,
  VIBE_LIMITS,
  type HomecellDiscussionCategory,
  type HomecellDiscussionPost,
  type HomecellJoinRequest,
  type HomecellMeeting,
  type HomecellMeetingMode,
  type HomecellMember,
  type HomecellPrayerCategory,
  type HomecellPrayerComment,
  type HomecellPrayerRequest,
  type HomecellRole,
  type HomecellRoom,
  type HomecellVisibility,
  type RegisteredMember,
  type VibePublicProfile,
} from '../types/vibe';
import { HomecellMediaPanel } from './HomecellMediaPanel';
import { ReactionBar } from './ReactionBar';

type HomecellRoomTab = 'live' | 'call' | 'discussion' | 'prayer' | 'admin';

interface HomecellHubViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin: boolean;
  allProfiles: VibePublicProfile[];
  leakProtectionEnabled: boolean;
  isDataSaverActive: boolean;
  getAuthToken?: () => Promise<string | null>;
  focusHomecell?: { id: string; key: number } | null;
  onShareVerseToFeed: (text: string) => Promise<boolean>;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
  onReportLeak?: (
    surface: 'post' | 'status' | 'comment' | 'chat' | 'page' | 'live' | 'audit',
    categories: string,
    actionTaken: 'blocked' | 'redacted' | 'flagged',
    summary: string
  ) => void;
}

const DISCUSSION_CATEGORY_META: Record<
  HomecellDiscussionCategory,
  { label: string; badgeClass: string }
> = {
  verse: { label: 'Bible Verse', badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-400/35' },
  question: { label: 'Scripture Q&A', badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35' },
  testimony: { label: 'Testimony', badgeClass: 'bg-amber-500/15 text-[#F5C542] border-amber-400/35' },
  study_note: { label: 'Study Note', badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/35' },
  encouragement: { label: 'Encouragement', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' },
  prayer_note: { label: 'Prayer Note', badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-400/35' },
};

const PRAYER_CATEGORY_META: Record<
  HomecellPrayerCategory,
  { label: string; badgeClass: string }
> = {
  prayer_request: { label: 'Prayer Request', badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-400/35' },
  testimony: { label: 'Testimony', badgeClass: 'bg-amber-500/15 text-[#F5C542] border-amber-400/35' },
  praise_report: { label: 'Praise Report', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35' },
};

const ROLE_META: Record<HomecellRole, { label: string; badgeClass: string }> = {
  owner: { label: 'Owner', badgeClass: 'bg-[#F5C542]/20 text-[#F5C542] border-[#F5C542]/45' },
  leader: { label: 'Group Leader', badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-400/45' },
  moderator: { label: 'Moderator', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45' },
  member: { label: 'Member', badgeClass: 'bg-[#131C30] text-[#93A6C4] border-[#1E3252]' },
};

function formatDateTimeInputDefault(offsetHours = 24): string {
  const dt = new Date(Date.now() + offsetHours * 60 * 60 * 1000);
  dt.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function formatScheduledLabel(ms: number): string {
  if (!ms || ms <= 0) return 'Flexible schedule';
  return new Date(ms).toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Subcomponent for Prayer Comments Drawer so each card subscribes cleanly when opened
const PrayerCommentsDrawer: React.FC<{
  homecellId: string;
  prayer: HomecellPrayerRequest;
  user: User | null;
  isMember: boolean;
  isStaff: boolean;
  leakProtectionEnabled: boolean;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
  onReportLeak?: HomecellHubViewProps['onReportLeak'];
}> = ({
  homecellId,
  prayer,
  user,
  isMember,
  isStaff,
  leakProtectionEnabled,
  onRequireAuth,
  onNotify,
  onReportLeak,
}) => {
  const [comments, setComments] = useState<HomecellPrayerComment[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeHomecellPrayerComments(homecellId, prayer.id, setComments);
    return () => unsub();
  }, [homecellId, prayer.id, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    if (!isMember) {
      onNotify('Join this Homecell to share encouragement.');
      return;
    }
    const clean = draft.trim();
    if (!clean) return;
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        onReportLeak?.('comment', scan.categoriesLabel, 'blocked', 'Blocked personal info in prayer comment.');
        onNotify(`Privacy Shield blocked sensitive info (${scan.categoriesLabel}).`);
        return;
      }
    }
    setIsSending(true);
    try {
      await addHomecellPrayerComment(homecellId, prayer, user, clean);
      setDraft('');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-[#1C2942] space-y-2.5">
      <div className="space-y-2 max-h-56 overflow-y-auto">
        {comments.length === 0 ? (
          <div className="text-xs text-[#64789C]">
            Be the first to write a prayer or encouraging Scripture below.
          </div>
        ) : (
          comments.map((c) => {
            const canDelete = Boolean(user && (c.authorId === user.uid || isStaff));
            return (
              <div
                key={c.id}
                className="bg-[#0B1220] border border-[#1C2942] rounded-xl p-2.5 flex items-start justify-between gap-2"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-[#2563EB]/25 border border-[#3B82F6]/40 text-[10px] font-bold text-[#F4F6FB] flex items-center justify-center shrink-0">
                    {c.authorInitials}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-[#F4F6FB]">{c.authorName}</span>
                      <span className="text-[10px] text-[#64789C]">
                        {formatRelativeTime(c.createdAtMs)}
                      </span>
                    </div>
                    <p className="text-xs text-[#C7D4EA] mt-0.5 break-words">{c.text}</p>
                  </div>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void deleteHomecellPrayerComment(homecellId, prayer.id, c.id)}
                    aria-label="Delete comment"
                    className="min-w-[32px] min-h-[32px] rounded-lg text-[#64789C] hover:text-red-300 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {isMember && (
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={VIBE_LIMITS.COMMENT_TEXT_MAX}
            placeholder="Write a prayer or encouraging verse..."
            className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B1220] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
          />
          <button
            type="submit"
            disabled={isSending || !draft.trim()}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      )}
    </div>
  );
};

export const HomecellHubView: React.FC<HomecellHubViewProps> = ({
  user,
  authMember,
  isAdmin,
  allProfiles,
  leakProtectionEnabled,
  isDataSaverActive,
  getAuthToken,
  focusHomecell,
  onShareVerseToFeed,
  onRequireAuth,
  onNotify,
  onReportLeak,
}) => {
  // Directory & global subscriptions
  const [publicRooms, setPublicRooms] = useState<HomecellRoom[]>([]);
  const [myMemberships, setMyMemberships] = useState<HomecellMember[]>([]);
  const [joinedRoomsById, setJoinedRoomsById] = useState<Record<string, HomecellRoom>>({});
  const [myRequests, setMyRequests] = useState<HomecellJoinRequest[]>([]);

  const [activeHomecellId, setActiveHomecellId] = useState<string | null>(null);
  const [roomTab, setRoomTab] = useState<HomecellRoomTab>('discussion');
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryFilter, setDirectoryFilter] = useState<'all' | 'joined'>('all');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Create Homecell Form State
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createTopic, setCreateTopic] = useState('');
  const [createLeaderName, setCreateLeaderName] = useState('');
  const [createVisibility, setCreateVisibility] = useState<HomecellVisibility>('public');
  const [createMaxParticipants, setCreateMaxParticipants] = useState(50);
  const [createNextMeetingAt, setCreateNextMeetingAt] = useState(() =>
    formatDateTimeInputDefault(24)
  );
  const [createNextMeetingTitle, setCreateNextMeetingTitle] = useState('');
  const [createCoverFile, setCreateCoverFile] = useState<File | null>(null);
  const [createCoverPreview, setCreateCoverPreview] = useState<string | null>(null);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const createFileInputRef = useRef<HTMLInputElement | null>(null);
  const createCoverPreviewRef = useRef<string | null>(null);
  createCoverPreviewRef.current = createCoverPreview;

  useEffect(() => {
    return () => {
      if (createCoverPreviewRef.current) {
        URL.revokeObjectURL(createCoverPreviewRef.current);
      }
    };
  }, []);

  // Active Homecell detail subscriptions
  const [activeRoom, setActiveRoom] = useState<HomecellRoom | null>(null);
  const [members, setMembers] = useState<HomecellMember[]>([]);
  const [joinRequests, setJoinRequests] = useState<HomecellJoinRequest[]>([]);
  const [myRoomRequest, setMyRoomRequest] = useState<HomecellJoinRequest | null>(null);
  const [meetings, setMeetings] = useState<HomecellMeeting[]>([]);
  const [discussions, setDiscussions] = useState<HomecellDiscussionPost[]>([]);
  const [prayers, setPrayers] = useState<HomecellPrayerRequest[]>([]);
  const [prayerSupports, setPrayerSupports] = useState<Record<string, boolean>>({});
  const [expandedPrayerId, setExpandedPrayerId] = useState<string | null>(null);

  // Discussion composer state
  const [discFilter, setDiscFilter] = useState<HomecellDiscussionCategory | 'all'>('all');
  const [discCategory, setDiscCategory] = useState<HomecellDiscussionCategory>('verse');
  const [discVerseRef, setDiscVerseRef] = useState('');
  const [discText, setDiscText] = useState('');
  const [replyTarget, setReplyTarget] = useState<HomecellDiscussionPost | null>(null);
  const [isPostingDisc, setIsPostingDisc] = useState(false);

  // Prayer composer state
  const [prayerFilter, setPrayerFilter] = useState<'all' | HomecellPrayerCategory | 'answered'>('all');
  const [prayerCategory, setPrayerCategory] = useState<HomecellPrayerCategory>('prayer_request');
  const [prayerTitle, setPrayerTitle] = useState('');
  const [prayerText, setPrayerText] = useState('');
  const [prayerIsPrivate, setPrayerIsPrivate] = useState(false);
  const [isPostingPrayer, setIsPostingPrayer] = useState(false);
  const [answeringPrayerId, setAnsweringPrayerId] = useState<string | null>(null);
  const [answerNoteDraft, setAnswerNoteDraft] = useState('');

  // Join request note & Admin states
  const [joinNote, setJoinNote] = useState('');
  const [isSubmittingJoin, setIsSubmittingJoin] = useState(false);
  const [inviteSearch, setInviteSearch] = useState('');

  // Schedule Meeting Form
  const [meetTitle, setMeetTitle] = useState('');
  const [meetTopic, setMeetTopic] = useState('');
  const [meetDateTime, setMeetDateTime] = useState(() => formatDateTimeInputDefault(48));
  const [meetMode, setMeetMode] = useState<HomecellMeetingMode>('group_video');
  const [meetAnnouncement, setMeetAnnouncement] = useState('');
  const [isSchedulingMeet, setIsSchedulingMeet] = useState(false);

  // Edit Room Settings State
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editLeaderName, setEditLeaderName] = useState('');
  const [editVisibility, setEditVisibility] = useState<HomecellVisibility>('public');
  const [editMaxParticipants, setEditMaxParticipants] = useState(50);
  const [isSavingRoomSettings, setIsSavingRoomSettings] = useState(false);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);

  // Focus Homecell deep-link (e.g. from Notification click)
  useEffect(() => {
    if (focusHomecell?.id) {
      setActiveHomecellId(focusHomecell.id);
    }
  }, [focusHomecell]);

  // Directory subscriptions when signed in
  useEffect(() => {
    if (!user) {
      setPublicRooms([]);
      setMyMemberships([]);
      setMyRequests([]);
      setJoinedRoomsById({});
      return;
    }
    const unsubPub = subscribePublicHomecells(setPublicRooms);
    const unsubMem = subscribeMyHomecellMemberships(user.uid, setMyMemberships);
    const unsubReq = subscribeMyHomecellInvites(user.uid, setMyRequests);
    return () => {
      unsubPub();
      unsubMem();
      unsubReq();
    };
  }, [user]);

  // Fetch metadata for any private joined Homecells not returned by subscribePublicHomecells
  useEffect(() => {
    if (!user || myMemberships.length === 0) return;
    const publicIds = new Set(publicRooms.map((r) => r.id));
    const missingIds = myMemberships
      .map((m) => m.homecellId)
      .filter((id) => id && !publicIds.has(id) && !joinedRoomsById[id]);
    if (missingIds.length === 0) return;

    let cancelled = false;
    void Promise.all(
      missingIds.slice(0, 20).map(async (id) => {
        const room = await fetchHomecellById(id);
        return { id, room };
      })
    ).then((results) => {
      if (cancelled) return;
      setJoinedRoomsById((prev) => {
        const next = { ...prev };
        for (const item of results) {
          if (item.room) next[item.id] = item.room;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [user, myMemberships, publicRooms, joinedRoomsById]);

  const myMembershipMap = useMemo(() => {
    const map = new Map<string, HomecellMember>();
    for (const m of myMemberships) {
      map.set(m.homecellId, m);
    }
    return map;
  }, [myMemberships]);

  const pendingInvites = useMemo(
    () => myRequests.filter((r) => r.kind === 'invite' && r.status === 'pending'),
    [myRequests]
  );

  // Merge public + joined private Homecells into clean catalog
  const allVisibleRooms = useMemo(() => {
    const merged = new Map<string, HomecellRoom>();
    for (const r of publicRooms) merged.set(r.id, r);
    for (const r of Object.values(joinedRoomsById)) merged.set(r.id, r);
    return Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [publicRooms, joinedRoomsById]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allVisibleRooms.filter((room) => {
      if (directoryFilter === 'joined' && !myMembershipMap.has(room.id)) return false;
      if (!q) return true;
      return (
        room.name.toLowerCase().includes(q) ||
        room.studyTopic.toLowerCase().includes(q) ||
        room.leaderName.toLowerCase().includes(q) ||
        room.description.toLowerCase().includes(q)
      );
    });
  }, [allVisibleRooms, directoryFilter, myMembershipMap, searchQuery]);

  // Active Homecell detail subscriptions
  useEffect(() => {
    if (!activeHomecellId || !user) {
      setActiveRoom(null);
      setMembers([]);
      setMyRoomRequest(null);
      return;
    }
    const unsubRoom = subscribeHomecellById(activeHomecellId, setActiveRoom);
    const unsubMyReq = subscribeMyHomecellRequestStatus(
      activeHomecellId,
      user.uid,
      setMyRoomRequest
    );
    return () => {
      unsubRoom();
      unsubMyReq();
    };
  }, [activeHomecellId, user]);

  const myRole: HomecellRole | null = useMemo(() => {
    if (!user || !activeHomecellId) return null;
    const fromActiveMembers = members.find((m) => m.userId === user.uid)?.role;
    if (fromActiveMembers) return fromActiveMembers;
    const fromMyMemberships = myMembershipMap.get(activeHomecellId)?.role;
    if (fromMyMemberships) return fromMyMemberships;
    if (activeRoom?.ownerId === user.uid) return 'owner';
    return null;
  }, [activeHomecellId, activeRoom?.ownerId, members, myMembershipMap, user]);

  const isMember = Boolean(myRole) || isAdmin;
  const isStaff =
    isAdmin || myRole === 'owner' || myRole === 'leader' || myRole === 'moderator';
  const isOwnerOrLeader = isAdmin || myRole === 'owner' || myRole === 'leader';
  const canReadRoomContent = Boolean(
    user && activeRoom && (activeRoom.visibility === 'public' || isMember)
  );

  // Sync edit room inputs when switching rooms
  useEffect(() => {
    if (!activeRoom) return;
    setEditName(activeRoom.name);
    setEditDesc(activeRoom.description);
    setEditTopic(activeRoom.studyTopic);
    setEditLeaderName(activeRoom.leaderName);
    setEditVisibility(activeRoom.visibility);
    setEditMaxParticipants(activeRoom.maxParticipants);
    setMeetTopic(activeRoom.studyTopic);
    setConfirmDeleteRoom(false);
  }, [activeRoom?.id]);

  // Subcollection subscriptions scoped to permissions
  useEffect(() => {
    if (!activeHomecellId || !user || !canReadRoomContent) {
      setMembers([]);
      setMeetings([]);
      setDiscussions([]);
      setPrayers([]);
      return;
    }
    const unsubMembers = subscribeHomecellMembers(activeHomecellId, setMembers);
    const unsubMeetings = subscribeHomecellMeetings(activeHomecellId, setMeetings);
    const unsubDiscussions = subscribeHomecellDiscussions(activeHomecellId, setDiscussions);
    const unsubPrayers = subscribeHomecellPrayers(
      activeHomecellId,
      user.uid,
      isStaff,
      setPrayers
    );
    return () => {
      unsubMembers();
      unsubMeetings();
      unsubDiscussions();
      unsubPrayers();
    };
  }, [activeHomecellId, canReadRoomContent, isStaff, user]);

  // Staff-only pending join requests subscription
  useEffect(() => {
    if (!activeHomecellId || !user || !isStaff) {
      setJoinRequests([]);
      return;
    }
    const unsub = subscribeHomecellRequests(activeHomecellId, setJoinRequests);
    return () => unsub();
  }, [activeHomecellId, isStaff, user]);

  // Fetch whether current user already tapped "Praying" on visible prayer cards
  useEffect(() => {
    if (!activeHomecellId || !user || prayers.length === 0) {
      setPrayerSupports({});
      return;
    }
    let cancelled = false;
    void fetchMyPrayerSupports(
      activeHomecellId,
      prayers.map((p) => p.id),
      user.uid
    ).then((res) => {
      if (!cancelled) setPrayerSupports(res);
    });
    return () => {
      cancelled = true;
    };
  }, [activeHomecellId, prayers, user]);

  // ==================== HANDLERS ====================

  const handleCoverFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Please pick a cover image 5 MB or smaller.');
      return;
    }
    setCreateCoverFile(file);
    if (createCoverPreviewRef.current) {
      URL.revokeObjectURL(createCoverPreviewRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    setCreateCoverPreview(objectUrl);
  };

  const handleCreateHomecell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    const name = createName.trim();
    const desc = createDesc.trim();
    const topic = createTopic.trim();
    if (name.length < 2 || desc.length < 4 || topic.length < 2) {
      onNotify('Please enter a Homecell name, description, and Bible study topic.');
      return;
    }
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(`${name} ${desc} ${topic} ${createLeaderName}`);
      if (scan.hasLeak) {
        onReportLeak?.('page', scan.categoriesLabel, 'blocked', 'Blocked personal info in Homecell creation.');
        onNotify(`Privacy Shield blocked sensitive info (${scan.categoriesLabel}).`);
        return;
      }
    }

    setIsCreatingRoom(true);
    try {
      let imageUrl: string | undefined;
      if (createCoverFile) {
        imageUrl = await uploadHomecellCoverImage(user.uid, createCoverFile);
      }
      const nextMs = createNextMeetingAt ? new Date(createNextMeetingAt).getTime() : 0;
      const roomId = await createHomecellRoom(user, {
        name,
        description: desc,
        studyTopic: topic,
        leaderName: createLeaderName.trim() || authMember?.displayName,
        imageUrl,
        visibility: createVisibility,
        maxParticipants: createMaxParticipants,
        nextMeetingAtMs: Number.isFinite(nextMs) && nextMs > 0 ? nextMs : 0,
        nextMeetingTitle: createNextMeetingTitle.trim() || undefined,
      });

      if (roomId) {
        setCreateName('');
        setCreateDesc('');
        setCreateTopic('');
        setCreateLeaderName('');
        setCreateNextMeetingTitle('');
        setCreateCoverFile(null);
        if (createCoverPreviewRef.current) {
          URL.revokeObjectURL(createCoverPreviewRef.current);
        }
        setCreateCoverPreview(null);
        setIsCreateOpen(false);
        setActiveHomecellId(roomId);
        setRoomTab('discussion');
        onNotify('Homecell fellowship room created!');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create Homecell room.');
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const handleJoinPublic = async () => {
    if (!activeRoom) return;
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    setIsSubmittingJoin(true);
    try {
      await joinPublicHomecell(activeRoom.id, user);
      onNotify(`Welcome to ${activeRoom.name}!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not join Homecell.');
    } finally {
      setIsSubmittingJoin(false);
    }
  };

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    setIsSubmittingJoin(true);
    try {
      await requestJoinHomecell(activeRoom.id, user, joinNote);
      setJoinNote('');
      onNotify('Join request sent to the Homecell leader.');
    } catch {
      onNotify('Could not submit join request.');
    } finally {
      setIsSubmittingJoin(false);
    }
  };

  const handleRespondInvite = async (homecellId: string, accept: boolean) => {
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    try {
      await respondToHomecellInvite(homecellId, user, accept);
      onNotify(accept ? 'Joined Homecell fellowship!' : 'Invitation declined.');
      if (accept) {
        setActiveHomecellId(homecellId);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update invitation.');
    }
  };

  const handleLeaveHomecell = async () => {
    if (!activeRoom || !user) return;
    try {
      await leaveHomecell(activeRoom.id, user.uid);
      onNotify(`Left ${activeRoom.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not leave Homecell.');
    }
  };

  const handlePostDiscussion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    if (!isMember) {
      onNotify('Join this Homecell first to post in the Bible Discussion Room.');
      return;
    }
    const clean = discText.trim();
    if (!clean) return;
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(`${discVerseRef} ${clean}`);
      if (scan.hasLeak) {
        onReportLeak?.('post', scan.categoriesLabel, 'blocked', 'Blocked personal info in Homecell discussion.');
        onNotify(`Privacy Shield blocked sensitive info (${scan.categoriesLabel}).`);
        return;
      }
    }
    setIsPostingDisc(true);
    try {
      await createHomecellDiscussionPost(
        activeRoom,
        user,
        {
          category: discCategory,
          text: clean,
          verseRef: discVerseRef,
          parentPostId: replyTarget?.id,
          replyToAuthorName: replyTarget?.authorName,
          parentAuthorId: replyTarget?.authorId,
        },
        members.map((m) => m.userId)
      );
      setDiscText('');
      setDiscVerseRef('');
      setReplyTarget(null);
      onNotify(replyTarget ? 'Reply posted.' : 'Shared to Bible Discussion Room.');
    } catch {
      onNotify('Could not post message.');
    } finally {
      setIsPostingDisc(false);
    }
  };

  const handleCreatePrayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    if (!isMember) {
      onNotify('Join this Homecell first to share in the Prayer Room.');
      return;
    }
    const title = prayerTitle.trim();
    const text = prayerText.trim();
    if (title.length < 2 || text.length < 3) {
      onNotify('Please enter a prayer title and details.');
      return;
    }
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(`${title} ${text}`);
      if (scan.hasLeak) {
        onReportLeak?.('post', scan.categoriesLabel, 'blocked', 'Blocked personal info in Homecell prayer room.');
        onNotify(`Privacy Shield blocked sensitive info (${scan.categoriesLabel}).`);
        return;
      }
    }
    setIsPostingPrayer(true);
    try {
      await createHomecellPrayer(activeRoom.id, user, {
        category: prayerCategory,
        title,
        text,
        isPrivate: prayerIsPrivate,
      });
      setPrayerTitle('');
      setPrayerText('');
      setPrayerIsPrivate(false);
      onNotify(
        prayerIsPrivate
          ? 'Private prayer request shared with Homecell leaders & moderators.'
          : 'Prayer shared with your Homecell family!'
      );
    } catch {
      onNotify('Could not save prayer request.');
    } finally {
      setIsPostingPrayer(false);
    }
  };

  const handleTogglePrayerSupport = async (prayer: HomecellPrayerRequest) => {
    if (!activeRoom) return;
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    if (!isMember) {
      onNotify('Join this Homecell to pray with members.');
      return;
    }
    const current = Boolean(prayerSupports[prayer.id]);
    setPrayerSupports((prev) => ({ ...prev, [prayer.id]: !current }));
    try {
      await toggleHomecellPrayerSupport(
        activeRoom.id,
        prayer.id,
        user,
        current,
        prayer.authorId,
        prayer.title
      );
    } catch {
      setPrayerSupports((prev) => ({ ...prev, [prayer.id]: current }));
    }
  };

  const handleMarkAnswered = async (prayer: HomecellPrayerRequest, answered: boolean) => {
    if (!activeRoom) return;
    await toggleHomecellPrayerAnswered(activeRoom.id, prayer.id, answered, answerNoteDraft);
    setAnsweringPrayerId(null);
    setAnswerNoteDraft('');
    onNotify(answered ? 'Marked as Answered Prayer! Praise God!' : 'Reopened prayer status.');
  };

  const handleScheduleMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !isVerifiedFirebaseUser(user) || !isStaff) return;
    const ms = new Date(meetDateTime).getTime();
    if (!meetTitle.trim() || !meetTopic.trim() || !Number.isFinite(ms) || ms <= 0) {
      onNotify('Enter a meeting title, topic, and valid date/time.');
      return;
    }
    setIsSchedulingMeet(true);
    try {
      const id = await createHomecellMeeting(
        activeRoom,
        user,
        members.map((m) => m.userId),
        {
          title: meetTitle,
          topic: meetTopic,
          scheduledAtMs: ms,
          meetingMode: meetMode,
          announcementNote: meetAnnouncement,
        }
      );
      if (id) {
        setMeetTitle('');
        setMeetAnnouncement('');
        onNotify('Meeting scheduled and Homecell members notified!');
      }
    } finally {
      setIsSchedulingMeet(false);
    }
  };

  const handleSaveRoomSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !isOwnerOrLeader) return;
    setIsSavingRoomSettings(true);
    try {
      await updateHomecellRoom(activeRoom.id, {
        name: editName,
        description: editDesc,
        studyTopic: editTopic,
        leaderName: editLeaderName,
        visibility: editVisibility,
        maxParticipants: editMaxParticipants,
      });
      onNotify('Homecell settings updated.');
    } finally {
      setIsSavingRoomSettings(false);
    }
  };

  const handleDeleteRoom = async () => {
    if (!activeRoom || (!isAdmin && activeRoom.ownerId !== user?.uid)) return;
    await deleteHomecellRoom(activeRoom.id);
    setActiveHomecellId(null);
    onNotify('Homecell room deleted.');
  };

  // Filtered discussions & prayers
  const visibleDiscussions = useMemo(() => {
    if (discFilter === 'all') return discussions;
    return discussions.filter((d) => d.category === discFilter);
  }, [discussions, discFilter]);

  const visiblePrayers = useMemo(() => {
    return prayers.filter((p) => {
      if (prayerFilter === 'answered') return p.isAnswered;
      if (prayerFilter === 'all') return true;
      return p.category === prayerFilter;
    });
  }, [prayers, prayerFilter]);

  const invitableProfiles = useMemo(() => {
    const memberIds = new Set(members.map((m) => m.userId));
    const q = inviteSearch.trim().toLowerCase();
    return allProfiles
      .filter((p) => !memberIds.has(p.uid))
      .filter((p) => (!q ? true : p.displayName.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [allProfiles, inviteSearch, members]);

  // ==================== VIEW 1: NOT SIGNED IN ====================
  if (!user) {
    return (
      <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-6 sm:p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-[#2563EB]/20 border border-[#3B82F6]/40 text-[#F5C542] flex items-center justify-center mx-auto">
          <HeartHandshake className="w-7 h-7" />
        </div>
        <div className="space-y-1.5 max-w-lg mx-auto">
          <h3 className="font-display font-bold text-lg sm:text-xl text-[#F4F6FB]">
            Homecell Christian Fellowship
          </h3>
          <p className="text-xs sm:text-sm text-[#93A6C4] leading-relaxed">
            Sign in with your verified VibeLife account to create or join a Homecell, watch Live
            Bible Teachings, join group video or audio prayer calls, and share testimonies.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-sm font-bold cursor-pointer"
        >
          Sign In to Enter Homecell
        </button>
      </div>
    );
  }

  // ==================== VIEW 2: HOMECELL DIRECTORY ====================
  if (!activeHomecellId || !activeRoom) {
    return (
      <div className="space-y-4">
        {/* Pending Invitations Banner */}
        {pendingInvites.length > 0 && (
          <div className="bg-gradient-to-r from-[#13223A] to-[#0D1829] border border-[#F5C542]/45 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#F5C542]">
              <Mail className="w-4 h-4" />
              <span>Pending Homecell Invitations ({pendingInvites.length})</span>
            </div>
            <div className="space-y-2">
              {pendingInvites.map((inv) => {
                const roomName =
                  allVisibleRooms.find((r) => r.id === inv.homecellId)?.name || 'Homecell Fellowship';
                return (
                  <div
                    key={`${inv.homecellId}_${inv.userId}`}
                    className="bg-[#0B1220] border border-[#1C2942] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-[#F4F6FB]">
                        {roomName}
                      </div>
                      <p className="text-xs text-[#93A6C4]">
                        Invited by <strong className="text-[#F4F6FB]">{inv.invitedByName || 'Host'}</strong> · {inv.message}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleRespondInvite(inv.homecellId, true)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRespondInvite(inv.homecellId, false)}
                        className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#C7D4EA] hover:text-white cursor-pointer"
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

        {/* Top Bar: Search + Filter + Create Homecell */}
        <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base sm:text-lg text-[#F4F6FB] flex items-center gap-2">
                <HeartHandshake className="w-5 h-5 text-[#F5C542]" />
                <span>Homecell Fellowship Groups</span>
              </h3>
              <p className="text-xs text-[#93A6C4] mt-0.5">
                Meet with believers to study the Word, stream live teachings, pray together, and
                connect on video or audio calls.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!isVerifiedFirebaseUser(user)) {
                  onRequireAuth();
                  return;
                }
                setIsCreateOpen((v) => !v);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#F5C542] hover:bg-[#fbd462] text-[#070E1A] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {isCreateOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{isCreateOpen ? 'Close Form' : 'Create Homecell'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#64789C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Homecells by name, Scripture topic, or leader..."
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-1 bg-[#131C30] border border-[#1C2942] rounded-xl p-1">
              <button
                type="button"
                onClick={() => setDirectoryFilter('all')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  directoryFilter === 'all' ? 'bg-[#2563EB] text-white' : 'text-[#8EA3C7]'
                }`}
              >
                All Groups ({allVisibleRooms.length})
              </button>
              <button
                type="button"
                onClick={() => setDirectoryFilter('joined')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  directoryFilter === 'joined' ? 'bg-[#2563EB] text-white' : 'text-[#8EA3C7]'
                }`}
              >
                My Homecells ({myMemberships.length})
              </button>
            </div>
          </div>

          {/* Create Homecell Form */}
          {isCreateOpen && (
            <form
              onSubmit={handleCreateHomecell}
              className="mt-2 pt-4 border-t border-[#1C2942] space-y-3"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-[#F5C542]">
                Launch a New Homecell Room
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  maxLength={VIBE_LIMITS.HOMECELL_NAME_MAX}
                  required
                  placeholder="Homecell Name (e.g. Grace & Truth Fellowship)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                />
                <input
                  type="text"
                  value={createTopic}
                  onChange={(e) => setCreateTopic(e.target.value)}
                  maxLength={VIBE_LIMITS.HOMECELL_TOPIC_MAX}
                  required
                  placeholder="Bible Study Topic (e.g. Book of Romans)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                />
              </div>

              <textarea
                value={createDesc}
                onChange={(e) => setCreateDesc(e.target.value)}
                maxLength={VIBE_LIMITS.HOMECELL_DESC_MAX}
                required
                rows={3}
                placeholder="Describe your Homecell vision, fellowship focus, and welcome note..."
                className="w-full p-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none resize-y"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={createLeaderName}
                  onChange={(e) => setCreateLeaderName(e.target.value)}
                  maxLength={80}
                  placeholder={`Group Leader (${authMember?.displayName || 'Your Name'})`}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                />

                <div className="grid grid-cols-2 gap-1 bg-[#131C30] p-1 rounded-xl border border-[#1C2942]">
                  <button
                    type="button"
                    onClick={() => setCreateVisibility('public')}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                      createVisibility === 'public' ? 'bg-[#2563EB] text-white' : 'text-[#8EA3C7]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Public</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateVisibility('private')}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                      createVisibility === 'private' ? 'bg-[#2563EB] text-white' : 'text-[#8EA3C7]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Private</span>
                  </button>
                </div>

                <label className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] flex items-center justify-between gap-2 text-xs text-[#93A6C4]">
                  <span>Max Members:</span>
                  <input
                    type="number"
                    min={2}
                    max={250}
                    value={createMaxParticipants}
                    onChange={(e) =>
                      setCreateMaxParticipants(
                        Math.max(2, Math.min(250, Number(e.target.value) || 50))
                      )
                    }
                    className="w-16 bg-[#0B1220] border border-[#1C2942] rounded-lg px-2 py-1 text-right text-[#F4F6FB] font-mono-tabular outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[#8EA3C7] block">
                    Scheduled Meeting Date &amp; Time
                  </span>
                  <input
                    type="datetime-local"
                    value={createNextMeetingAt}
                    onChange={(e) => setCreateNextMeetingAt(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[#8EA3C7] block">
                    First Meeting Title (optional)
                  </span>
                  <input
                    type="text"
                    value={createNextMeetingTitle}
                    onChange={(e) => setCreateNextMeetingTitle(e.target.value)}
                    maxLength={120}
                    placeholder="e.g. Wednesday Night Prayer & Word"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                  />
                </label>
              </div>

              {/* Group Profile Image Upload */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#131C30] border border-[#1C2942] rounded-xl p-3">
                <div className="flex items-center gap-3">
                  {createCoverPreview ? (
                    <img
                      src={createCoverPreview}
                      alt="Homecell cover preview"
                      className="w-12 h-12 rounded-xl object-cover border border-[#3B82F6]/40"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[#0B1220] border border-[#1C2942] flex items-center justify-center text-[#64789C]">
                      <Camera className="w-5 h-5" />
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-semibold text-[#F4F6FB]">
                      Group Profile Image (optional)
                    </div>
                    <div className="text-[11px] text-[#8EA3C7]">
                      PNG, JPG, or WEBP up to 5 MB
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={createFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleCoverFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => createFileInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#C7D4EA] cursor-pointer"
                  >
                    {createCoverFile ? 'Change Image' : 'Upload Image'}
                  </button>
                  {createCoverFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setCreateCoverFile(null);
                        setCreateCoverPreview(null);
                      }}
                      className="min-h-[40px] px-2.5 rounded-xl text-xs text-red-300 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isCreatingRoom}
                  className="min-h-[44px] px-6 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {isCreatingRoom ? 'Creating Homecell...' : 'Create Homecell Room'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Rooms Grid */}
        {filteredRooms.length === 0 ? (
          <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-[#64789C] mx-auto" />
            <div className="font-display font-bold text-sm text-[#F4F6FB]">
              {directoryFilter === 'joined'
                ? 'You have not joined a Homecell yet'
                : 'No Homecell rooms match your search'}
            </div>
            <p className="text-xs text-[#93A6C4] max-w-md mx-auto">
              Create the first Homecell fellowship above or adjust your search filter.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredRooms.map((room) => {
              const membership = myMembershipMap.get(room.id);
              return (
                <div
                  key={room.id}
                  className="bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6]/60 rounded-2xl p-4 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-3">
                      {room.imageUrl ? (
                        <img
                          src={room.imageUrl}
                          alt={room.name}
                          className="w-14 h-14 rounded-xl object-cover border border-[#1E3252] shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#2563EB]/30 to-[#131C30] border border-[#3B82F6]/40 text-[#F5C542] font-display font-bold text-lg flex items-center justify-center shrink-0">
                          {getInitials(room.name)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold inline-flex items-center gap-1 ${
                              room.visibility === 'private'
                                ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                                : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                            }`}
                          >
                            {room.visibility === 'private' ? (
                              <Lock className="w-3 h-3" />
                            ) : (
                              <Globe className="w-3 h-3" />
                            )}
                            <span>{room.visibility === 'private' ? 'Private' : 'Public'}</span>
                          </span>
                          {membership && (
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                ROLE_META[membership.role].badgeClass
                              }`}
                            >
                              {ROLE_META[membership.role].label}
                            </span>
                          )}
                          {room.activeLiveSessionId && (
                            <span className="px-2 py-0.5 rounded-md bg-red-500/20 border border-red-400/40 text-red-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <Radio className="w-3 h-3 animate-pulse" />
                              <span>LIVE</span>
                            </span>
                          )}
                          {room.activeCallRoomId && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <Video className="w-3 h-3" />
                              <span>CALL</span>
                            </span>
                          )}
                        </div>
                        <h4 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB] truncate mt-1">
                          {room.name}
                        </h4>
                        <div className="text-[11px] text-[#F5C542] truncate">
                          Topic: {room.studyTopic} · Leader: {room.leaderName}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-[#C7D4EA] line-clamp-2 leading-relaxed">
                      {room.description}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-[#1C2942] flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-[#8EA3C7] space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#3B82F6]" />
                        <span>
                          {room.memberCount}/{room.maxParticipants} members
                        </span>
                      </div>
                      {room.nextMeetingAtMs > 0 && (
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#F5C542]" />
                          <span>{formatScheduledLabel(room.nextMeetingAtMs)}</span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveHomecellId(room.id);
                        setRoomTab(
                          room.activeLiveSessionId
                            ? 'live'
                            : room.activeCallRoomId
                              ? 'call'
                              : 'discussion'
                        );
                      }}
                      className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-bold cursor-pointer"
                    >
                      {membership ? 'Open Room' : 'View Homecell'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ==================== VIEW 3: INSIDE SELECTED HOMECELL ROOM ====================
  const myJoinRequestPending =
    myRoomRequest?.status === 'pending' && myRoomRequest.kind === 'request';
  const myInvitePending =
    myRoomRequest?.status === 'pending' && myRoomRequest.kind === 'invite';

  return (
    <div className="space-y-4">
      {/* Room Header Card */}
      <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveHomecellId(null)}
            className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#C7D4EA] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>All Homecells</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {myRole && (
              <span
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold inline-flex items-center gap-1 ${
                  ROLE_META[myRole].badgeClass
                }`}
              >
                {myRole === 'owner' && <Crown className="w-3.5 h-3.5" />}
                {myRole === 'leader' && <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{ROLE_META[myRole].label}</span>
              </span>
            )}
            {myRole && myRole !== 'owner' && (
              <button
                type="button"
                onClick={() => void handleLeaveHomecell()}
                className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-red-400/50 text-xs font-semibold text-[#C7D4EA] hover:text-red-300 cursor-pointer"
              >
                Leave Group
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          {activeRoom.imageUrl ? (
            <img
              src={activeRoom.imageUrl}
              alt={activeRoom.name}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border border-[#1E3252] shrink-0"
            />
          ) : (
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-[#2563EB]/30 to-[#131C30] border border-[#3B82F6]/40 text-[#F5C542] font-display font-bold text-xl flex items-center justify-center shrink-0">
              {getInitials(activeRoom.name)}
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display font-bold text-lg sm:text-xl text-[#F4F6FB]">
                {activeRoom.name}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold inline-flex items-center gap-1 ${
                  activeRoom.visibility === 'private'
                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                    : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                }`}
              >
                {activeRoom.visibility === 'private' ? (
                  <Lock className="w-3 h-3" />
                ) : (
                  <Globe className="w-3 h-3" />
                )}
                <span>{activeRoom.visibility === 'private' ? 'Private Room' : 'Public Room'}</span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#C7D4EA] leading-relaxed">
              {activeRoom.description}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[#93A6C4]">
              <span>
                Topic: <strong className="text-[#F5C542]">{activeRoom.studyTopic}</strong>
              </span>
              <span>
                Leader: <strong className="text-[#F4F6FB]">{activeRoom.leaderName}</strong>
              </span>
              <span>
                Members:{' '}
                <strong className="text-[#F4F6FB]">
                  {activeRoom.memberCount}/{activeRoom.maxParticipants}
                </strong>
              </span>
              {activeRoom.nextMeetingAtMs > 0 && (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    {activeRoom.nextMeetingTitle ? `${activeRoom.nextMeetingTitle} · ` : ''}
                    {formatScheduledLabel(activeRoom.nextMeetingAtMs)}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Non-member Join / Request Banner */}
        {!isMember && (
          <div className="pt-3 border-t border-[#1C2942]">
            {myInvitePending ? (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#13223A] border border-[#F5C542]/45 rounded-xl p-3">
                <span className="text-xs text-[#F4F6FB]">
                  You have an invitation to join <strong>{activeRoom.name}</strong>.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRespondInvite(activeRoom.id, true)}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    Accept Invite &amp; Join
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespondInvite(activeRoom.id, false)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#0B1220] border border-[#1C2942] text-xs text-[#C7D4EA] cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ) : myJoinRequestPending ? (
              <div className="bg-amber-500/10 border border-amber-400/35 rounded-xl px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  Your membership request is pending approval from {activeRoom.leaderName}.
                </span>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#131C30] border border-[#1C2942] rounded-xl p-3.5">
                {activeRoom.visibility === 'public' ? (
                  <>
                    <div className="text-xs text-[#C7D4EA]">
                      Join this Homecell to post Scripture discussions, submit prayer requests, and
                      join video/audio fellowship calls.
                    </div>
                    <button
                      type="button"
                      disabled={isSubmittingJoin}
                      onClick={() => void handleJoinPublic()}
                      className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{isSubmittingJoin ? 'Joining...' : 'Join Homecell'}</span>
                    </button>
                  </>
                ) : (
                  <form onSubmit={handleRequestJoin} className="w-full flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={joinNote}
                      onChange={(e) => setJoinNote(e.target.value)}
                      maxLength={300}
                      placeholder="Optional note to the group leader..."
                      className="flex-1 min-w-[200px] min-h-[44px] px-3.5 rounded-xl bg-[#0B1220] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isSubmittingJoin}
                      className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{isSubmittingJoin ? 'Sending...' : 'Request to Join'}</span>
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* Room Sub-Tabs (Touch-Friendly Android / Huawei) */}
        <div className="pt-2 border-t border-[#1C2942] flex flex-wrap gap-2">
          {(
            [
              { id: 'live', label: 'Live Bible', icon: Radio, badge: activeRoom.activeLiveSessionId ? 'LIVE' : undefined },
              { id: 'call', label: 'Video & Audio', icon: Video, badge: activeRoom.activeCallRoomId ? 'ON' : undefined },
              { id: 'discussion', label: 'Discussion', icon: MessageSquare, count: discussions.length },
              { id: 'prayer', label: 'Prayer Room', icon: HandHeart, count: prayers.length },
              { id: 'admin', label: isStaff ? 'Schedule & Admin' : 'Schedule & Members', icon: isStaff ? Settings : Users },
            ] as Array<{
              id: HomecellRoomTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              badge?: string;
              count?: number;
            }>
          ).map((t) => {
            const Icon = t.icon;
            const active = roomTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setRoomTab(t.id)}
                className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#131C30] border border-[#1C2942] text-[#93A6C4] hover:text-white hover:border-[#3B82F6]/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
                {t.badge && (
                  <span className="px-1.5 py-0.5 rounded bg-red-500 text-white text-[10px] font-bold">
                    {t.badge}
                  </span>
                )}
                {typeof t.count === 'number' && t.count > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-black/30 text-[10px] font-mono-tabular">
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Private Room Gate when user is not yet a member */}
      {!canReadRoomContent ? (
        <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-8 text-center space-y-2">
          <Lock className="w-8 h-8 text-[#F5C542] mx-auto" />
          <div className="font-display font-bold text-sm sm:text-base text-[#F4F6FB]">
            Private Homecell Content
          </div>
          <p className="text-xs text-[#93A6C4] max-w-md mx-auto">
            Discussions, prayer requests, schedules, and live broadcasts in this private Homecell are
            visible once the leader approves your membership request.
          </p>
        </div>
      ) : (
        <>
          {/* 1. LIVE BIBLE STREAMING */}
          {roomTab === 'live' && (
            <HomecellMediaPanel
              mode="live"
              homecell={activeRoom}
              members={members}
              myRole={myRole}
              isAdmin={isAdmin}
              user={user}
              leakProtectionEnabled={leakProtectionEnabled}
              isDataSaverActive={isDataSaverActive}
              getAuthToken={getAuthToken}
              onRequireAuth={onRequireAuth}
              onNotify={onNotify}
              onReportLeak={onReportLeak}
            />
          )}

          {/* 2. GROUP VIDEO & AUDIO CALLS */}
          {roomTab === 'call' && (
            <HomecellMediaPanel
              mode="call"
              homecell={activeRoom}
              members={members}
              myRole={myRole}
              isAdmin={isAdmin}
              user={user}
              leakProtectionEnabled={leakProtectionEnabled}
              isDataSaverActive={isDataSaverActive}
              getAuthToken={getAuthToken}
              onRequireAuth={onRequireAuth}
              onNotify={onNotify}
              onReportLeak={onReportLeak}
            />
          )}

          {/* 3. BIBLE DISCUSSION ROOM */}
          {roomTab === 'discussion' && (
            <div className="space-y-4">
              {isMember && (
                <form
                  onSubmit={handlePostDiscussion}
                  className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F4F6FB] flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-[#F5C542]" />
                      <span>Share Scripture, Questions, Testimonies or Study Notes</span>
                    </span>
                    {replyTarget && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#2563EB]/20 border border-[#3B82F6]/40 text-[11px] text-[#93C5FD]">
                        <span>Replying to {replyTarget.authorName}</span>
                        <button
                          type="button"
                          onClick={() => setReplyTarget(null)}
                          className="text-white hover:text-amber-300 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={discCategory}
                      onChange={(e) => setDiscCategory(e.target.value as HomecellDiscussionCategory)}
                      className="min-h-[44px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                    >
                      {Object.entries(DISCUSSION_CATEGORY_META).map(([k, meta]) => (
                        <option key={k} value={k}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={discVerseRef}
                      onChange={(e) => setDiscVerseRef(e.target.value)}
                      maxLength={80}
                      placeholder="Optional verse reference (e.g. Psalm 23:1-3)"
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] outline-none"
                    />
                  </div>

                  <textarea
                    value={discText}
                    onChange={(e) => setDiscText(e.target.value)}
                    maxLength={VIBE_LIMITS.HOMECELL_POST_MAX}
                    rows={3}
                    placeholder="Write your Scripture insight, question, study notes, or encouragement..."
                    className="w-full p-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none resize-y"
                  />

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isPostingDisc || !discText.trim()}
                      className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Send className="w-4 h-4" />
                      <span>{isPostingDisc ? 'Posting...' : replyTarget ? 'Post Reply' : 'Share Message'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Category Filter */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setDiscFilter('all')}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                    discFilter === 'all'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#0B1220] border border-[#1C2942] text-[#93A6C4]'
                  }`}
                >
                  All ({discussions.length})
                </button>
                {(Object.keys(DISCUSSION_CATEGORY_META) as HomecellDiscussionCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDiscFilter(cat)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                      discFilter === cat
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#0B1220] border border-[#1C2942] text-[#93A6C4]'
                    }`}
                  >
                    {DISCUSSION_CATEGORY_META[cat].label}
                  </button>
                ))}
              </div>

              {/* Discussion Messages */}
              {visibleDiscussions.length === 0 ? (
                <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-6 text-center text-xs text-[#93A6C4]">
                  No messages in this topic yet. Start the Bible discussion above!
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleDiscussions.map((post) => {
                    const catMeta = DISCUSSION_CATEGORY_META[post.category] || DISCUSSION_CATEGORY_META.verse;
                    const canDelete = Boolean(user && (post.authorId === user.uid || isStaff));
                    return (
                      <article
                        key={post.id}
                        className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {post.authorPhotoUrl ? (
                              <img
                                src={post.authorPhotoUrl}
                                alt={post.authorName}
                                className="w-9 h-9 rounded-full object-cover border border-[#1E3252] shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#2563EB]/25 border border-[#3B82F6]/45 text-xs font-bold text-[#F4F6FB] flex items-center justify-center shrink-0">
                                {post.authorInitials}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-bold text-[#F4F6FB] truncate">
                                  {post.authorName}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${catMeta.badgeClass}`}
                                >
                                  {catMeta.label}
                                </span>
                                {post.verseRef && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#F5C542]/15 border border-[#F5C542]/35 text-[10px] font-bold text-[#F5C542]">
                                    {post.verseRef}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#64789C]">
                                {formatRelativeTime(post.createdAtMs)}
                                {post.replyToAuthorName && (
                                  <span className="text-[#93C5FD]">
                                    {' '}
                                    · Replying to {post.replyToAuthorName}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isMember && (
                              <button
                                type="button"
                                onClick={() => setReplyTarget(post)}
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[11px] font-semibold text-[#C7D4EA] cursor-pointer"
                              >
                                Reply
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void onShareVerseToFeed(
                                  `${post.verseRef ? `[${post.verseRef}] ` : ''}${post.text} — Shared from ${activeRoom.name} Homecell`
                                ).then((ok) => {
                                  if (ok) onNotify('Shared to VibeLife Feed!');
                                })
                              }
                              title="Share to VibeLife Feed"
                              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#131C30] border border-[#1C2942] hover:border-[#F5C542] text-[#93A6C4] hover:text-[#F5C542] flex items-center justify-center cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void deleteHomecellDiscussionPost(activeRoom.id, post.id)}
                                aria-label="Delete message"
                                className="min-w-[36px] min-h-[36px] rounded-lg bg-[#131C30] border border-[#1C2942] hover:border-red-400/50 text-[#93A6C4] hover:text-red-300 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-xs sm:text-sm text-[#E2E8F5] whitespace-pre-wrap leading-relaxed">
                          {post.text}
                        </p>

                        <div className="pt-1">
                          <ReactionBar
                            targetCollection="homecell_discussions"
                            targetId={post.id}
                            parentId={activeRoom.id}
                            user={user}
                            recipientId={post.authorId}
                            targetLabel={post.verseRef || post.text.slice(0, 40)}
                            onRequireAuth={onRequireAuth}
                          />
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4. PRAYER ROOM */}
          {roomTab === 'prayer' && (
            <div className="space-y-4">
              {isMember && (
                <form
                  onSubmit={handleCreatePrayer}
                  className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-[#F4F6FB]">
                    <HandHeart className="w-4 h-4 text-[#F5C542]" />
                    <span>Submit a Prayer Request, Testimony, or Praise Report</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={prayerCategory}
                      onChange={(e) => setPrayerCategory(e.target.value as HomecellPrayerCategory)}
                      className="min-h-[44px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                    >
                      {Object.entries(PRAYER_CATEGORY_META).map(([k, meta]) => (
                        <option key={k} value={k}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={prayerTitle}
                      onChange={(e) => setPrayerTitle(e.target.value)}
                      maxLength={VIBE_LIMITS.HOMECELL_PRAYER_TITLE_MAX}
                      required
                      placeholder="Prayer Title (e.g. Healing for my mother)"
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] outline-none"
                    />
                  </div>

                  <textarea
                    value={prayerText}
                    onChange={(e) => setPrayerText(e.target.value)}
                    maxLength={VIBE_LIMITS.HOMECELL_PRAYER_TEXT_MAX}
                    required
                    rows={3}
                    placeholder="Share how your Homecell brothers and sisters can pray with you..."
                    className="w-full p-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setPrayerIsPrivate((v) => !v)}
                      className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                        prayerIsPrivate
                          ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                          : 'bg-[#131C30] border-[#1C2942] text-[#93A6C4]'
                      }`}
                    >
                      {prayerIsPrivate ? <Lock className="w-4 h-4" /> : <Users className="w-4 h-4" />}
                      <span>
                        {prayerIsPrivate
                          ? 'Private: Leaders & Moderators Only'
                          : 'Shared with Homecell Members'}
                      </span>
                    </button>

                    <button
                      type="submit"
                      disabled={isPostingPrayer}
                      className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <HandHeart className="w-4 h-4" />
                      <span>{isPostingPrayer ? 'Sharing...' : 'Post to Prayer Room'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Prayer Filter Chips */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${prayers.length})` },
                    { id: 'prayer_request', label: 'Prayer Requests' },
                    { id: 'testimony', label: 'Testimonies' },
                    { id: 'praise_report', label: 'Praise Reports' },
                    { id: 'answered', label: 'Answered Prayers' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPrayerFilter(f.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                      prayerFilter === f.id
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#0B1220] border border-[#1C2942] text-[#93A6C4]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {visiblePrayers.length === 0 ? (
                <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-6 text-center text-xs text-[#93A6C4]">
                  No prayers or testimonies in this view yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {visiblePrayers.map((p) => {
                    const catMeta = PRAYER_CATEGORY_META[p.category] || PRAYER_CATEGORY_META.prayer_request;
                    const isAuthor = Boolean(user && p.authorId === user.uid);
                    const canDelete = isAuthor || isStaff;
                    const isSupported = Boolean(prayerSupports[p.id]);
                    const isExpanded = expandedPrayerId === p.id;
                    return (
                      <article
                        key={p.id}
                        className={`rounded-2xl border p-4 space-y-2.5 ${
                          p.isAnswered
                            ? 'bg-gradient-to-br from-emerald-950/30 via-[#0B1220] to-[#0B1220] border-emerald-500/40'
                            : 'bg-[#0B1220] border-[#1C2942]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-[#2563EB]/25 border border-[#3B82F6]/45 text-xs font-bold text-[#F4F6FB] flex items-center justify-center shrink-0">
                              {p.authorInitials}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-bold text-[#F4F6FB]">
                                  {p.authorName}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${catMeta.badgeClass}`}
                                >
                                  {catMeta.label}
                                </span>
                                {p.isPrivate && (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[10px] font-bold inline-flex items-center gap-1">
                                    <Lock className="w-3 h-3" />
                                    <span>Private to Leaders</span>
                                  </span>
                                )}
                                {p.isAnswered && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/45 text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Answered</span>
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#64789C]">
                                {formatRelativeTime(p.createdAtMs)}
                              </div>
                            </div>
                          </div>

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void deleteHomecellPrayer(activeRoom.id, p.id)}
                              aria-label="Delete prayer request"
                              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#131C30] border border-[#1C2942] hover:border-red-400/50 text-[#93A6C4] hover:text-red-300 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div>
                          <h4 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB]">
                            {p.title}
                          </h4>
                          <p className="text-xs sm:text-sm text-[#E2E8F5] mt-1 whitespace-pre-wrap leading-relaxed">
                            {p.text}
                          </p>
                          {p.isAnswered && p.answeredNote && (
                            <div className="mt-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-xs text-emerald-200">
                              <strong className="text-emerald-300">Praise Update:</strong>{' '}
                              {p.answeredNote}
                            </div>
                          )}
                        </div>

                        {/* Mark Answered Inline Box (Author Only) */}
                        {isAuthor && answeringPrayerId === p.id && (
                          <div className="bg-[#131C30] border border-emerald-500/40 rounded-xl p-3 space-y-2">
                            <input
                              type="text"
                              value={answerNoteDraft}
                              onChange={(e) => setAnswerNoteDraft(e.target.value)}
                              maxLength={VIBE_LIMITS.HOMECELL_ANSWER_NOTE_MAX}
                              placeholder="Share how God answered this prayer (optional)..."
                              className="w-full min-h-[40px] px-3 rounded-lg bg-[#0B1220] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                            />
                            <div className="flex items-center gap-2 justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setAnsweringPrayerId(null);
                                  setAnswerNoteDraft('');
                                }}
                                className="min-h-[36px] px-3 rounded-lg text-xs text-[#93A6C4] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleMarkAnswered(p, true)}
                                className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                              >
                                Confirm Answered
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleTogglePrayerSupport(p)}
                              className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                isSupported
                                  ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                                  : 'bg-[#131C30] border-[#1C2942] text-[#C7D4EA] hover:border-[#3B82F6]'
                              }`}
                            >
                              <Sparkles className="w-3.5 h-3.5 text-[#F5C542]" />
                              <span>{isSupported ? 'Praying' : 'Pray With You'}</span>
                              <span className="font-mono-tabular">({p.supportCount})</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setExpandedPrayerId(isExpanded ? null : p.id)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#C7D4EA] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>{isExpanded ? 'Hide Encouragement' : 'Encourage'}</span>
                            </button>

                            {isAuthor && !p.isAnswered && answeringPrayerId !== p.id && (
                              <button
                                type="button"
                                onClick={() => setAnsweringPrayerId(p.id)}
                                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Mark Answered</span>
                              </button>
                            )}
                          </div>

                          <ReactionBar
                            targetCollection="homecell_prayers"
                            targetId={p.id}
                            parentId={activeRoom.id}
                            user={user}
                            recipientId={p.authorId}
                            targetLabel={p.title}
                            onRequireAuth={onRequireAuth}
                          />
                        </div>

                        {isExpanded && (
                          <PrayerCommentsDrawer
                            homecellId={activeRoom.id}
                            prayer={p}
                            user={user}
                            isMember={isMember}
                            isStaff={isStaff}
                            leakProtectionEnabled={leakProtectionEnabled}
                            onRequireAuth={onRequireAuth}
                            onNotify={onNotify}
                            onReportLeak={onReportLeak}
                          />
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 5. SCHEDULE & ADMINISTRATION */}
          {roomTab === 'admin' && (
            <div className="space-y-4">
              {/* Scheduled Meetings & Announcements */}
              <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB] flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#F5C542]" />
                    <span>Scheduled Meetings &amp; Announcements ({meetings.length})</span>
                  </h3>
                </div>

                {meetings.length === 0 ? (
                  <p className="text-xs text-[#93A6C4]">
                    No upcoming scheduled meetings posted yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {meetings.map((m) => (
                      <div
                        key={m.id}
                        className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3.5 flex flex-wrap items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                m.status === 'live'
                                  ? 'bg-red-500/20 text-red-300'
                                  : m.status === 'ended'
                                    ? 'bg-[#0B1220] text-[#64789C]'
                                    : 'bg-emerald-500/20 text-emerald-300'
                              }`}
                            >
                              {m.status}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-[#0B1220] text-[10px] font-semibold text-[#C7D4EA] inline-flex items-center gap-1">
                              {m.meetingMode === 'live_stream' ? (
                                <Radio className="w-3 h-3 text-red-400" />
                              ) : m.meetingMode === 'audio_only' ? (
                                <Headphones className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Video className="w-3 h-3 text-[#3B82F6]" />
                              )}
                              <span>
                                {m.meetingMode === 'live_stream'
                                  ? 'Live Teaching'
                                  : m.meetingMode === 'audio_only'
                                    ? 'Audio Call'
                                    : 'Group Video'}
                              </span>
                            </span>
                          </div>
                          <div className="font-display font-bold text-sm text-[#F4F6FB]">
                            {m.title}
                          </div>
                          <div className="text-xs text-[#F5C542]">
                            Topic: {m.topic} · {formatScheduledLabel(m.scheduledAtMs)}
                          </div>
                          {m.announcementNote && (
                            <p className="text-xs text-[#C7D4EA] mt-1">{m.announcementNote}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {m.status !== 'ended' && (
                            <button
                              type="button"
                              onClick={() =>
                                setRoomTab(m.meetingMode === 'live_stream' ? 'live' : 'call')
                              }
                              className="min-h-[38px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-bold cursor-pointer"
                            >
                              {m.meetingMode === 'live_stream' ? 'Open Live Tab' : 'Open Call Tab'}
                            </button>
                          )}
                          {isStaff && m.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() =>
                                void updateHomecellMeetingStatus(activeRoom.id, m.id, 'ended')
                              }
                              className="min-h-[38px] px-3 rounded-xl bg-[#0B1220] border border-[#1C2942] text-xs text-[#C7D4EA] cursor-pointer"
                            >
                              Mark Done
                            </button>
                          )}
                          {isStaff && (
                            <button
                              type="button"
                              onClick={() => void deleteHomecellMeeting(activeRoom.id, m.id)}
                              aria-label="Delete scheduled meeting"
                              className="min-w-[38px] min-h-[38px] rounded-xl bg-[#0B1220] border border-[#1C2942] hover:border-red-400/50 text-[#93A6C4] hover:text-red-300 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {isStaff && (
                  <form
                    onSubmit={handleScheduleMeeting}
                    className="pt-3 border-t border-[#1C2942] space-y-3"
                  >
                    <div className="text-xs font-bold text-[#F5C542]">
                      Schedule a Meeting &amp; Notify Homecell Members
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={meetTitle}
                        onChange={(e) => setMeetTitle(e.target.value)}
                        maxLength={120}
                        required
                        placeholder="Meeting Title (e.g. Friday Intercession)"
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                      />
                      <input
                        type="text"
                        value={meetTopic}
                        onChange={(e) => setMeetTopic(e.target.value)}
                        maxLength={140}
                        required
                        placeholder="Scripture Topic (e.g. Matthew 6)"
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="datetime-local"
                        value={meetDateTime}
                        onChange={(e) => setMeetDateTime(e.target.value)}
                        required
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                      />
                      <select
                        value={meetMode}
                        onChange={(e) => setMeetMode(e.target.value as HomecellMeetingMode)}
                        className="min-h-[44px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                      >
                        <option value="group_video">Group Video Meeting</option>
                        <option value="audio_only">Audio-Only Prayer Call</option>
                        <option value="live_stream">Live Bible Teaching Stream</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={meetAnnouncement}
                      onChange={(e) => setMeetAnnouncement(e.target.value)}
                      maxLength={400}
                      placeholder="Announcement note for members (optional)..."
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={isSchedulingMeet}
                        className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {isSchedulingMeet ? 'Scheduling...' : 'Schedule & Notify'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Staff: Pending Join Requests & Invite Members */}
              {isStaff && (
                <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-4">
                  <h3 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB] flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-emerald-400" />
                    <span>Membership Requests &amp; Invitations</span>
                  </h3>

                  {/* Pending Requests */}
                  {joinRequests.filter((r) => r.kind === 'request').length === 0 ? (
                    <p className="text-xs text-[#93A6C4]">No pending join requests right now.</p>
                  ) : (
                    <div className="space-y-2">
                      {joinRequests
                        .filter((r) => r.kind === 'request')
                        .map((reqItem) => (
                          <div
                            key={reqItem.userId}
                            className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-bold text-[#F4F6FB]">
                                {reqItem.displayName}
                              </div>
                              <p className="text-xs text-[#93A6C4]">{reqItem.message}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void approveHomecellJoinRequest(
                                    activeRoom.id,
                                    reqItem,
                                    user,
                                    activeRoom.name
                                  ).then(() => onNotify(`Approved ${reqItem.displayName}.`))
                                }
                                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void rejectHomecellJoinRequest(activeRoom.id, reqItem.userId).then(
                                    () => onNotify(`Declined ${reqItem.displayName}.`)
                                  )
                                }
                                className="min-h-[40px] px-3 rounded-xl bg-[#0B1220] border border-[#1C2942] text-xs text-[#C7D4EA] cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Invite VibeLife Members */}
                  <div className="pt-3 border-t border-[#1C2942] space-y-2.5">
                    <div className="text-xs font-bold text-[#F5C542]">
                      Invite VibeLife Members to {activeRoom.name}
                    </div>
                    <input
                      type="text"
                      value={inviteSearch}
                      onChange={(e) => setInviteSearch(e.target.value)}
                      placeholder="Search VibeLife members by name..."
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {invitableProfiles.map((prof) => {
                        const alreadyInvited = joinRequests.some(
                          (r) => r.userId === prof.uid && r.status === 'pending'
                        );
                        return (
                          <div
                            key={prof.uid}
                            className="bg-[#131C30] border border-[#1C2942] rounded-xl p-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-8 h-8 rounded-full bg-[#2563EB]/25 text-xs font-bold text-[#F4F6FB] flex items-center justify-center shrink-0">
                                {prof.initials}
                              </div>
                              <span className="text-xs font-semibold text-[#F4F6FB] truncate">
                                {prof.displayName}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={alreadyInvited}
                              onClick={() =>
                                void inviteUserToHomecell(
                                  activeRoom.id,
                                  user,
                                  prof,
                                  activeRoom.name
                                ).then(() => onNotify(`Invited ${prof.displayName}!`))
                              }
                              className="min-h-[36px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              {alreadyInvited ? 'Invited' : 'Invite'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Members Directory & Role Controls */}
              <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3">
                <h3 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#00D2FF]" />
                  <span>Homecell Members &amp; Leadership ({members.length})</span>
                </h3>
                <div className="space-y-2">
                  {members.map((m) => {
                    const roleMeta = ROLE_META[m.role];
                    const isSelf = user.uid === m.userId;
                    const canOwnerChangeRole =
                      (isAdmin || myRole === 'owner') && m.role !== 'owner' && !isSelf;
                    const canLeaderToggleMod =
                      myRole === 'leader' &&
                      (m.role === 'moderator' || m.role === 'member') &&
                      !isSelf;
                    const canRemoveMember =
                      !isSelf &&
                      m.role !== 'owner' &&
                      (isAdmin ||
                        myRole === 'owner' ||
                        (myRole === 'leader' && (m.role === 'moderator' || m.role === 'member')) ||
                        (myRole === 'moderator' && m.role === 'member'));

                    return (
                      <div
                        key={m.userId}
                        className="bg-[#131C30] border border-[#1C2942] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.photoUrl ? (
                            <img
                              src={m.photoUrl}
                              alt={m.displayName}
                              className="w-9 h-9 rounded-full object-cover border border-[#1E3252] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[#2563EB]/25 border border-[#3B82F6]/45 text-xs font-bold text-[#F4F6FB] flex items-center justify-center shrink-0">
                              {m.initials}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-bold text-[#F4F6FB] truncate">
                                {m.displayName}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${roleMeta.badgeClass}`}
                              >
                                {roleMeta.label}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(canOwnerChangeRole || canLeaderToggleMod) && (
                            <select
                              value={m.role}
                              onChange={(e) => {
                                const nextRole = e.target.value as Exclude<HomecellRole, 'owner'>;
                                void updateHomecellMemberRole(activeRoom.id, m.userId, nextRole).then(
                                  () => onNotify(`Updated ${m.displayName}'s role to ${ROLE_META[nextRole].label}.`)
                                );
                              }}
                              aria-label={`Change role for ${m.displayName}`}
                              className="min-h-[38px] px-2.5 rounded-xl bg-[#0B1220] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                            >
                              {canOwnerChangeRole && <option value="leader">Group Leader</option>}
                              <option value="moderator">Moderator</option>
                              <option value="member">Member</option>
                            </select>
                          )}

                          {canRemoveMember && (
                            <button
                              type="button"
                              onClick={() =>
                                void removeHomecellMember(activeRoom.id, m.userId).then(() =>
                                  onNotify(`Removed ${m.displayName} from Homecell.`)
                                )
                              }
                              className="min-h-[38px] px-3 rounded-xl bg-red-600/20 border border-red-400/40 hover:bg-red-600/35 text-red-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Owner / Group Leader Room Management */}
              {isOwnerOrLeader && (
                <form
                  onSubmit={handleSaveRoomSettings}
                  className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#F5C542]" />
                    <h3 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB]">
                      Manage Homecell Group Settings
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      maxLength={VIBE_LIMITS.HOMECELL_NAME_MAX}
                      required
                      placeholder="Homecell Name"
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <input
                      type="text"
                      value={editTopic}
                      onChange={(e) => setEditTopic(e.target.value)}
                      maxLength={VIBE_LIMITS.HOMECELL_TOPIC_MAX}
                      required
                      placeholder="Bible Study Topic"
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                  </div>

                  <textarea
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    maxLength={VIBE_LIMITS.HOMECELL_DESC_MAX}
                    required
                    rows={2}
                    className="w-full p-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none resize-y"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={editLeaderName}
                      onChange={(e) => setEditLeaderName(e.target.value)}
                      maxLength={80}
                      placeholder="Group Leader Name"
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs text-[#F4F6FB] outline-none"
                    />
                    <select
                      value={editVisibility}
                      onChange={(e) => setEditVisibility(e.target.value as HomecellVisibility)}
                      className="min-h-[44px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#F4F6FB] outline-none"
                    >
                      <option value="public">Public Homecell</option>
                      <option value="private">Private Homecell</option>
                    </select>
                    <label className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] flex items-center justify-between text-xs text-[#93A6C4]">
                      <span>Max Capacity:</span>
                      <input
                        type="number"
                        min={2}
                        max={250}
                        value={editMaxParticipants}
                        onChange={(e) =>
                          setEditMaxParticipants(
                            Math.max(2, Math.min(250, Number(e.target.value) || 50))
                          )
                        }
                        className="w-16 bg-[#0B1220] border border-[#1C2942] rounded-lg px-2 py-1 text-right text-[#F4F6FB] font-mono-tabular outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    {(isAdmin || activeRoom.ownerId === user.uid) ? (
                      confirmDeleteRoom ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-red-300 font-semibold">
                            Delete this Homecell permanently?
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRoom()}
                            className="min-h-[40px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                          >
                            Yes, Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoom(false)}
                            className="min-h-[40px] px-3 rounded-xl bg-[#131C30] text-xs text-[#C7D4EA] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRoom(true)}
                          className="min-h-[42px] px-4 rounded-xl bg-red-600/15 border border-red-400/40 text-red-300 text-xs font-semibold cursor-pointer"
                        >
                          Delete Homecell
                        </button>
                      )
                    ) : (
                      <span />
                    )}

                    <button
                      type="submit"
                      disabled={isSavingRoomSettings}
                      className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {isSavingRoomSettings ? 'Saving...' : 'Save Group Info'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
