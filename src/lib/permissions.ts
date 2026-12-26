import type { TeamRole, WorkspaceRole } from '../../shared/types.ts';

export interface RoleMeta {
  role: WorkspaceRole;
  label: string;
  shortLabel: string;
  description: string;
}

export const TEAM_ROLES: TeamRole[] = [
  'DISPATCHER',
  'COMPLIANCE_OFFICER',
  'FINANCE_CLERK',
  'VIEWER',
];

export const ROLE_META: Record<WorkspaceRole, RoleMeta> = {
  OWNER: {
    role: 'OWNER',
    label: 'Workspace Owner',
    shortLabel: 'Owner',
    description: 'Full access including team invites, role changes, record deletion, and billing approvals.',
  },
  DISPATCHER: {
    role: 'DISPATCHER',
    label: 'Dispatcher',
    shortLabel: 'Dispatcher',
    description: 'Create/edit trips, vehicles & drivers, upload slips, run pre-clearance gates, and log border check-ins.',
  },
  COMPLIANCE_OFFICER: {
    role: 'COMPLIANCE_OFFICER',
    label: 'Compliance Officer',
    shortLabel: 'Compliance',
    description: 'Manage vehicle/driver compliance dates, run BURS pre-clearance gates, and resolve compliance alerts.',
  },
  FINANCE_CLERK: {
    role: 'FINANCE_CLERK',
    label: 'Finance Clerk',
    shortLabel: 'Finance',
    description: 'Upload & approve/dispute freight slips for billing, audit diesel anomalies, and export demurrage claims.',
  },
  VIEWER: {
    role: 'VIEWER',
    label: 'Read-Only Viewer',
    shortLabel: 'Viewer',
    description: 'View fleet overview, corridor analytics, live map, compliance alerts, and JSON action logs.',
  },
};

export interface WorkspacePermissions {
  isOwner: boolean;
  canManageTeam: boolean;
  canCreateTrip: boolean;
  canEditTrip: boolean;
  canManageVehiclesDrivers: boolean;
  canManageCompliance: boolean;
  canUploadDocs: boolean;
  canEditDocsBilling: boolean;
  canLogActions: boolean;
  canFlagFuel: boolean;
}

export function getPermissionsForRole(role: WorkspaceRole): WorkspacePermissions {
  return {
    isOwner: role === 'OWNER',
    canManageTeam: role === 'OWNER',
    canCreateTrip: role === 'OWNER' || role === 'DISPATCHER',
    canEditTrip: role === 'OWNER' || role === 'DISPATCHER' || role === 'COMPLIANCE_OFFICER',
    canManageVehiclesDrivers:
      role === 'OWNER' || role === 'DISPATCHER' || role === 'COMPLIANCE_OFFICER',
    canManageCompliance:
      role === 'OWNER' || role === 'DISPATCHER' || role === 'COMPLIANCE_OFFICER',
    canUploadDocs: role === 'OWNER' || role === 'DISPATCHER' || role === 'FINANCE_CLERK',
    canEditDocsBilling: role === 'OWNER' || role === 'DISPATCHER' || role === 'FINANCE_CLERK',
    canLogActions:
      role === 'OWNER' ||
      role === 'DISPATCHER' ||
      role === 'COMPLIANCE_OFFICER' ||
      role === 'FINANCE_CLERK',
    canFlagFuel:
      role === 'OWNER' ||
      role === 'DISPATCHER' ||
      role === 'COMPLIANCE_OFFICER' ||
      role === 'FINANCE_CLERK',
  };
}
