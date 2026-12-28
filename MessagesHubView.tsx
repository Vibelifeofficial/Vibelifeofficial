import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  MessageCircle,
  Phone,
  Plus,
  Radio,
  Send,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { LiveLoungeView, type LiveFocusRequest, type LiveSubTab } from './LiveLoungeView';
import { apiUrl } from '../lib/apiBase';
import { STARTER_DM_MESSAGES, STARTER_DM_THREADS } from '../data/starterData';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import {
  createOrFindDmThreadInFirestore,
  deleteDmThreadAndHistory,
  migrateLegacyDmThreadsToFirestore,
  sendDmMessageInFirestore,
  subscribeDmThreadMessages,
  subscribeDmThreads,
  type PrivacyAlertRecord,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeChatMessage,
  type VibeDirectMessage,
  type VibeDirectMessageThread,
  type VibeLiveSession,
  type VibePublicProfile,
  type VibeVideoRoom,
} from '../types/vibe';

export type MessagesSubTab = 'messenger' | 'rooms' | 'calls' | 'live';

interface MessagesHubViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin?: boolean;
  getAuthToken: () => Promise<string | null>;
  initialSubTab?: MessagesSubTab;
  dmTargetRequest?: { person: VibePublicProfile; key: number } | null;
  liveSessions: VibeLiveSession[];
  videoRooms: VibeVideoRoom[];
  endedVideoRooms?: VibeVideoRoom[];
  directCalls: VibeVideoRoom[];
  chatMessages: VibeChatMessage[];
  allPeople: VibePublicProfile[];
  friends: VibePublicProfile[];
  focusRequest?: LiveFocusRequest | null;
  onClearFocusRequest?: () => void;
  leakProtectionEnabled: boolean;
  isDataSaverActive?: boolean;
  dataSaverMode?: 'auto' | 'on' | 'off';
  onChangeDataSaverMode?: (mode: 'auto' | 'on' | 'off') => void;
  networkLabel?: string;
  specialTodayActive?: boolean;
  onToggleSpecialToday?: (active: boolean) => Promise<void> | void;
  onReportLeak: (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => Promise<void>;
  onDismissStarterIds?: (ids: string[]) => void;
  onRequireAuth: (mode?: 'login' | 'register') => void;
  onNotify: (message: string) => void;
}

