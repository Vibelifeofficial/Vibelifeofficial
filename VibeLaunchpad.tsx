import React from 'react';
import {
  Bell,
  Clapperboard,
  Home,
  MessageCircle,
  ShoppingBag,
  User as UserIcon,
  Users,
} from 'lucide-react';
import type { VibeTab } from '../types/vibe';

interface VibeLaunchpadProps {
  activeTab: VibeTab;
  unreadNotificationsCount: number;
  onSelectTab: (tab: VibeTab) => void;
  onOpenExplore: () => void;
  onOpenNotifications: () => void;
}

const LAUNCHPAD_TILES: Array<{
  id: VibeTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'vibes', label: 'Vibes', Icon: Clapperboard },
  { id: 'friends', label: 'Friends', Icon: Users },
  { id: 'messages', label: 'Messages', Icon: MessageCircle },
  { id: 'market', label: 'Market', Icon: ShoppingBag },
  { id: 'profile', label: 'Profile', Icon: UserIcon },
];

export function VibeLaunchpad({
  activeTab,
  unreadNotificationsCount,
  onSelectTab,
  onOpenExplore,
  onOpenNotifications,
}: VibeLaunchpadProps) {
  return (
    <section
      aria-label="VibeLife Navigation Hub"
      className="bg-[#0D1829] border border-[#1E3252] rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-[#F5C542]">
            VibeLife
          </h1>
          <p className="text-sm text-[#C7D4EA]">
            Your Life. Your Voice. Your Community.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={
            unreadNotificationsCount > 0
              ? `Notifications (${unreadNotificationsCount} unread)`
              : 'Notifications'
          }
          className="relative min-w-[44px] min-h-[44px] rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-[#F4F6FB] flex items-center justify-center transition-colors cursor-pointer"
        >
          <Bell className="w-5 h-5" />
          {unreadNotificationsCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-[#F5C542] text-[#070E1A] text-[10px] font-bold font-mono-tabular flex items-center justify-center">
              {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
            </span>
          )}
        </button>
      </div>

      {/* 6 Main Sections 2x3 Grid */}
      <div className="grid grid-cols-3 gap-3">
        {LAUNCHPAD_TILES.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-pressed={isActive}
              className={`min-h-[82px] sm:min-h-[90px] rounded-2xl p-3 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer border ${
                isActive
                  ? 'bg-[#172A46] border-[#F5C542] shadow-md'
                  : 'bg-[#13223A] border-[#1E3252] hover:border-[#F5C542]/60 hover:bg-[#172A46]'
              }`}
            >
              <Icon className="w-6 h-6 text-[#F5C542]" />
              <span className="text-xs sm:text-sm font-semibold text-[#F4F6FB]">
                {label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Discover VibeLife Explore Card */}
      <div className="bg-[#13223A] border border-[#1E3252] rounded-2xl p-4 sm:p-5 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display font-bold text-lg text-[#F4F6FB]">
            Discover VibeLife
          </h2>
          <button
            type="button"
            onClick={onOpenExplore}
            className="min-h-[38px] px-4 rounded-xl bg-[#10B981]/20 border border-[#10B981]/50 hover:bg-[#10B981] hover:text-[#070E1A] text-[#34D399] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Explore
          </button>
        </div>
        <p className="text-sm text-[#C7D4EA] leading-relaxed">
          Discover posts, people, trending videos and communities.
        </p>
      </div>
    </section>
  );
}
