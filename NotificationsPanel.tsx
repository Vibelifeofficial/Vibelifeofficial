import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Calendar,
  CheckCheck,
  Hand,
  Heart,
  HeartHandshake,
  MessageSquare,
  Radio,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  formatRelativeTime,
  type VibeNotification,
  type VibeTab,
} from '../types/vibe';

interface NotificationsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: VibeNotification[];
  onMarkRead: (notif: VibeNotification) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onDelete: (notif: VibeNotification) => Promise<void>;
  onNavigateTab: (tab: VibeTab) => void;
  onSelectNotification?: (notif: VibeNotification) => void;
  browserAlertsEnabled: boolean;
  onToggleBrowserAlerts: () => Promise<void>;
}

function getNotificationTargetTab(notif: VibeNotification): VibeTab {
  switch (notif.targetCollection) {
    case 'homecells':
      return 'bible';
    case 'pages':
      return 'friends';
    case 'chat_messages':
    case 'live_sessions':
    case 'video_rooms':
      return 'messages';
    case 'friendships':
      return 'friends';
    case 'posts':
    case 'statuses':
    default:
      return 'home';
  }
}

function NotificationBadge({ notif }: { notif: VibeNotification }) {
  if (notif.reactionEmoji) {
    return (
      <div className="w-9 h-9 rounded-full bg-[#101420] border border-[#21293e] flex items-center justify-center text-base shrink-0">
        {notif.reactionEmoji}
      </div>
    );
  }
  switch (notif.type) {
    case 'like':
      return (
        <div className="w-9 h-9 rounded-full bg-[#f5c542]/15 border border-[#f5c542]/40 flex items-center justify-center text-[#f5c542] shrink-0">
          <Heart className="w-4 h-4 fill-current" />
        </div>
      );
    case 'comment':
    case 'reply':
      return (
        <div className="w-9 h-9 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center text-[#00d2ff] shrink-0">
          <MessageSquare className="w-4 h-4" />
        </div>
      );
    case 'follow':
      return (
        <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
          <Users className="w-4 h-4" />
        </div>
      );
    case 'friend_request':
    case 'friend_accept':
      return (
        <div className="w-9 h-9 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center text-[#00d2ff] shrink-0">
          <UserPlus className="w-4 h-4" />
        </div>
      );
    case 'live_started':
      return (
        <div className="w-9 h-9 rounded-full bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
          <Radio className="w-4 h-4" />
        </div>
      );
    case 'stage_request':
    case 'stage_approved':
      return (
        <div className="w-9 h-9 rounded-full bg-[#f5c542]/15 border border-[#f5c542]/40 flex items-center justify-center text-[#f5c542] shrink-0">
          <Hand className="w-4 h-4" />
        </div>
      );
    case 'video_call':
      return (
        <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
          <Video className="w-4 h-4" />
        </div>
      );
    case 'homecell_invite':
    case 'homecell_approved':
      return (
        <div className="w-9 h-9 rounded-full bg-[#f5c542]/15 border border-[#f5c542]/40 flex items-center justify-center text-[#f5c542] shrink-0">
          <HeartHandshake className="w-4 h-4" />
        </div>
      );
    case 'homecell_meeting':
    case 'homecell_announcement':
      return (
        <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
          <Calendar className="w-4 h-4" />
        </div>
      );
    case 'homecell_live':
      return (
        <div className="w-9 h-9 rounded-full bg-red-500/15 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
          <Radio className="w-4 h-4" />
        </div>
      );
    case 'homecell_discussion':
    case 'homecell_prayer_reply':
      return (
        <div className="w-9 h-9 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center text-[#00d2ff] shrink-0">
          <MessageSquare className="w-4 h-4" />
        </div>
      );
    case 'new_post':
    default:
      return (
        <div className="w-9 h-9 rounded-full bg-[#f5c542]/15 border border-[#f5c542]/40 flex items-center justify-center text-[#f5c542] shrink-0">
          <Sparkles className="w-4 h-4" />
        </div>
      );
  }
}

export function NotificationsPanel({
  isOpen,
  onClose,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onNavigateTab,
  onSelectNotification,
  browserAlertsEnabled,
  onToggleBrowserAlerts,
}: NotificationsPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [supportsBrowserNotif] = useState(
    () => typeof window !== 'undefined' && 'Notification' in window
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-end p-3 sm:p-5 pt-16 sm:pt-20"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Notifications"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#0D1829] border border-[#1E3252] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
      >
        <div className="p-4 border-b border-[#1E3252] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#F5C542]" />
            <h2 className="font-display font-bold text-sm text-[#F4F6FB]">
              Notifications
            </h2>
            <span className="text-xs font-mono-tabular text-[#93A6C4]">
              {unreadCount > 0 ? `${unreadCount} unread` : `${notifications.length} total`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-medium text-[#F5C542] inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="min-w-[34px] min-h-[34px] rounded-lg text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {supportsBrowserNotif && (
          <div className="px-4 py-2.5 bg-[#13223A]/70 border-b border-[#1E3252] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#C7D4EA]">
              <BellRing className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />
              <span>
                {browserAlertsEnabled
                  ? 'Browser alerts enabled for live posts & reactions'
                  : 'Turn on device alerts for reactions & new posts'}
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleBrowserAlerts}
              className={`min-h-[30px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                browserAlertsEnabled
                  ? 'bg-[#10B981]/15 border border-[#10B981]/40 text-emerald-300'
                  : 'bg-[#F5C542] text-[#070E1A]'
              }`}
            >
              {browserAlertsEnabled ? 'Enabled' : 'Enable Alerts'}
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {notifications.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <Bell className="w-7 h-7 text-[#71809e] mx-auto" />
              <p className="text-sm font-medium text-[#c7d0e2]">No notifications yet</p>
              <p className="text-xs text-[#93a0ba] leading-relaxed">
                When someone reacts, likes, comments, replies, follows your page, or sends a friend request, it appears right here.
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                className={`p-3 rounded-xl border transition-colors flex items-start justify-between gap-2.5 ${
                  notif.read
                    ? 'bg-[#161c2c]/60 border-[#21293e]'
                    : 'bg-[#131e33] border-[#00d2ff]/50'
                }`}
              >
                <button
                  type="button"
                  onClick={async () => {
                    if (!notif.read) {
                      await onMarkRead(notif);
                    }
                    onClose();
                    if (onSelectNotification) {
                      onSelectNotification(notif);
                    } else {
                      onNavigateTab(getNotificationTargetTab(notif));
                    }
                  }}
                  className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <NotificationBadge notif={notif} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs sm:text-sm text-[#e6ebf5] leading-snug break-words">
                      <span className="font-semibold text-[#f4f6fb]">
                        {notif.actorName}
                      </span>{' '}
                      {notif.message}
                    </p>
                    <div className="text-[11px] text-[#93a0ba] flex items-center gap-1.5">
                      <span>{formatRelativeTime(notif.createdAtMs)}</span>
                      {!notif.read && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#00d2ff] font-semibold">New</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(notif)}
                  aria-label="Remove notification"
                  className="min-w-[30px] min-h-[30px] rounded-lg text-[#71809e] hover:text-red-300 hover:bg-[#101420] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