export function MessagesHubView({
  user,
  authMember,
  isAdmin = false,
  getAuthToken,
  initialSubTab = 'messenger',
  dmTargetRequest = null,
  liveSessions,
  videoRooms,
  endedVideoRooms = [],
  directCalls,
  chatMessages,
  allPeople,
  friends,
  focusRequest = null,
  onClearFocusRequest,
  leakProtectionEnabled,
  isDataSaverActive = false,
  dataSaverMode,
  onChangeDataSaverMode,
  networkLabel,
  specialTodayActive = false,
  onToggleSpecialToday,
  onReportLeak,
  onDismissStarterIds,
  onRequireAuth,
  onNotify,
}: MessagesHubViewProps) {
  const actorUid = user?.uid || authMember?.uid || null;
  const isVerifiedCloudUser = isVerifiedFirebaseUser(user);
  const [subTab, setSubTab] = useState<MessagesSubTab>(initialSubTab);

  // Private Messenger DMs state (durable Firestore dm_threads + legacy fallback)
  const [fsThreads, setFsThreads] = useState<VibeDirectMessageThread[]>([]);
  const [fsMessagesMap, setFsMessagesMap] = useState<Record<string, VibeDirectMessage[]>>({});
  const [serverThreads, setServerThreads] = useState<VibeDirectMessageThread[]>([]);
  const [serverMessagesMap, setServerMessagesMap] = useState<Record<string, VibeDirectMessage[]>>({});
  const [starterMessagesMap, setStarterMessagesMap] =
    useState<Record<string, VibeDirectMessage[]>>(STARTER_DM_MESSAGES);
  const [activeThreadId, setActiveThreadId] = useState<string>(STARTER_DM_THREADS[0].id);
  const [dmInput, setDmInput] = useState('');
  const [isSendingDm, setIsSendingDm] = useState(false);
  const migratedUidsRef = useRef<Set<string>>(new Set());
  const fsThreadsRef = useRef<VibeDirectMessageThread[]>([]);
  fsThreadsRef.current = fsThreads;

  // New DM / Group Chat Picker modal
  const [isNewChatOpen, setIsNewChatOpen] = useState(false);
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>([]);
  const [customGroupTitle, setCustomGroupTitle] = useState('');

  // Local focus override for launching 1-on-1 call directly from a DM thread
  const [internalLiveFocus, setInternalLiveFocus] = useState<LiveFocusRequest | null>(focusRequest);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (focusRequest) {
      setInternalLiveFocus(focusRequest);
      if (focusRequest.mode === 'streams') setSubTab('live');
      else if (focusRequest.mode === 'calls') setSubTab('calls');
      else setSubTab('rooms');
    }
  }, [focusRequest]);

  const loadDms = async (isCancelled?: () => boolean) => {
    if (!actorUid) {
      setServerThreads([]);
      setServerMessagesMap({});
      return;
    }
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/direct-messages'), {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok || isCancelled?.()) return;
      const data = (await res.json()) as {
        threads?: VibeDirectMessageThread[];
        messagesByThread?: Record<string, VibeDirectMessage[]>;
      };
      if (isCancelled?.()) return;
      if (Array.isArray(data.threads)) setServerThreads(data.threads);
      if (data.messagesByThread) setServerMessagesMap(data.messagesByThread);
    } catch {
      // Keep starter DMs
    }
  };

  useEffect(() => {
    let cancelled = false;
    void loadDms(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [actorUid]);

  // Real-time durable Firestore DM threads subscription & one-time legacy DM migration
  useEffect(() => {
    if (!isVerifiedCloudUser || !user) {
      setFsThreads([]);
      setFsMessagesMap({});
      return;
    }

    const unsub = subscribeDmThreads(user.uid, (threads) => {
      setFsThreads(threads);
    });

    if (!migratedUidsRef.current.has(user.uid)) {
      migratedUidsRef.current.add(user.uid);
      (async () => {
        try {
          const token = await getAuthToken();
          if (!token) return;
          const res = await fetch(apiUrl('/api/direct-messages/migration-bundle'), {
            credentials: 'include',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) return;
          const bundle = (await res.json()) as {
            threads?: VibeDirectMessageThread[];
            messagesByThread?: Record<string, VibeDirectMessage[]>;
          };
          if (Array.isArray(bundle.threads) && bundle.threads.length > 0) {
            await migrateLegacyDmThreadsToFirestore(
              user,
              bundle.threads,
              bundle.messagesByThread || {}
            );
          }
        } catch {
          // Best-effort non-blocking migration
        }
      })();
    }

    return () => unsub();
  }, [isVerifiedCloudUser, user?.uid]);

  // Auto-open or create thread when user clicks "Message" from Friends or Marketplace
  useEffect(() => {
    if (!dmTargetRequest) return;
    setSubTab('messenger');
    const target = dmTargetRequest.person;
    if (!actorUid) {
      onRequireAuth();
      return;
    }

    (async () => {
      try {
        if (isVerifiedCloudUser && user) {
          const thread = await createOrFindDmThreadInFirestore(user, {
            targetIds: [target.uid],
            targetNames: [target.displayName],
            title: target.displayName,
            isGroup: false,
            existingThreads: fsThreadsRef.current,
          });
          if (thread) {
            setActiveThreadId(thread.id);
            return;
          }
        }

        const token = await getAuthToken();
        const res = await fetch(apiUrl('/api/direct-messages/threads'), {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            participantIds: [target.uid],
            participantNames: [target.displayName],
            title: target.displayName,
            isGroup: false,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { thread?: VibeDirectMessageThread };
          if (data.thread) {
            setServerThreads((prev) => {
              const filtered = prev.filter((t) => t.id !== data.thread!.id);
              return [data.thread!, ...filtered];
            });
            setActiveThreadId(data.thread.id);
          }
        }
      } catch {
        onNotify(`Ready to message ${target.displayName}.`);
      }
    })();
  }, [dmTargetRequest?.key]);

  const allThreads = useMemo(() => {
    const merged: VibeDirectMessageThread[] = [];
    const seen = new Set<string>();
    for (const ft of fsThreads) {
      if (!seen.has(ft.id)) {
        seen.add(ft.id);
        merged.push(ft);
      }
    }
    for (const st of serverThreads) {
      if (!seen.has(st.id)) {
        seen.add(st.id);
        merged.push(st);
      }
    }
    for (const starter of STARTER_DM_THREADS) {
      if (!seen.has(starter.id)) {
        seen.add(starter.id);
        merged.push(starter);
      }
    }
    return merged;
  }, [fsThreads, serverThreads]);

  const activeThread = useMemo(
    () => allThreads.find((t) => t.id === activeThreadId) || allThreads[0] || null,
    [allThreads, activeThreadId]
  );

  const isActiveFirestoreThread = Boolean(
    activeThread && fsThreads.some((t) => t.id === activeThread.id)
  );

  useEffect(() => {
    if (!isVerifiedCloudUser || !user || !activeThread || !isActiveFirestoreThread) return;
    const threadId = activeThread.id;
    const unsub = subscribeDmThreadMessages(threadId, user.uid, (msgs) => {
      setFsMessagesMap((prev) => ({
        ...prev,
        [threadId]: msgs,
      }));
    });
    return () => unsub();
  }, [isVerifiedCloudUser, user?.uid, activeThread?.id, isActiveFirestoreThread]);

  const activeMessages = useMemo(() => {
    if (!activeThread) return [];
    if (activeThread.id.startsWith('starter_')) {
      return starterMessagesMap[activeThread.id] || [];
    }
    if (isActiveFirestoreThread) {
      return fsMessagesMap[activeThread.id] || [];
    }
    return serverMessagesMap[activeThread.id] || [];
  }, [activeThread, isActiveFirestoreThread, starterMessagesMap, fsMessagesMap, serverMessagesMap]);

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    const text = dmInput.trim().slice(0, VIBE_LIMITS.DM_TEXT_MAX);
    if (!text) return;

    if (activeThread.id.startsWith('starter_')) {
      const msg: VibeDirectMessage = {
        id: `local_dmsg_${Date.now()}`,
        threadId: activeThread.id,
        senderId: actorUid,
        senderName: user?.displayName || authMember?.displayName || 'Member',
        senderInitials: authMember?.initials || 'VB',
        text,
        createdAtMs: Date.now(),
      };
      setStarterMessagesMap((prev) => ({
        ...prev,
        [activeThread.id]: [...(prev[activeThread.id] || []), msg],
      }));
      setDmInput('');
      return;
    }

    setIsSendingDm(true);
    try {
      if (isVerifiedCloudUser && user && isActiveFirestoreThread) {
        const sent = await sendDmMessageInFirestore(user, activeThread, text);
        if (sent) {
          setDmInput('');
        }
        return;
      }

      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/direct-messages'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          threadId: activeThread.id,
          text,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          message: VibeDirectMessage;
          thread: VibeDirectMessageThread;
        };
        setServerMessagesMap((prev) => ({
          ...prev,
          [activeThread.id]: [...(prev[activeThread.id] || []), data.message],
        }));
        setServerThreads((prev) =>
          prev.map((t) => (t.id === data.thread.id ? data.thread : t))
        );
        setDmInput('');
      }
    } finally {
      setIsSendingDm(false);
    }
  };

  const handleCreateChatThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    if (selectedRecipientIds.length === 0) return;
    const selectedPeople = allPeople.filter((p) => selectedRecipientIds.includes(p.uid));
    const isGroup = selectedPeople.length > 1;
    const title =
      customGroupTitle.trim() ||
      selectedPeople.map((p) => p.displayName).join(', ');

    try {
      if (isVerifiedCloudUser && user) {
        const thread = await createOrFindDmThreadInFirestore(user, {
          targetIds: selectedRecipientIds,
          targetNames: selectedPeople.map((p) => p.displayName),
          title,
          isGroup,
          existingThreads: fsThreads,
        });
        if (thread) {
          setActiveThreadId(thread.id);
          setIsNewChatOpen(false);
          setSelectedRecipientIds([]);
          setCustomGroupTitle('');
          return;
        }
      }

      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/direct-messages/threads'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          participantIds: selectedRecipientIds,
          participantNames: selectedPeople.map((p) => p.displayName),
          title,
          isGroup,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        thread?: VibeDirectMessageThread;
        error?: string;
      } | null;
      if (!res.ok || !data?.thread) {
        onNotify(data?.error || 'Could not start chat.');
        return;
      }
      setServerThreads((prev) => [
        data.thread!,
        ...prev.filter((t) => t.id !== data.thread!.id),
      ]);
      setActiveThreadId(data.thread.id);
      setIsNewChatOpen(false);
      setSelectedRecipientIds([]);
      setCustomGroupTitle('');
    } catch {
      onNotify('Network error creating chat.');
    }
  };

  const handleDeleteActiveThread = async () => {
    if (!activeThread || !user || !isVerifiedCloudUser || !isActiveFirestoreThread) return;
    const threadId = activeThread.id;
    await deleteDmThreadAndHistory(threadId, user.uid);
    setFsThreads((prev) => prev.filter((t) => t.id !== threadId));
    setFsMessagesMap((prev) => {
      const next = { ...prev };
      delete next[threadId];
      return next;
    });
    setActiveThreadId(STARTER_DM_THREADS[0].id);
    onNotify('Conversation deleted.');
  };

  const liveLoungeSubTab: LiveSubTab =
    subTab === 'live' ? 'streams' : subTab === 'calls' ? 'calls' : 'rooms';

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSubTab('messenger')}
          className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'messenger'
              ? 'bg-[#F5C542] text-[#070E1A]'
              : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
          }`}
        >
          <MessageCircle className="w-4 h-4" />
          <span>Messenger</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInternalLiveFocus(null);
            setSubTab('rooms');
          }}
          className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'rooms'
              ? 'bg-[#F5C542] text-[#070E1A]'
              : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
          }`}
        >
          <Video className="w-4 h-4" />
          <span>Group Video Rooms</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInternalLiveFocus(null);
            setSubTab('calls');
          }}
          className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'calls'
              ? 'bg-[#10B981] text-[#070E1A]'
              : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
          }`}
        >
          <Phone className="w-4 h-4" />
          <span>Private Video Calls ({directCalls.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInternalLiveFocus(null);
            setSubTab('live');
          }}
          className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'live'
              ? 'bg-[#F5C542] text-[#070E1A]'
              : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
          }`}
        >
          <Radio className="w-4 h-4" />
          <span>Live ({liveSessions.length})</span>
        </button>
      </div>

      {/* Messenger 1-on-1 DMs & Group Chats */}
      {subTab === 'messenger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Threads Sidebar */}
          <div className="lg:col-span-4 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-base text-[#F4F6FB]">
                Inbox
              </h2>
              <button
                type="button"
                onClick={() => {
                  if (!actorUid) {
                    onRequireAuth();
                    return;
                  }
                  setIsNewChatOpen(true);
                }}
                className="min-h-[36px] px-3 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Chat</span>
              </button>
            </div>

            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {allThreads.map((thread) => {
                const isSelected = activeThread?.id === thread.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => setActiveThreadId(thread.id)}
                    className={`w-full text-left rounded-xl p-3 border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#172A46] border-[#F5C542]'
                        : 'bg-[#13223A] border-[#1E3252] hover:border-[#F5C542]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-[#F4F6FB] truncate flex items-center gap-1.5">
                        {thread.isGroup && <Users className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />}
                        {thread.title}
                      </span>
                      <span className="text-[10px] text-[#93A6C4] shrink-0">
                        {formatRelativeTime(thread.lastMessageAtMs)}
                      </span>
                    </div>
                    <p className="text-xs text-[#93A6C4] truncate mt-1">
                      {thread.lastMessageText}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Conversation Panel */}
          <div className="lg:col-span-8 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 flex flex-col min-h-[480px]">
            {activeThread ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E3252]">
                  <div>
                    <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                      {activeThread.title}
                    </h3>
                    <p className="text-xs text-[#93A6C4]">
                      {activeThread.isGroup
                        ? `Group chat · ${activeThread.participantNames.join(', ')}`
                        : 'Private 1-on-1 message'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInternalLiveFocus({ mode: 'calls' });
                        setSubTab('calls');
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-[#10B981]/15 border border-[#10B981]/45 text-[#34D399] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Private Video Call</span>
                    </button>
                    {isActiveFirestoreThread &&
                      (activeThread.createdBy === user?.uid || isAdmin) && (
                        <button
                          type="button"
                          onClick={handleDeleteActiveThread}
                          aria-label="Delete conversation"
                          title="Delete conversation"
                          className="min-h-[38px] px-3 rounded-xl bg-[#F43F5E]/10 border border-[#F43F5E]/35 text-[#FDA4AF] hover:bg-[#F43F5E]/20 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto py-4 space-y-3 max-h-[360px] pr-1">
                  {activeMessages.length === 0 ? (
                    <p className="text-xs text-[#93A6C4] text-center py-8">
                      Say hello to start your conversation!
                    </p>
                  ) : (
                    activeMessages.map((msg) => {
                      const isMine = msg.senderId === actorUid;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1 ${
                              isMine
                                ? 'bg-[#F5C542] text-[#070E1A]'
                                : 'bg-[#13223A] border border-[#1E3252] text-[#F4F6FB]'
                            }`}
                          >
                            {!isMine && (
                              <div className="text-[11px] font-bold text-[#F5C542]">
                                {msg.senderName}
                              </div>
                            )}
                            <p className="break-words leading-snug">{msg.text}</p>
                            <div
                              className={`text-[10px] ${
                                isMine ? 'text-[#070E1A]/75' : 'text-[#93A6C4]'
                              }`}
                            >
                              {formatRelativeTime(msg.createdAtMs)}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={handleSendDm} className="flex gap-2 pt-3 border-t border-[#1E3252]">
                  <input
                    type="text"
                    value={dmInput}
                    onChange={(e) => setDmInput(e.target.value)}
                    maxLength={VIBE_LIMITS.DM_TEXT_MAX}
                    placeholder={
                      actorUid
                        ? `Message ${activeThread.title}...`
                        : 'Log in to send private messages...'
                    }
                    className="flex-1 min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] placeholder-[#93A6C4] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSendingDm || !dmInput.trim()}
                    className="min-h-[44px] px-4 rounded-xl bg-[#F5C542] text-[#070E1A] font-bold text-sm inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Send</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-[#93A6C4]">
                Select or start a conversation.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Group Video Rooms, Private 1-on-1 Video Calls & Live Broadcasts */}
      {(subTab === 'rooms' || subTab === 'calls' || subTab === 'live') && (
        <LiveLoungeView
          key={liveLoungeSubTab}
          user={user}
          authMember={authMember}
          isAdmin={isAdmin}
          getAuthToken={getAuthToken}
          messages={chatMessages}
          liveSessions={liveSessions}
          videoRooms={videoRooms}
          endedVideoRooms={endedVideoRooms}
          directCalls={directCalls}
          friends={friends}
          directoryProfiles={allPeople}
          focusRequest={internalLiveFocus || { mode: liveLoungeSubTab }}
          onClearFocusRequest={onClearFocusRequest}
          leakProtectionEnabled={leakProtectionEnabled}
          isDataSaverActive={isDataSaverActive}
          dataSaverMode={dataSaverMode}
          onChangeDataSaverMode={onChangeDataSaverMode}
          networkLabel={networkLabel}
          specialTodayActive={specialTodayActive}
          onToggleSpecialToday={onToggleSpecialToday}
          onReportLeak={onReportLeak}
          onDismissStarterIds={onDismissStarterIds}
          onRequireAuth={onRequireAuth}
          onNotify={onNotify}
        />
      )}

      {/* New Private or Group Chat Modal */}
      {isNewChatOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsNewChatOpen(false)}
        >
          <form
            onSubmit={handleCreateChatThread}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                New Message or Group Chat
              </h3>
              <button
                type="button"
                onClick={() => setIsNewChatOpen(false)}
                aria-label="Close modal"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedRecipientIds.length > 1 && (
              <input
                type="text"
                value={customGroupTitle}
                onChange={(e) => setCustomGroupTitle(e.target.value)}
                placeholder="Group chat name (optional)"
                className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
              />
            )}

            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {allPeople
                .filter((p) => p.uid !== actorUid)
                .map((person) => {
                  const checked = selectedRecipientIds.includes(person.uid);
                  return (
                    <button
                      key={person.uid}
                      type="button"
                      onClick={() =>
                        setSelectedRecipientIds((prev) =>
                          checked
                            ? prev.filter((id) => id !== person.uid)
                            : [...prev, person.uid]
                        )
                      }
                      className={`w-full text-left rounded-xl p-2.5 border flex items-center justify-between gap-2 cursor-pointer ${
                        checked
                          ? 'bg-[#172A46] border-[#F5C542]'
                          : 'bg-[#13223A] border-[#1E3252]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#070E1A] text-[#F5C542] text-xs font-bold flex items-center justify-center">
                          {person.initials}
                        </div>
                        <span className="text-sm font-medium text-[#F4F6FB]">
                          {person.displayName}
                        </span>
                      </div>
                      <span className="text-xs font-bold text-[#F5C542]">
                        {checked ? 'Selected ✓' : 'Select'}
                      </span>
                    </button>
                  );
                })}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsNewChatOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-[#1E3252] text-sm font-semibold text-[#93A6C4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={selectedRecipientIds.length === 0}
                className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold disabled:opacity-40 cursor-pointer"
              >
                Start Chat
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
