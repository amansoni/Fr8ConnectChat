import { useEffect } from 'react';
import { LogOut, X } from 'lucide-react';
import type { WorkspaceMemberRecord, WorkspaceRole } from '../../shared/types.ts';
import { ROLE_META } from '../lib/permissions.ts';

export interface NavItemDef<T extends string> {
  id: T;
  label: string;
  icon: typeof LogOut;
}

interface MobileDrawerProps<T extends string> {
  open: boolean;
  onClose: () => void;
  navItems: Array<NavItemDef<T>>;
  activeTab: T;
  onSelectTab: (tab: T) => void;
  pendingInvitesCount: number;
  userDisplayName: string;
  userEmail: string;
  activeRole: WorkspaceRole;
  userUid: string;
  effectiveWorkspaceId: string;
  myMemberships: WorkspaceMemberRecord[];
  onSwitchWorkspace: (workspaceId: string) => void;
  onSignOut: () => void;
}

export function MobileDrawer<T extends string>({
  open,
  onClose,
  navItems,
  activeTab,
  onSelectTab,
  pendingInvitesCount,
  userDisplayName,
  userEmail,
  activeRole,
  userUid,
  effectiveWorkspaceId,
  myMemberships,
  onSwitchWorkspace,
  onSignOut,
}: MobileDrawerProps<T>) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 md:hidden flex"
      role="dialog"
      aria-modal="true"
      aria-label="Navigation menu"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 w-72 max-w-[82vw] h-full bg-surface border-r border-border-hairline shadow-xl flex flex-col">
        <div className="px-4 py-3.5 border-b border-border-hairline flex items-center justify-between gap-3">
          <span className="font-display text-base font-bold tracking-tight text-ink truncate">
            Fr8ConnectionChat
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="p-2 -mr-1 text-ink-muted hover:text-ink hover:bg-canvas rounded-md transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {myMemberships.length > 0 && (
          <div className="px-4 py-3 border-b border-border-hairline">
            <select
              value={effectiveWorkspaceId}
              onChange={(e) => {
                onSwitchWorkspace(e.target.value);
                onClose();
              }}
              aria-label="Active workspace"
              className="w-full px-3 py-2 text-xs font-medium bg-canvas border border-border-hairline rounded-md text-ink"
            >
              <option value={userUid}>My Fleet (Owner)</option>
              {myMemberships.map((m) => (
                <option key={m.id} value={m.ownerId}>
                  {m.workspaceName} ({ROLE_META[m.role].shortLabel})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            const showBadge = String(id) === 'team' && pendingInvitesCount > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectTab(id);
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 text-sm font-medium rounded-md transition-colors ${
                  active
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink-muted hover:bg-canvas hover:text-ink'
                }`}
              >
                <span className="inline-flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {showBadge && (
                  <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-amber-100 text-amber-900 rounded">
                    {pendingInvitesCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-border-hairline space-y-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-ink truncate">{userDisplayName}</div>
            <div className="text-xs text-ink-subtle truncate">{userEmail}</div>
            <div className="mt-1 text-xs font-mono text-brand font-medium truncate">
              {ROLE_META[activeRole].label}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignOut();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
