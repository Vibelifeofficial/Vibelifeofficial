import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  Clapperboard,
  Compass,
  Globe,
  HeartHandshake,
  Layers,
  Megaphone,
  MessageCircle,
  Newspaper,
  Pause,
  Phone,
  Play,
  Plus,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SkipBack,
  SkipForward,
  Smartphone,
  Sparkles,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VIBE_SOUNDS } from '../data/starterData';
import { vibeAudioEngine } from '../lib/vibeAudioEngine';
import type { MessagesSubTab } from './MessagesHubView';
import type {
  RegisteredMember,
  VibePublicProfile,
  VibeStatus,
  VibeTab,
} from '../types/vibe';
import rooftopImg from '../assets/images/flyer_rooftop_event_1795215735543.jpg';
import heroSocialImg from '../assets/images/vibelife_social_hero_1795638095311.jpg';
import videoRoomImg from '../assets/images/vibelife_video_room_1795638095790.jpg';
import mobileSocialImg from '../assets/images/vibelife_mobile_social_1795638095824.jpg';

export type CenterTopSection =
  | 'posts'
  | 'photos'
  | 'video'
  | 'communities'
  | 'bible'
  | 'trending'
  | 'saved';

interface WorkspaceLeftSidebarProps {
  activeTab: VibeTab;
  activeMessagesSubTab: MessagesSubTab;
  centerTopSection: CenterTopSection;
  bibleSection?: 'read' | 'materials' | 'trivia' | 'studies' | 'homecell';
  unreadMessagesCount: number;
  authMember: RegisteredMember | null;
  friendSuggestions: VibePublicProfile[];
  onSelectNewsfeed: () => void;
  onSelectTab: (tab: VibeTab) => void;
  onOpenBibleSection?: (section: 'read' | 'materials' | 'trivia' | 'studies' | 'homecell') => void;
  onJumpToLive: (mode: 'rooms' | 'calls' | 'streams') => void;
  onOpenVibePulse: () => void;
  onOpenFreePromo: () => void;
  onAcceptFriendSuggestion: (person: VibePublicProfile) => void;
  onDismissFriendSuggestion: (personId: string) => void;
  onOpenProfileOrAuth: () => void;
  onCloseDrawer?: () => void;
}

