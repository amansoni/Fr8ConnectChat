import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  LogOut,
  Shield,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  ActionLogRecord,
  TeamInviteRecord,
  TeamRole,
  WorkspaceMemberRecord,
  WorkspaceRole,
} from '../../shared/types.ts';
import { ROLE_META, TEAM_ROLES } from '../lib/permissions.ts';
import {
  createTeamInvite,
  deleteTeamInvite,
  removeWorkspaceMember,
  updateWorkspaceMemberRole,
} from '../lib/teamStore.ts';
import { appendActionLog } from '../lib/fleetStore.ts';

interface TeamAccessViewProps {
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  activeWorkspaceId: string;
  activeWorkspaceName: string;
  activeRole: WorkspaceRole;
  members: WorkspaceMemberRecord[];
  invites: TeamInviteRecord[];
  pendingMyInvites: TeamInviteRecord[];
  onMembersChanged: (next: WorkspaceMemberRecord[]) => void;
  onInvitesChanged: (next: TeamInviteRecord[]) => void;
  onAcceptInvite: (invite: TeamInviteRecord) => Promise<void>;
  onDeclineInvite: (invite: TeamInviteRecord) => Promise<void>;
  onLeaveActiveWorkspace: () => Promise<void>;
  onLogAppended: (log: ActionLogRecord) => void;
}

const MATRIX_ROWS: Array<{
  capability: string;
  OWNER: boolean;
  DISPATCHER: boolean;
  COMPLIANCE_OFFICER: boolean;
  FINANCE_CLERK: boolean;
  VIEWER: boolean;
}> = [
  { capability: 'View Overview, Map, Analytics & Logs', OWNER: true, DISPATCHER: true, COMPLIANCE_OFFICER: true, FINANCE_CLERK: true, VIEWER: true },
  { capability: 'Create & Edit Trips', OWNER: true, DISPATCHER: true, COMPLIANCE_OFFICER: false, FINANCE_CLERK: false, VIEWER: false },
  { capability: 'Edit Vehicles & Drivers / Compliance Dates', OWNER: true, DISPATCHER: true, COMPLIANCE_OFFICER: true, FINANCE_CLERK: false, VIEWER: false },
  { capability: 'Run BURS Pre-Clearance Gates & Resolve Alerts', OWNER: true, DISPATCHER: true, COMPLIANCE_OFFICER: true, FINANCE_CLERK: false, VIEWER: false },
  { capability: 'Upload Slips & Approve / Dispute Billing', OWNER: true, DISPATCHER: true, COMPLIANCE_OFFICER: false, FINANCE_CLERK: true, VIEWER: false },
  { capability: 'Flag Diesel Theft Anomalies to Action Log', OWNER: true, DISPATCHER: true, COMPLIANCE_OFFICER: true, FINANCE_CLERK: true, VIEWER: false },
  { capability: 'Manage Team Invites, Roles & Deletions', OWNER: true, DISPATCHER: false, COMPLIANCE_OFFICER: false, FINANCE_CLERK: false, VIEWER: false },
];

