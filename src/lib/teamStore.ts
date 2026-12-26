import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  TeamInviteRecord,
  TeamRole,
  WorkspaceMemberRecord,
} from '../../shared/types.ts';

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export async function fetchWorkspaceMembers(
  ownerId: string
): Promise<WorkspaceMemberRecord[]> {
  try {
    const q = query(
      collection(db, 'workspaceMembers'),
      where('ownerId', '==', ownerId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as WorkspaceMemberRecord)
      .sort((a, b) => (b.joinedAt > a.joinedAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'workspaceMembers');
  }
}

export async function fetchWorkspaceInvites(
  ownerId: string
): Promise<TeamInviteRecord[]> {
  try {
    const q = query(
      collection(db, 'teamInvites'),
      where('ownerId', '==', ownerId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TeamInviteRecord)
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'teamInvites');
  }
}

export async function fetchMySharedMemberships(
  memberUid: string
): Promise<WorkspaceMemberRecord[]> {
  try {
    const q = query(
      collection(db, 'workspaceMembers'),
      where('memberUid', '==', memberUid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as WorkspaceMemberRecord)
      .sort((a, b) => (b.joinedAt > a.joinedAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'workspaceMembers');
  }
}

export async function fetchMyPendingInvites(
  email: string
): Promise<TeamInviteRecord[]> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return [];
  try {
    const q = query(
      collection(db, 'teamInvites'),
      where('email', '==', normalized),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TeamInviteRecord)
      .filter((inv) => inv.status === 'PENDING')
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'teamInvites');
  }
}

export async function createTeamInvite(invite: TeamInviteRecord): Promise<void> {
  const path = `teamInvites/${invite.id}`;
  try {
    await setDoc(doc(db, 'teamInvites', invite.id), stripUndefined({
      ...invite,
      email: invite.email.trim().toLowerCase(),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTeamInvite(
  inviteId: string,
  patch: Partial<Pick<TeamInviteRecord, 'role' | 'status' | 'displayName' | 'updatedAt'>>
): Promise<void> {
  const path = `teamInvites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'teamInvites', inviteId), stripUndefined(patch));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTeamInvite(inviteId: string): Promise<void> {
  const path = `teamInvites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'teamInvites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function acceptTeamInviteAtomic(
  invite: TeamInviteRecord,
  user: { uid: string; email: string; displayName: string }
): Promise<WorkspaceMemberRecord> {
  const nowIso = new Date().toISOString();
  const memberId = `${invite.ownerId}_${user.uid}`;
  const memberRecord: WorkspaceMemberRecord = {
    id: memberId,
    ownerId: invite.ownerId,
    memberUid: user.uid,
    workspaceName: invite.workspaceName,
    email: user.email.trim().toLowerCase(),
    displayName: (user.displayName || invite.displayName || user.email.split('@')[0]).slice(0, 120),
    role: invite.role,
    inviteId: invite.id,
    joinedAt: nowIso,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'workspaceMembers', memberId), stripUndefined(memberRecord));
    batch.update(doc(db, 'teamInvites', invite.id), {
      status: 'ACTIVE',
      acceptedByUid: user.uid,
      updatedAt: nowIso,
    });
    await batch.commit();
    return memberRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `accept_invite_${invite.id}`);
  }
}

export async function declineTeamInvite(
  invite: TeamInviteRecord,
  userUid: string
): Promise<void> {
  const path = `teamInvites/${invite.id}`;
  try {
    await updateDoc(doc(db, 'teamInvites', invite.id), {
      status: 'REVOKED',
      acceptedByUid: userUid,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceMemberRole(
  memberId: string,
  role: TeamRole
): Promise<void> {
  const path = `workspaceMembers/${memberId}`;
  try {
    await updateDoc(doc(db, 'workspaceMembers', memberId), { role });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(memberId: string): Promise<void> {
  const path = `workspaceMembers/${memberId}`;
  try {
    await deleteDoc(doc(db, 'workspaceMembers', memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