export const WorkspaceLeftSidebar: React.FC<WorkspaceLeftSidebarProps> = ({
  activeTab,
  activeMessagesSubTab,
  centerTopSection,
  bibleSection = 'read',
  unreadMessagesCount,
  authMember,
  friendSuggestions,
  onSelectNewsfeed,
  onSelectTab,
  onOpenBibleSection,
  onJumpToLive,
  onOpenVibePulse,
  onOpenFreePromo,
  onAcceptFriendSuggestion,
  onDismissFriendSuggestion,
  onOpenProfileOrAuth,
  onCloseDrawer,
}) => {
  const isNewsfeedActive =
    activeTab === 'home' && centerTopSection !== 'trending';
  const isMessengerActive =
    activeTab === 'messages' && activeMessagesSubTab === 'messenger';
  const isRoomsActive =
    activeTab === 'messages' && activeMessagesSubTab === 'rooms';
  const isCallsActive =
    activeTab === 'messages' && activeMessagesSubTab === 'calls';
  const isLiveActive =
    activeTab === 'messages' && activeMessagesSubTab === 'live';

  const handleNav = (fn: () => void) => {
    fn();
    onCloseDrawer?.();
  };

  const navItemClass = (active: boolean) =>
    `w-full min-h-[40px] px-3 rounded-xl text-[13px] font-medium flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
      active
        ? 'bg-[#192642] text-[#F4F6FB]'
        : 'text-[#8EA3C7] hover:bg-[#131C30] hover:text-[#F4F6FB]'
    }`;

  return (
    <div className="flex flex-col h-full bg-[#0B1220] text-[#F4F6FB]">
      {/* Top Brand Mark */}
      <div className="px-4 h-16 flex items-center justify-between gap-2 border-b border-[#1C2942] shrink-0">
        <button
          type="button"
          onClick={() => handleNav(onSelectNewsfeed)}
          className="inline-flex items-center gap-2.5 cursor-pointer group"
        >
          <span className="w-9 h-9 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
            <img
              src="/icon.svg"
              alt="VibeLife"
              className="w-6 h-6 rounded-full"
            />
          </span>
          <span className="font-display font-extrabold text-base tracking-tight text-[#F4F6FB]">
            VibeLife
          </span>
        </button>

        {onCloseDrawer && (
          <button
            type="button"
            onClick={onCloseDrawer}
            aria-label="Close navigation menu"
            className="lg:hidden min-w-[36px] min-h-[36px] rounded-xl bg-[#131C30] border border-[#1C2942] text-[#8EA3C7] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Navigation + Shortcuts + Friend Requests */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {/* Menu */}
        <div className="space-y-1">
          <div className="px-3 pb-1.5 text-[11px] font-semibold text-[#64789C]">
            Menu
          </div>

          <button
            type="button"
            onClick={() => handleNav(onSelectNewsfeed)}
            className={navItemClass(isNewsfeedActive)}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Newspaper
                className={`w-4 h-4 shrink-0 ${
                  isNewsfeedActive ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Newsfeed</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleNav(() =>
                onOpenBibleSection ? onOpenBibleSection('read') : onSelectTab('bible')
              )
            }
            className={navItemClass(activeTab === 'bible')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <BookOpen
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'bible' ? 'text-[#F5C542]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Holy Bible &amp; Study</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onSelectTab('messages'))}
            className={navItemClass(isMessengerActive)}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <MessageCircle
                className={`w-4 h-4 shrink-0 ${
                  isMessengerActive ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Messages</span>
            </span>
            {unreadMessagesCount > 0 && (
              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#EF4444] text-white text-[10px] font-bold font-mono-tabular flex items-center justify-center">
                {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onSelectTab('friends'))}
            className={navItemClass(activeTab === 'friends')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Users
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'friends' ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Friends &amp; Pages</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onSelectTab('vibes'))}
            className={navItemClass(activeTab === 'vibes')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Clapperboard
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'vibes' ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Vibes Reels</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onJumpToLive('rooms'))}
            className={navItemClass(isRoomsActive)}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Video
                className={`w-4 h-4 shrink-0 ${
                  isRoomsActive ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Group Video Rooms</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onJumpToLive('calls'))}
            className={navItemClass(isCallsActive)}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Phone
                className={`w-4 h-4 shrink-0 ${
                  isCallsActive ? 'text-[#10B981]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Private Calls</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onSelectTab('market'))}
            className={navItemClass(activeTab === 'market')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <ShoppingBag
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'market' ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Marketplace</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onSelectTab('profile'))}
            className={navItemClass(activeTab === 'profile')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Globe
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'profile' ? 'text-[#3B82F6]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">Website &amp; Profile</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onSelectTab('app'))}
            className={navItemClass(activeTab === 'app')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Smartphone
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'app' ? 'text-[#00D2FF]' : 'text-[#7389B0]'
                }`}
              />
              <span className="truncate">VibeLife App</span>
            </span>
          </button>
        </div>

        {/* Shortcuts */}
        <div className="space-y-1 pt-2 border-t border-[#1C2942]">
          <div className="px-3 pb-1.5 text-[11px] font-semibold text-[#64789C]">
            Shortcuts
          </div>

          <button
            type="button"
            onClick={() => handleNav(onOpenVibePulse)}
            className={navItemClass(
              activeTab === 'home' && centerTopSection === 'trending'
            )}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Sparkles className="w-4 h-4 text-[#F5C542] shrink-0" />
              <span className="truncate">VibePulse Stage</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(() => onJumpToLive('streams'))}
            className={navItemClass(isLiveActive)}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Radio className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="truncate">Live Broadcasts</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleNav(() =>
                onOpenBibleSection ? onOpenBibleSection('materials') : onSelectTab('bible')
              )
            }
            className={navItemClass(activeTab === 'bible' && bibleSection === 'materials')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Layers className="w-4 h-4 text-[#F5C542] shrink-0" />
              <span className="truncate">Biblical Materials</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleNav(() =>
                onOpenBibleSection ? onOpenBibleSection('trivia') : onSelectTab('bible')
              )
            }
            className={navItemClass(activeTab === 'bible' && bibleSection === 'trivia')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Award className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">Bible Trivia</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleNav(() =>
                onOpenBibleSection ? onOpenBibleSection('studies') : onSelectTab('bible')
              )
            }
            className={navItemClass(activeTab === 'bible' && bibleSection === 'studies')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 text-[#00D2FF] shrink-0" />
              <span className="truncate">Bible Studies</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleNav(() =>
                onOpenBibleSection ? onOpenBibleSection('homecell') : onSelectTab('bible')
              )
            }
            className={navItemClass(activeTab === 'bible' && bibleSection === 'homecell')}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <HeartHandshake className="w-4 h-4 text-[#F5C542] shrink-0" />
              <span className="truncate">Homecell Fellowship</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleNav(onOpenFreePromo)}
            className={navItemClass(false)}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Megaphone className="w-4 h-4 text-[#00D2FF] shrink-0" />
              <span className="truncate">Free Promo Studio</span>
            </span>
          </button>
        </div>

        {/* Friend Requests / Suggested People */}
        {friendSuggestions.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-[#1C2942]">
            <div className="px-3 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#64789C]">
                Friend requests
              </span>
              <button
                type="button"
                onClick={() => handleNav(() => onSelectTab('friends'))}
                className="text-[11px] font-medium text-[#3B82F6] hover:underline cursor-pointer"
              >
                All
              </button>
            </div>

            <div className="space-y-1.5 px-1">
              {friendSuggestions.slice(0, 2).map((person) => (
                <div
                  key={person.uid}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-[#131C30] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2563EB] to-[#00D2FF] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                      {person.initials}
                    </div>
                    <span className="text-xs font-medium text-[#F4F6FB] truncate">
                      {person.displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAcceptFriendSuggestion(person)}
                      aria-label={`Add ${person.displayName}`}
                      title={`Add ${person.displayName}`}
                      className="w-6 h-6 rounded-full border border-[#3B82F6]/60 text-[#3B82F6] hover:bg-[#3B82F6] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissFriendSuggestion(person.uid)}
                      aria-label={`Dismiss ${person.displayName}`}
                      title="Dismiss"
                      className="w-6 h-6 rounded-full border border-[#2A3B5E] text-[#8EA3C7] hover:text-white hover:border-[#8EA3C7] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Current User Strip */}
      <div className="px-3 py-3 border-t border-[#1C2942] shrink-0">
        <button
          type="button"
          onClick={() => handleNav(onOpenProfileOrAuth)}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#131C30] transition-colors text-left cursor-pointer"
        >
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#F5C542] to-[#3B82F6] text-[#080E1A] font-display font-bold text-xs flex items-center justify-center shrink-0">
            {authMember ? authMember.initials : 'VL'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[#F4F6FB] truncate">
              {authMember ? authMember.displayName : 'Sign In / Join'}
            </div>
            <div className="text-[11px] text-[#8EA3C7] truncate">
              {authMember ? "It's you" : '100% Free Account'}
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};

interface WorkspaceRightRailProps {
  statuses: VibeStatus[];
  contacts: VibePublicProfile[];
  liveCount: number;
  roomsCount: number;
  onAddStory: () => void;
  onViewStory: (status: VibeStatus) => void;
  onOpenMarket: () => void;
  onOpenVibes: () => void;
  onStartDirectMessage: (person: VibePublicProfile) => void;
  onStartDirectVideoCall: (person: VibePublicProfile) => void;
  onJumpToLive: (mode: 'rooms' | 'streams' | 'calls') => void;
}

const FEATURED_RECENT_TILES = [
  {
    id: 'tile_rooftop',
    title: 'Rooftop Meetup',
    image: rooftopImg,
    action: 'vibes' as const,
  },
  {
    id: 'tile_community',
    title: 'Creator Feed',
    image: heroSocialImg,
    action: 'market' as const,
  },
  {
    id: 'tile_rooms',
    title: 'Group Video Room',
    image: videoRoomImg,
    action: 'rooms' as const,
  },
  {
    id: 'tile_mobile',
    title: 'Mobile Vibes',
    image: mobileSocialImg,
    action: 'vibes' as const,
  },
];

export const WorkspaceRightRail: React.FC<WorkspaceRightRailProps> = ({
  statuses,
  contacts,
  liveCount,
  roomsCount,
  onAddStory,
  onViewStory,
  onOpenMarket,
  onOpenVibes,
  onStartDirectMessage,
  onStartDirectVideoCall,
  onJumpToLive,
}) => {
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchText, setChatSearchText] = useState('');

  const filteredContacts = useMemo(() => {
    const q = chatSearchText.trim().toLowerCase();
    if (!q) return contacts.slice(0, 10);
    return contacts
      .filter((c) => c.displayName.toLowerCase().includes(q))
      .slice(0, 10);
  }, [contacts, chatSearchText]);

  return (
    <aside className="hidden xl:flex w-[300px] shrink-0 flex-col bg-[#0B1220] border-l border-[#1C2942] overflow-y-auto px-4 py-5 space-y-6">
      {/* Stories */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-[#8EA3C7]">Stories</h2>
          <span className="text-[11px] font-mono-tabular text-[#64789C]">
            {statuses.length} active
          </span>
        </div>

        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={onAddStory}
            aria-label="Add 24-hour story"
            title="Add 24-hour story"
            className="w-11 h-11 rounded-full bg-[#2563EB] hover:bg-[#3B82F6] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <Plus className="w-5 h-5" />
          </button>

          {statuses.slice(0, 6).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onViewStory(st)}
              title={`${st.authorName}: ${st.text}`}
              className="w-11 h-11 rounded-full p-[2px] bg-gradient-to-tr from-[#3B82F6] via-[#00D2FF] to-[#F5C542] shrink-0 cursor-pointer hover:scale-105 transition-transform"
            >
              <div className="w-full h-full rounded-full bg-[#131C30] border-2 border-[#0B1220] flex items-center justify-center font-display font-bold text-xs text-[#F4F6FB] overflow-hidden">
                {st.mediaUrl && st.mediaType === 'image' ? (
                  <img
                    src={st.mediaUrl}
                    alt={st.authorName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  st.authorInitials
                )}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recently Viewed / Featured Spaces 2x2 Grid */}
      <section className="space-y-2.5 pt-2 border-t border-[#1C2942]">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-[#8EA3C7]">
            Recently Viewed
          </h2>
          <button
            type="button"
            onClick={onOpenMarket}
            className="text-[11px] font-medium text-[#8EA3C7] hover:text-[#F4F6FB] inline-flex items-center gap-0.5 cursor-pointer"
          >
            <span>All</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {FEATURED_RECENT_TILES.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => {
                if (tile.action === 'market') onOpenMarket();
                else if (tile.action === 'rooms') onJumpToLive('rooms');
                else onOpenVibes();
              }}
              className="group relative aspect-[4/3] rounded-xl overflow-hidden border border-[#1C2942] bg-[#131C30] cursor-pointer text-left"
            >
              <img
                src={tile.image}
                alt={tile.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2 py-1.5">
                <span className="text-[10px] font-semibold text-white truncate block">
                  {tile.title}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Chat Contacts with 1-on-1 Voice/Video Call Actions */}
      <section className="space-y-3 pt-2 border-t border-[#1C2942] flex-1">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-[#8EA3C7]">Chat</h2>
          <button
            type="button"
            onClick={() => {
              setChatSearchOpen((prev) => !prev);
              setChatSearchText('');
            }}
            aria-label="Search chat contacts"
            className="w-7 h-7 rounded-lg hover:bg-[#131C30] text-[#8EA3C7] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>

        {chatSearchOpen && (
          <input
            type="text"
            value={chatSearchText}
            onChange={(e) => setChatSearchText(e.target.value)}
            placeholder="Filter contacts..."
            autoFocus
            className="w-full min-h-[34px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
          />
        )}

        <div className="space-y-1">
          {filteredContacts.map((person, idx) => (
            <div
              key={person.uid}
              className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-xl hover:bg-[#131C30] transition-colors"
            >
              <button
                type="button"
                onClick={() => onStartDirectMessage(person)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="relative shrink-0">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#1E3A8A] to-[#00D2FF] text-white font-display font-bold text-xs flex items-center justify-center">
                    {person.initials}
                  </div>
                  <span
                    aria-hidden="true"
                    className={`w-2.5 h-2.5 rounded-full border-2 border-[#0B1220] absolute -bottom-0.5 -right-0.5 ${
                      idx % 3 === 1 ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                </div>
                <span className="text-xs font-medium text-[#F4F6FB] truncate">
                  {person.displayName}
                </span>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onStartDirectVideoCall(person)}
                  aria-label={`Private call with ${person.displayName}`}
                  title={`Private 1-on-1 Call with ${person.displayName}`}
                  className="w-7 h-7 rounded-lg text-[#8EA3C7] hover:text-[#10B981] hover:bg-[#192642] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartDirectVideoCall(person)}
                  aria-label={`Video call with ${person.displayName}`}
                  title={`Video Call with ${person.displayName}`}
                  className="w-7 h-7 rounded-lg text-[#8EA3C7] hover:text-[#3B82F6] hover:bg-[#192642] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Live & Group Video Rooms Quick Launcher */}
      <section className="pt-2 border-t border-[#1C2942] space-y-2">
        <div className="flex items-center justify-between text-[11px] text-[#8EA3C7]">
          <span>Live &amp; Group Rooms</span>
          <span className="font-mono-tabular text-[#3B82F6]">
            {liveCount} live · {roomsCount} rooms
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onJumpToLive('streams')}
            className="min-h-[36px] px-2.5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Go Live</span>
          </button>
          <button
            type="button"
            onClick={() => onJumpToLive('rooms')}
            className="min-h-[36px] px-2.5 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#F4F6FB] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Video className="w-3.5 h-3.5 text-[#00D2FF]" />
            <span>Video Room</span>
          </button>
        </div>
      </section>
    </aside>
  );
};

interface WorkspaceBottomBarProps {
  unreadNotificationCount: number;
  unreadMessagesCount: number;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  onSubmitSearch: () => void;
  onOpenNotifications: () => void;
  onOpenMessages: () => void;
  onOpenPrivacyShield: () => void;
  onOpenExplore: () => void;
}

export const WorkspaceBottomBar: React.FC<WorkspaceBottomBarProps> = ({
  unreadNotificationCount,
  unreadMessagesCount,
  searchQuery,
  onChangeSearchQuery,
  onSubmitSearch,
  onOpenNotifications,
  onOpenMessages,
  onOpenPrivacyShield,
  onOpenExplore,
}) => {
  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const activeTrack = VIBE_SOUNDS[trackIndex] || VIBE_SOUNDS[0];

  useEffect(() => {
    if (!isPlaying || !activeTrack) {
      vibeAudioEngine.stop();
      return;
    }
    vibeAudioEngine.setMuted(isMuted, activeTrack);
    if (!isMuted) {
      vibeAudioEngine.startTrack(activeTrack);
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) =>
        prev + 1 >= activeTrack.durationSec ? 0 : prev + 1
      );
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, isMuted, activeTrack]);

  useEffect(() => {
    return () => {
      vibeAudioEngine.stop();
    };
  }, []);

  const handlePrevTrack = () => {
    setElapsedSec(0);
    setTrackIndex((idx) => (idx <= 0 ? VIBE_SOUNDS.length - 1 : idx - 1));
  };

  const handleNextTrack = () => {
    setElapsedSec(0);
    setTrackIndex((idx) => (idx + 1) % VIBE_SOUNDS.length);
  };

  const progressPct = activeTrack
    ? Math.min(100, Math.round((elapsedSec / activeTrack.durationSec) * 100))
    : 0;
  const remainingSec = activeTrack
    ? Math.max(0, activeTrack.durationSec - elapsedSec)
    : 30;
  const formattedTime = `0:${remainingSec.toString().padStart(2, '0')}`;

  return (
    <div className="hidden lg:flex h-14 bg-[#0B1220] border-t border-[#1C2942] px-5 items-center justify-between gap-6 sticky bottom-0 z-30 shrink-0">
      {/* Left Utility Icons (Notifications, Messages, Shield Settings) */}
      <div className="flex items-center gap-2 w-[220px] shrink-0">
        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label="Notifications"
          className="relative w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#8EA3C7] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <Bell className="w-4 h-4" />
          {unreadNotificationCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#EF4444] text-white text-[9px] font-bold font-mono-tabular flex items-center justify-center">
              {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenMessages}
          aria-label="Messages & Rooms"
          className="relative w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#8EA3C7] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          {unreadMessagesCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#3B82F6] text-white text-[9px] font-bold font-mono-tabular flex items-center justify-center">
              {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenPrivacyShield}
          aria-label="Privacy & Leak Shield Settings"
          className="w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-[#8EA3C7] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenExplore}
          aria-label="Explore VibeLife"
          className="w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#10B981] text-[#34D399] flex items-center justify-center transition-colors cursor-pointer"
        >
          <Compass className="w-4 h-4" />
        </button>
      </div>

      {/* Center Search Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
        className="flex-1 max-w-md relative"
      >
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onChangeSearchQuery(e.target.value)}
          placeholder="Search posts, #trends, friends, or rooms..."
          className="w-full h-9 pl-4 pr-10 rounded-full bg-[#E8EEF8] text-[#0B1220] placeholder:text-[#5B6B8C] text-xs font-medium outline-none focus:ring-2 focus:ring-[#3B82F6]"
        />
        <button
          type="submit"
          aria-label="Search"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full text-[#3B82F6] hover:bg-[#DCE5F5] flex items-center justify-center cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Right Functional Sound Lab Audio Bar */}
      <div className="flex items-center gap-3 w-[310px] shrink-0 justify-end">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handlePrevTrack}
            aria-label="Previous track"
            className="w-7 h-7 rounded-lg text-[#8EA3C7] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause music' : 'Play music'}
            className="w-8 h-8 rounded-full bg-[#192642] border border-[#2A3B5E] hover:border-[#3B82F6] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5 ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleNextTrack}
            aria-label="Next track"
            className="w-7 h-7 rounded-lg text-[#8EA3C7] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
            <span className="font-semibold text-[#F4F6FB] truncate">
              {activeTrack?.title}
            </span>
            <span className="font-mono-tabular text-[10px] text-[#8EA3C7] shrink-0">
              {formattedTime}
            </span>
          </div>
          <div className="w-full h-1 rounded-full bg-[#1C2942] overflow-hidden">
            <div
              className="h-full bg-[#3B82F6] transition-all duration-300"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
          <div className="text-[10px] text-[#64789C] truncate leading-none">
            {activeTrack?.artist}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsMuted((m) => !m)}
          aria-label={isMuted ? 'Unmute music' : 'Mute music'}
          className="w-7 h-7 rounded-lg text-[#8EA3C7] hover:text-[#3B82F6] flex items-center justify-center shrink-0 cursor-pointer"
        >
          {isMuted ? (
            <VolumeX className="w-4 h-4" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
};
