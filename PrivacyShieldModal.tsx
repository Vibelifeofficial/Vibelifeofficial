import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { scanForPersonalInfoLeaks } from '../lib/privacyGuard';
import { clearPrivacyAlert, type PrivacyAlertRecord } from '../lib/vibeStore';
import {
  formatRelativeTime,
  type VibeChatMessage,
  type VibePage,
  type VibePost,
  type VibeStatus,
} from '../types/vibe';

interface PrivacyShieldModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  leakProtectionEnabled: boolean;
  onToggleLeakProtection: (enabled: boolean) => void;
  alerts: PrivacyAlertRecord[];
  onRecordAuditAlert: (categories: string, summary: string) => Promise<void>;
  posts: VibePost[];
  statuses: VibeStatus[];
  pages: VibePage[];
  chatMessages: VibeChatMessage[];
}

interface AuditFinding {
  id: string;
  surface: string;
  author: string;
  categories: string;
}

export function PrivacyShieldModal({
  isOpen,
  onClose,
  user,
  leakProtectionEnabled,
  onToggleLeakProtection,
  alerts,
  onRecordAuditAlert,
  posts,
  statuses,
  pages,
  chatMessages,
}: PrivacyShieldModalProps) {
  const [auditFindings, setAuditFindings] = useState<AuditFinding[] | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);

  const personalEmailMasked = useMemo(() => {
    if (!user?.email) return 'Not signed in';
    const [local, domain] = user.email.split('@');
    if (!domain) return '***';
    return `${local.slice(0, 2)}***@${domain}`;
  }, [user]);

  if (!isOpen) return null;

  const runContentAudit = async () => {
    setIsAuditing(true);
    const found: AuditFinding[] = [];

    for (const p of posts) {
      const scan = scanForPersonalInfoLeaks(p.text);
      if (scan.hasLeak) {
        found.push({
          id: `post_${p.id}`,
          surface: 'Feed Post',
          author: p.authorName,
          categories: scan.categoriesLabel,
        });
      }
    }

    for (const s of statuses) {
      const scan = scanForPersonalInfoLeaks(s.text);
      if (scan.hasLeak) {
        found.push({
          id: `status_${s.id}`,
          surface: '24h Status',
          author: s.authorName,
          categories: scan.categoriesLabel,
        });
      }
    }

    for (const pg of pages) {
      const scan = scanForPersonalInfoLeaks(`${pg.name} ${pg.description || ''}`);
      if (scan.hasLeak) {
        found.push({
          id: `page_${pg.id}`,
          surface: 'Creator Page',
          author: pg.name,
          categories: scan.categoriesLabel,
        });
      }
    }

    for (const msg of chatMessages) {
      const scan = scanForPersonalInfoLeaks(msg.text);
      if (scan.hasLeak) {
        found.push({
          id: `chat_${msg.id}`,
          surface: 'Live Lounge',
          author: msg.senderName,
          categories: scan.categoriesLabel,
        });
      }
    }

    setAuditFindings(found);
    if (found.length > 0) {
      const allCats = Array.from(
        new Set(found.flatMap((f) => f.categories.split(', ')))
      ).join(', ');
      await onRecordAuditAlert(
        allCats,
        `Public audit detected ${found.length} potential leak(s): ${allCats}`
      );
    }
    setIsAuditing(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-lg text-[#f4f6fb]">
                Privacy & Leak Protection
              </h3>
              <p className="text-xs text-[#93a0ba]">
                Personal data isolation and real-time leak reporting
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy center"
            className="min-w-[40px] min-h-[40px] rounded-xl text-[#93a0ba] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Private Vault Status */}
        <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f6fb]">
              <Lock className="w-4 h-4 text-[#00d2ff]" />
              <span>Personal Information Vault</span>
            </div>
            <span className="text-xs font-medium text-emerald-400">
              Owner-Only Isolated
            </span>
          </div>
          <p className="text-xs text-[#93a0ba] leading-relaxed">
            Account email ({personalEmailMasked}) and private profile records are
            isolated under <code className="text-[#c7d0e2]">/users/{user?.uid ? 'your-id' : 'uid'}</code> with
            strict Firestore rules and never exposed to public feeds.
          </p>
        </div>

        {/* Outgoing Leak Scanner Toggle */}
        <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-[#f4f6fb]">
              Live Outgoing Leak Guard
            </div>
            <p className="text-xs text-[#93a0ba]">
              Automatically scans posts, statuses, comments, pages, and live chat for
              emails, phone numbers, IDs, cards, and keys before publishing.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={leakProtectionEnabled}
            onClick={() => onToggleLeakProtection(!leakProtectionEnabled)}
            className={`min-w-[52px] h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
              leakProtectionEnabled ? 'bg-[#00d2ff]' : 'bg-[#21293e]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-[#050811] transition-transform ${
                leakProtectionEnabled ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* On-Demand Public Content Audit */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-[#f4f6fb]">
                Public Feed Leak Audit
              </h4>
              <p className="text-xs text-[#93a0ba]">
                Scan visible posts, statuses, pages, and chat for exposed personal info
              </p>
            </div>
            <button
              type="button"
              onClick={runContentAudit}
              disabled={isAuditing}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-xs inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ScanSearch className="w-4 h-4" />
              <span>{isAuditing ? 'Scanning...' : 'Scan Now'}</span>
            </button>
          </div>

          {auditFindings !== null && (
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                auditFindings.length === 0
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-200'
              }`}
            >
              {auditFindings.length === 0 ? (
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No personal information leaks found in visible public content.</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 font-semibold text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Potential Leak Reported ({auditFindings.length}{' '}
                      {auditFindings.length === 1 ? 'item' : 'items'})
                    </span>
                  </div>
                  <ul className="space-y-1 pl-6 list-disc">
                    {auditFindings.map((item) => (
                      <li key={item.id}>
                        <strong>{item.surface}</strong> ({item.author}): detected{' '}
                        {item.categories}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>

        {/* Leak Incident Reports */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#f4f6fb]">
              Leak Incident Reports
            </h4>
            <span className="text-xs text-[#93a0ba] font-mono-tabular">
              {alerts.length} logged
            </span>
          </div>

          {alerts.length === 0 ? (
            <div className="rounded-xl bg-[#161c2c] border border-[#21293e] p-4 text-xs text-[#93a0ba]">
              No potential leaks intercepted yet. If you accidentally paste an email,
              phone number, ID, card, or key, Vibe will block and report it here.
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="bg-[#161c2c] border border-amber-500/30 rounded-xl p-3 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-[#f4f6fb]">
                        {alert.categories}
                      </div>
                      <p className="text-xs text-[#c7d0e2] break-words">
                        {alert.summary}
                      </p>
                      <div className="text-[11px] text-[#93a0ba]">
                        {alert.surface} · {alert.actionTaken} ·{' '}
                        {formatRelativeTime(alert.createdAtMs)}
                      </div>
                    </div>
                  </div>

                  {user && user.emailVerified && !alert.id.startsWith('local_') && (
                    <button
                      type="button"
                      onClick={() => {
                        void clearPrivacyAlert(user.uid, alert.id).catch(() => {});
                      }}
                      aria-label="Dismiss alert"
                      className="min-w-[32px] min-h-[32px] rounded-lg text-[#93a0ba] hover:text-red-400 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