export function TeamAccessView({
  currentUserUid,
  currentUserEmail,
  currentUserName,
  activeWorkspaceId,
  activeWorkspaceName,
  activeRole,
  members,
  invites,
  pendingMyInvites,
  onMembersChanged,
  onInvitesChanged,
  onAcceptInvite,
  onDeclineInvite,
  onLeaveActiveWorkspace,
  onLogAppended,
}: TeamAccessViewProps) {
  const isOwner = activeRole === 'OWNER';

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('DISPATCHER');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setFeedback(null);

    const normalizedEmail = inviteEmail.trim().toLowerCase();
    const displayName = inviteName.trim() || normalizedEmail.split('@')[0] || 'Team Member';

    if (!normalizedEmail || !normalizedEmail.includes('@') || normalizedEmail.length > 200) {
      setFeedback({ kind: 'err', text: 'Enter a valid Google email address.' });
      return;
    }
    if (normalizedEmail === currentUserEmail.trim().toLowerCase()) {
      setFeedback({ kind: 'err', text: 'You already own this workspace.' });
      return;
    }
    if (invites.some((i) => i.email === normalizedEmail && i.status === 'PENDING')) {
      setFeedback({ kind: 'err', text: 'A pending invite already exists for this email.' });
      return;
    }
    if (members.some((m) => m.email.toLowerCase() === normalizedEmail)) {
      setFeedback({ kind: 'err', text: 'This user is already an active team member.' });
      return;
    }

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const scope = activeWorkspaceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'ws';
      const invite: TeamInviteRecord = {
        id: `inv-${scope}-${Date.now()}`,
        ownerId: activeWorkspaceId,
        workspaceName: activeWorkspaceName.slice(0, 120),
        email: normalizedEmail,
        displayName: displayName.slice(0, 120),
        role: inviteRole,
        status: 'PENDING',
        invitedByEmail: (currentUserEmail || 'owner@fr8connectionchat.local').slice(0, 200),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await createTeamInvite(invite);
      onInvitesChanged([invite, ...invites]);

      const logEntry: ActionLogRecord = {
        id: `log-team-${Date.now()}`,
        ownerId: activeWorkspaceId,
        actionType: 'TEAM_INVITE_CREATED',
        sourceEntityId: invite.id,
        summary: `Invited ${invite.email} as ${ROLE_META[invite.role].shortLabel}`,
        payload: {
          inviteId: invite.id,
          email: invite.email,
          role: invite.role,
          workspaceName: invite.workspaceName,
        },
        createdAt: nowIso,
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);

      setInviteEmail('');
      setInviteName('');
      setFeedback({
        kind: 'ok',
        text: `Invite created for ${invite.email} (${ROLE_META[invite.role].label}). Ask them to sign in with that Google account and accept the invitation.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to create invitation.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (member: WorkspaceMemberRecord, nextRole: TeamRole) => {
    if (!isOwner || member.role === nextRole) return;
    setFeedback(null);
    try {
      await updateWorkspaceMemberRole(member.id, nextRole);
      onMembersChanged(
        members.map((m) => (m.id === member.id ? { ...m, role: nextRole } : m))
      );

      const logEntry: ActionLogRecord = {
        id: `log-role-${Date.now()}`,
        ownerId: activeWorkspaceId,
        actionType: 'TEAM_MEMBER_UPDATED',
        sourceEntityId: member.id,
        summary: `Changed ${member.email} role from ${member.role} to ${nextRole}`,
        payload: {
          memberUid: member.memberUid,
          email: member.email,
          previousRole: member.role,
          nextRole,
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setFeedback({ kind: 'ok', text: `Updated ${member.displayName} to ${ROLE_META[nextRole].label}.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update member role.',
      });
    }
  };

  const handleRemoveMember = async (member: WorkspaceMemberRecord) => {
    if (!isOwner) return;
    setFeedback(null);
    try {
      await removeWorkspaceMember(member.id);
      onMembersChanged(members.filter((m) => m.id !== member.id));

      const logEntry: ActionLogRecord = {
        id: `log-rm-${Date.now()}`,
        ownerId: activeWorkspaceId,
        actionType: 'TEAM_MEMBER_REMOVED',
        sourceEntityId: member.id,
        summary: `Removed ${member.email} (${member.role}) from workspace`,
        payload: {
          memberUid: member.memberUid,
          email: member.email,
          role: member.role,
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setFeedback({ kind: 'ok', text: `Removed ${member.displayName} from this workspace.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not remove member.',
      });
    }
  };

  const handleRevokeInvite = async (invite: TeamInviteRecord) => {
    if (!isOwner) return;
    setFeedback(null);
    try {
      await deleteTeamInvite(invite.id);
      onInvitesChanged(invites.filter((i) => i.id !== invite.id));
      setFeedback({ kind: 'ok', text: `Revoked invite for ${invite.email}.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not revoke invite.',
      });
    }
  };

  const handleCopyInviteNote = async (invite: TeamInviteRecord) => {
    const appUrl = window.location.origin;
    const text = `You've been invited to "${invite.workspaceName}" on Fr8ConnectionChat as ${ROLE_META[invite.role].label}. Sign in with ${invite.email} at ${appUrl} to accept.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(invite.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard restricted
    }
  };

  return (
    <div className="space-y-6">
      {/* Current Workspace & Role Summary */}
      <section className="bg-surface border border-border-hairline rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 bg-brand-soft rounded-md text-brand shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">{activeWorkspaceName}</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Signed in as <span className="font-medium text-ink">{currentUserName}</span> · Role:{' '}
              <span className="font-mono font-semibold text-brand">
                {ROLE_META[activeRole].label}
              </span>
            </p>
            <p className="text-xs text-ink-subtle mt-1">
              {ROLE_META[activeRole].description}
            </p>
          </div>
        </div>

        {!isOwner && (
          <button
            type="button"
            onClick={onLeaveActiveWorkspace}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-critical border border-red-200 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave Workspace</span>
          </button>
        )}
      </section>

      {/* Invites addressed to ME */}
      {pendingMyInvites.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-amber-200 text-xs font-semibold text-amber-900">
            Pending Team Invitations for {currentUserEmail}
          </div>
          <div className="divide-y divide-amber-200/70">
            {pendingMyInvites.map((inv) => (
              <div
                key={inv.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="text-xs text-amber-950">
                  <strong>{inv.workspaceName}</strong> invited you as{' '}
                  <span className="font-mono font-semibold">{ROLE_META[inv.role].label}</span>{' '}
                  (from {inv.invitedByEmail})
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAcceptInvite(inv)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
                  >
                    Accept &amp; Join
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeclineInvite(inv)}
                    className="px-3 py-1.5 text-xs font-medium text-amber-900 border border-amber-300 hover:bg-amber-100 rounded-md transition-colors"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-md border text-xs ${
            feedback.kind === 'ok'
              ? 'bg-green-50 border-green-200 text-nominal'
              : 'bg-red-50 border-red-200 text-critical'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Owner Invite Form */}
      {isOwner && (
        <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-border-hairline">
            <h3 className="text-sm font-semibold text-ink">Invite Team Member</h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Grant a verified Google account scoped access to your fleet, slips, compliance gates, and logs. Role boundaries are enforced in Firestore security rules.
            </p>
          </div>
          <form
            onSubmit={handleSendInvite}
            className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end"
          >
            <label className="block">
              <span className="block text-xs font-medium text-ink-muted mb-1">Google Email</span>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="dispatcher@company.co.za"
                className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-ink-muted mb-1">Name</span>
              <input
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                maxLength={120}
                placeholder="Lerato Dlamini"
                className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-ink-muted mb-1">Role</span>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as TeamRole)}
                className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
              >
                {TEAM_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>{busy ? 'Inviting…' : 'Create Invite'}</span>
            </button>
          </form>
        </section>
      )}

      {/* Active Members & Pending Invites (visible to Owner) */}
      {isOwner && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border-hairline flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Active Team Members</h3>
              <span className="text-xs font-mono tabular-nums text-ink-subtle">
                {members.length + 1} total
              </span>
            </div>
            <div className="divide-y divide-border-hairline text-[13px]">
              {/* Owner row */}
              <div className="px-5 py-3 flex items-center justify-between gap-3 bg-canvas/40">
                <div className="min-w-0">
                  <div className="font-medium text-ink truncate">
                    {currentUserName} (You)
                  </div>
                  <div className="text-xs text-ink-muted truncate">{currentUserEmail}</div>
                </div>
                <span className="text-xs font-mono font-semibold text-brand whitespace-nowrap">
                  OWNER
                </span>
              </div>

              {members.length === 0 ? (
                <div className="px-5 py-6 text-center text-xs text-ink-muted">
                  No additional team members have joined yet.
                </div>
              ) : (
                members.map((m) => (
                  <div
                    key={m.id}
                    className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink truncate">{m.displayName}</div>
                      <div className="text-xs text-ink-muted truncate">
                        {m.email} · Joined {m.joinedAt.slice(0, 10)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={m.role}
                        onChange={(e) => handleRoleChange(m, e.target.value as TeamRole)}
                        aria-label={`Change role for ${m.displayName}`}
                        className="px-2 py-1 text-xs bg-surface border border-border-hairline rounded text-ink"
                      >
                        {TEAM_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_META[r].shortLabel}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m)}
                        aria-label={`Remove ${m.displayName}`}
                        className="p-1.5 text-ink-muted hover:text-critical rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border-hairline flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Pending Invitations</h3>
              <span className="text-xs font-mono tabular-nums text-ink-subtle">
                {invites.filter((i) => i.status === 'PENDING').length} open
              </span>
            </div>
            <div className="divide-y divide-border-hairline text-[13px]">
              {invites.filter((i) => i.status === 'PENDING').length === 0 ? (
                <div className="px-5 py-6 text-center text-xs text-ink-muted">
                  No pending invitations.
                </div>
              ) : (
                invites
                  .filter((i) => i.status === 'PENDING')
                  .map((inv) => (
                    <div
                      key={inv.id}
                      className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">
                          {inv.displayName} ·{' '}
                          <span className="font-mono text-xs text-brand">
                            {ROLE_META[inv.role].shortLabel}
                          </span>
                        </div>
                        <div className="text-xs text-ink-muted truncate">{inv.email}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyInviteNote(inv)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded"
                        >
                          {copiedId === inv.id ? (
                            <Check className="w-3 h-3 text-nominal" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedId === inv.id ? 'Copied' : 'Copy Link'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv)}
                          aria-label={`Revoke invite for ${inv.email}`}
                          className="p-1.5 text-ink-muted hover:text-critical rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Role Permissions Matrix */}
      <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border-hairline">
          <h3 className="text-sm font-semibold text-ink">Role Permissions Matrix</h3>
          <p className="text-xs text-ink-muted mt-0.5">
            Enforced both in the interface and server-side by Firestore security rules
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-[11px] text-ink-muted font-medium">
                <th className="py-2.5 px-4">Capability</th>
                <th className="py-2.5 px-3 text-center">Owner</th>
                <th className="py-2.5 px-3 text-center">Dispatcher</th>
                <th className="py-2.5 px-3 text-center">Compliance</th>
                <th className="py-2.5 px-3 text-center">Finance</th>
                <th className="py-2.5 px-3 text-center">Viewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-xs">
              {MATRIX_ROWS.map((row) => (
                <tr key={row.capability} className="hover:bg-canvas/60">
                  <td className="py-2.5 px-4 font-medium text-ink">{row.capability}</td>
                  {(['OWNER', 'DISPATCHER', 'COMPLIANCE_OFFICER', 'FINANCE_CLERK', 'VIEWER'] as WorkspaceRole[]).map(
                    (roleKey) => (
                      <td key={roleKey} className="py-2.5 px-3 text-center font-mono">
                        {row[roleKey] ? (
                          <span className="text-nominal font-semibold">Yes</span>
                        ) : (
                          <span className="text-ink-subtle">—</span>
                        )}
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Non-owner member info */}
      {!isOwner && (
        <div className="text-xs text-ink-muted">
          You are viewing a shared workspace (UID: <span className="font-mono">{activeWorkspaceId}</span>). Member management is restricted to the workspace owner.
        </div>
      )}
    </div>
  );
}
