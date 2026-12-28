import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { SmilePlus } from 'lucide-react';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import {
  subscribeTargetReactions,
  toggleTargetReaction,
  type ReactionTargetCollection,
} from '../lib/vibeStore';
import {
  REACTION_OPTIONS,
  type ReactionSummary,
  type ReactionType,
} from '../types/vibe';

interface ReactionBarProps {
  user: User | null;
  targetCollection: ReactionTargetCollection;
  targetId: string;
  parentId?: string;
  recipientId?: string;
  targetLabel?: string;
  compact?: boolean;
  align?: 'left' | 'right';
  quickReactionIds?: ReactionType[];
  showTotalSummary?: boolean;
  onRequireAuth?: () => void;
  onLocalReaction?: (emoji: string, targetCollection: ReactionTargetCollection) => void;
  onError?: (message: string) => void;
}

const EMPTY_SUMMARY: ReactionSummary = {
  counts: {},
  userReaction: null,
  total: 0,
};

// Session-scoped store so starter_* items preserve reactions per targetId across feed & status strip.
const starterReactionStore = new Map<string, ReactionSummary>([
  [
    'posts:starter_post_1',
    {
      counts: { like: 12, love: 8, care: 5 },
      userReaction: null,
      total: 25,
    },
  ],
  [
    'posts:starter_post_2',
    {
      counts: { love: 14, like: 19, laugh: 7, wow: 4 },
      userReaction: null,
      total: 44,
    },
  ],
  [
    'statuses:starter_status_1',
    {
      counts: { like: 5, love: 4, care: 2 },
      userReaction: null,
      total: 11,
    },
  ],
  [
    'statuses:starter_status_2',
    {
      counts: { love: 6, laugh: 2 },
      userReaction: null,
      total: 8,
    },
  ],
  [
    'statuses:starter_status_3',
    {
      counts: { like: 4, love: 3 },
      userReaction: null,
      total: 7,
    },
  ],
]);
const starterListeners = new Map<string, Set<(s: ReactionSummary) => void>>();

function getStarterSummary(key: string): ReactionSummary {
  return starterReactionStore.get(key) ?? EMPTY_SUMMARY;
}

function applyOptimisticReaction(
  prev: ReactionSummary,
  reactionId: ReactionType
): ReactionSummary {
  const nextCounts = { ...prev.counts };
  if (prev.userReaction === reactionId) {
    nextCounts[reactionId] = Math.max(0, (nextCounts[reactionId] || 1) - 1);
    if (nextCounts[reactionId] === 0) delete nextCounts[reactionId];
    return {
      counts: nextCounts,
      userReaction: null,
      total: Math.max(0, prev.total - 1),
    };
  }

  if (prev.userReaction) {
    nextCounts[prev.userReaction] = Math.max(
      0,
      (nextCounts[prev.userReaction] || 1) - 1
    );
    if (nextCounts[prev.userReaction] === 0) delete nextCounts[prev.userReaction];
  }
  nextCounts[reactionId] = (nextCounts[reactionId] || 0) + 1;
  return {
    counts: nextCounts,
    userReaction: reactionId,
    total: prev.userReaction ? prev.total : prev.total + 1,
  };
}

function updateStarterSummary(key: string, reactionId: ReactionType): void {
  const prev = getStarterSummary(key);
  const next = applyOptimisticReaction(prev, reactionId);
  starterReactionStore.set(key, next);
  starterListeners.get(key)?.forEach((cb) => cb(next));
}

function isLocalReactionTarget(targetId: string): boolean {
  return (
    !targetId ||
    targetId.startsWith('starter_') ||
    targetId.startsWith('device_') ||
    targetId.startsWith('local_') ||
    targetId.startsWith('guest_') ||
    targetId.startsWith('room_')
  );
}

export function useTargetReactions(
  targetCollection: ReactionTargetCollection,
  targetId: string,
  userId: string | null,
  parentId?: string
): ReactionSummary {
  const isLocalOnly = isLocalReactionTarget(targetId);
  const starterKey = `${targetCollection}:${targetId}`;
  const [summary, setSummary] = useState<ReactionSummary>(() =>
    isLocalOnly ? getStarterSummary(starterKey) : EMPTY_SUMMARY
  );

  useEffect(() => {
    if (isLocalOnly) {
      setSummary(getStarterSummary(starterKey));
      let listeners = starterListeners.get(starterKey);
      if (!listeners) {
        listeners = new Set();
        starterListeners.set(starterKey, listeners);
      }
      listeners.add(setSummary);
      return () => {
        listeners?.delete(setSummary);
      };
    }

    if (!userId) {
      setSummary(EMPTY_SUMMARY);
      return;
    }

    const unsub = subscribeTargetReactions(
      targetCollection,
      targetId,
      userId,
      setSummary,
      parentId
    );
    return () => unsub();
  }, [isLocalOnly, starterKey, targetCollection, targetId, userId, parentId]);

  return summary;
}

export function ReactionBar({
  user,
  targetCollection,
  targetId,
  parentId,
  recipientId,
  targetLabel,
  compact = false,
  align = 'left',
  quickReactionIds,
  showTotalSummary = false,
  onRequireAuth,
  onLocalReaction,
  onError,
}: ReactionBarProps) {
  const isStarter = isLocalReactionTarget(targetId);
  const starterKey = `${targetCollection}:${targetId}`;
  const verifiedUid = isVerifiedFirebaseUser(user) ? user.uid : null;
  const liveSummary = useTargetReactions(targetCollection, targetId, verifiedUid, parentId);
  const [optimisticSummary, setOptimisticSummary] = useState<ReactionSummary | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const summary = optimisticSummary ?? liveSummary;

  useEffect(() => {
    setIsPickerOpen(false);
    setOptimisticSummary(null);
  }, [targetId, targetCollection]);

  useEffect(() => {
    setOptimisticSummary(null);
  }, [liveSummary]);

  useEffect(() => {
    if (!isPickerOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsPickerOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isPickerOpen]);

  const handleReact = async (reactionId: ReactionType) => {
    setIsPickerOpen(false);
    const chosen = REACTION_OPTIONS.find((opt) => opt.id === reactionId);
    const isRemoving = summary.userReaction === reactionId;

    if (isStarter) {
      updateStarterSummary(starterKey, reactionId);
      if (!isRemoving && chosen) {
        onLocalReaction?.(chosen.emoji, targetCollection);
      }
      return;
    }

    if (!user) {
      onRequireAuth?.();
      return;
    }

    if (!isVerifiedFirebaseUser(user)) {
      onError?.('Please verify your email address before reacting to posts.');
      return;
    }

    const previousUserReaction = summary.userReaction;
    setOptimisticSummary(applyOptimisticReaction(summary, reactionId));

    try {
      await toggleTargetReaction(
        targetCollection,
        targetId,
        user.uid,
        reactionId,
        previousUserReaction,
        {
          recipientId,
          actorUser: user,
          targetLabel,
          parentId,
        }
      );
    } catch {
      setOptimisticSummary(null);
      onError?.('Could not update your reaction right now. Please try again.');
    }
  };

  const quickSet = useMemo(() => new Set(quickReactionIds ?? []), [quickReactionIds]);
  const quickOptions = useMemo(
    () =>
      (quickReactionIds ?? [])
        .map((id) => REACTION_OPTIONS.find((opt) => opt.id === id))
        .filter((opt): opt is NonNullable<typeof opt> => Boolean(opt)),
    [quickReactionIds]
  );

  const extraActiveReactions = useMemo(
    () =>
      REACTION_OPTIONS.filter(
        (opt) => !quickSet.has(opt.id) && (summary.counts[opt.id] || 0) > 0
      ).sort((a, b) => (summary.counts[b.id] || 0) - (summary.counts[a.id] || 0)),
    [quickSet, summary.counts]
  );

  const selectedOption = summary.userReaction
    ? REACTION_OPTIONS.find((opt) => opt.id === summary.userReaction) ?? null
    : null;

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label="Social reactions"
      className={`relative flex flex-wrap items-center gap-1.5 ${
        align === 'right' ? 'justify-end' : ''
      }`}
    >
      {quickOptions.map((opt) => {
        const count = summary.counts[opt.id] || 0;
        const isSelected = summary.userReaction === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => handleReact(opt.id)}
            aria-pressed={isSelected}
            title={opt.label}
            aria-label={`${opt.label} reaction (${count})`}
            className={`${
              compact ? 'min-h-[38px] px-2.5 text-xs' : 'min-h-[40px] px-3 text-xs'
            } rounded-xl border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isSelected
                ? 'bg-[#F5C542]/15 border-[#F5C542] text-[#F5C542] font-semibold'
                : 'bg-[#13223A] border-[#1E3252] text-[#c7d4ea] hover:border-[#F5C542]/60 hover:text-white'
            }`}
          >
            <span className="text-sm leading-none">{opt.emoji}</span>
            <span className={count > 0 ? 'hidden sm:inline' : ''}>{opt.label}</span>
            {count > 0 && (
              <span className="font-mono-tabular font-semibold tabular-nums">{count}</span>
            )}
          </button>
        );
      })}

      {extraActiveReactions.map((opt) => {
        const count = summary.counts[opt.id] || 0;
        const isSelected = summary.userReaction === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => handleReact(opt.id)}
            aria-pressed={isSelected}
            title={opt.label}
            aria-label={`${opt.label} reaction (${count})`}
            className={`${
              compact ? 'min-h-[38px] px-2.5 text-xs' : 'min-h-[40px] px-2.5 text-xs'
            } rounded-xl border inline-flex items-center gap-1.5 transition-colors cursor-pointer font-mono-tabular tabular-nums whitespace-nowrap shrink-0 ${
              isSelected
                ? 'bg-[#F5C542]/15 border-[#F5C542] text-[#F5C542] font-semibold'
                : 'bg-[#13223A] border-[#1E3252] text-[#c7d4ea] hover:border-[#F5C542]/60 hover:text-white'
            }`}
          >
            <span className="text-sm leading-none">{opt.emoji}</span>
            <span>{count}</span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => setIsPickerOpen((prev) => !prev)}
        aria-expanded={isPickerOpen}
        aria-label={
          selectedOption
            ? `Your reaction: ${selectedOption.label}. Open emoji picker to change`
            : 'Open emoji reaction picker'
        }
        title="Choose emoji reaction"
        className={`${
          compact ? 'min-h-[38px] px-2.5 text-xs' : 'min-h-[40px] px-3 text-xs'
        } rounded-xl border font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          selectedOption
            ? 'bg-[#F5C542]/12 border-[#F5C542]/60 text-[#f4f6fb] hover:border-[#F5C542]'
            : 'border-[#1E3252] bg-[#13223A] hover:border-[#F5C542] text-[#93A6C4] hover:text-white'
        }`}
      >
        <SmilePlus className="w-3.5 h-3.5 text-[#F5C542]" />
        <span>{selectedOption ? 'Change' : 'React'}</span>
      </button>

      {showTotalSummary && summary.total > 0 && (
        <span className="ml-1 text-xs text-[#93A6C4] font-mono-tabular tabular-nums whitespace-nowrap">
          {summary.total} {summary.total === 1 ? 'reaction' : 'reactions'}
        </span>
      )}

      {isPickerOpen && (
        <div
          role="toolbar"
          aria-label="Choose an emoji reaction"
          className={`absolute bottom-full ${
            align === 'right' ? 'right-0' : 'left-0'
          } mb-2 z-30 bg-[#0D1829] border border-[#1E3252] rounded-2xl p-2 shadow-xl min-w-[260px] max-w-[90vw]`}
        >
          <div className="flex items-center justify-between gap-3 px-1.5 pb-1.5 mb-1.5 border-b border-[#1E3252] text-[11px] text-[#93A6C4]">
            <span className="font-medium text-[#f4f6fb]">Pick a reaction</span>
            {summary.userReaction && (
              <span>Tap active emoji to remove</span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {REACTION_OPTIONS.map((opt) => {
              const count = summary.counts[opt.id] || 0;
              const isSelected = summary.userReaction === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleReact(opt.id)}
                  title={`${opt.label}${count > 0 ? ` (${count})` : ''}`}
                  aria-label={`React with ${opt.label}${count > 0 ? ` (${count})` : ''}`}
                  className={`min-w-[54px] min-h-[44px] px-1.5 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-transform hover:scale-105 cursor-pointer ${
                    isSelected
                      ? 'bg-[#F5C542]/20 ring-1 ring-[#F5C542] text-[#F5C542]'
                      : 'hover:bg-[#13223A] text-[#c7d4ea]'
                  }`}
                >
                  <span className="text-lg leading-none">{opt.emoji}</span>
                  <span className="text-[10px] leading-tight truncate max-w-full font-mono-tabular tabular-nums">
                    {count > 0 ? `${opt.label.split('-')[0]} ${count}` : opt.label.split('-')[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
