import { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  LayoutDashboard,
  MessageSquareText,
  ShieldCheck,
  MapPin,
  FileJson2,
  Users,
  Scale,
  LogOut,
  Menu,
  Upload,
} from 'lucide-react';
import type {
  ActionLogRecord,
  ComplianceAlertRecord,
  DriverRecord,
  ExtractedDocumentRecord,
  TeamInviteRecord,
  TripRecord,
  VehicleRecord,
  WorkspaceMemberRecord,
  WorkspaceRole,
} from '../shared/types.ts';
import { auth, googleProvider, testConnection } from './lib/firebase.ts';
import {
  appendActionLog,
  ensureUserProfile,
  fetchFleetData,
  saveDriverRecord,
  saveTripRecord,
  saveVehicleRecord,
  seedSampleFleet,
  updateDriverRecord,
  updateTripRecord,
  updateVehicleRecord,
  upsertComplianceAlert,
} from './lib/fleetStore.ts';
import {
  acceptTeamInviteAtomic,
  declineTeamInvite,
  fetchMyPendingInvites,
  fetchMySharedMemberships,
  fetchWorkspaceInvites,
  fetchWorkspaceMembers,
  removeWorkspaceMember,
} from './lib/teamStore.ts';
import { ROLE_META, getPermissionsForRole } from './lib/permissions.ts';
import { daysUntil, deriveComplianceAlerts } from './lib/compliance.ts';
import { OverviewView } from './components/OverviewView.tsx';
import { DocumentIntakeView } from './components/DocumentIntakeView.tsx';
import { ComplianceView } from './components/ComplianceView.tsx';
import { LiveCorridorMapView } from './components/LiveCorridorMapView.tsx';
import { ActionLogView } from './components/ActionLogView.tsx';
import { TeamAccessView } from './components/TeamAccessView.tsx';
import { TariffCalculatorView } from './components/TariffCalculatorView.tsx';
import {
  FleetDirectoryModal,
  type FleetEntityModalState,
} from './components/FleetDirectoryModal.tsx';
import {
  WaybillExportModal,
  type WaybillModalState,
} from './components/WaybillExportModal.tsx';
import { MobileDrawer } from './components/MobileDrawer.tsx';

type NavTab = 'overview' | 'intake' | 'compliance' | 'tariffs' | 'map' | 'logs' | 'team';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'intake', label: 'WhatsApp Intake', icon: MessageSquareText },
  { id: 'compliance', label: 'Compliance Gate', icon: ShieldCheck },
  { id: 'tariffs', label: 'Tariffs & Fees', icon: Scale },
  { id: 'map', label: 'Live Corridor Map', icon: MapPin },
  { id: 'logs', label: 'JSON Action Log', icon: FileJson2 },
  { id: 'team', label: 'Team Access', icon: Users },
];

const TAB_TITLE: Record<NavTab, string> = {
  overview: 'Fleet Overview',
  intake: 'WhatsApp Intake & 1-Tap Cards',
  compliance: 'Compliance & BURS Pre-Clearance',
  tariffs: 'Tariff & Clearing Fee Calculator',
  map: 'Live Corridor Map',
  logs: 'JSON Action Log',
  team: 'Multi-Role Team Access',
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [focusedEntityId, setFocusedEntityId] = useState<string | null>(null);

  const [loadingFleet, setLoadingFleet] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [documents, setDocuments] = useState<ExtractedDocumentRecord[]>([]);
  const [complianceAlerts, setComplianceAlerts] = useState<ComplianceAlertRecord[]>([]);
  const [actionLogs, setActionLogs] = useState<ActionLogRecord[]>([]);
  const [fleetModal, setFleetModal] = useState<FleetEntityModalState | null>(null);
  const [waybillModal, setWaybillModal] = useState<WaybillModalState | null>(null);

  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [myMemberships, setMyMemberships] = useState<WorkspaceMemberRecord[]>([]);
  const [pendingMyInvites, setPendingMyInvites] = useState<TeamInviteRecord[]>([]);
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [workspaceInvites, setWorkspaceInvites] = useState<TeamInviteRecord[]>([]);

  const loadWorkspaceData = async (workspaceId: string, isOwnWorkspace: boolean) => {
    setLoadingFleet(true);
    setDataError(null);
    try {
      const [snapshot, members, invites] = await Promise.all([
        fetchFleetData(workspaceId),
        isOwnWorkspace ? fetchWorkspaceMembers(workspaceId) : Promise.resolve([]),
        isOwnWorkspace ? fetchWorkspaceInvites(workspaceId) : Promise.resolve([]),
      ]);
      setVehicles(snapshot.vehicles);
      setDrivers(snapshot.drivers);
      setTrips(snapshot.trips);
      setDocuments(snapshot.documents);
      setComplianceAlerts(snapshot.complianceAlerts);
      setActionLogs(snapshot.actionLogs);
      setWorkspaceMembers(members);
      setWorkspaceInvites(invites);
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Unable to load fleet records.'
      );
    } finally {
      setLoadingFleet(false);
    }
  };

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setActiveWorkspaceId('');
        setMyMemberships([]);
        setPendingMyInvites([]);
        setWorkspaceMembers([]);
        setWorkspaceInvites([]);
        setVehicles([]);
        setDrivers([]);
        setTrips([]);
        setDocuments([]);
        setComplianceAlerts([]);
        setActionLogs([]);
        return;
      }

      setActiveWorkspaceId(nextUser.uid);
      setLoadingFleet(true);
      setDataError(null);
      try {
        await ensureUserProfile(nextUser);
        const [snapshot, memberships, myInvites, members, invites] = await Promise.all([
          fetchFleetData(nextUser.uid),
          fetchMySharedMemberships(nextUser.uid),
          nextUser.email ? fetchMyPendingInvites(nextUser.email) : Promise.resolve([]),
          fetchWorkspaceMembers(nextUser.uid),
          fetchWorkspaceInvites(nextUser.uid),
        ]);
        setVehicles(snapshot.vehicles);
        setDrivers(snapshot.drivers);
        setTrips(snapshot.trips);
        setDocuments(snapshot.documents);
        setComplianceAlerts(snapshot.complianceAlerts);
        setActionLogs(snapshot.actionLogs);
        setMyMemberships(memberships);
        setPendingMyInvites(myInvites);
        setWorkspaceMembers(members);
        setWorkspaceInvites(invites);
      } catch (err) {
        setDataError(
          err instanceof Error ? err.message : 'Unable to load fleet records.'
        );
      } finally {
        setLoadingFleet(false);
      }
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in could not be completed.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const effectiveWorkspaceId = activeWorkspaceId || user?.uid || '';
  const activeMembership = user
    ? myMemberships.find((m) => m.ownerId === effectiveWorkspaceId) ?? null
    : null;
  const activeRole: WorkspaceRole =
    user && effectiveWorkspaceId === user.uid
      ? 'OWNER'
      : activeMembership?.role ?? 'VIEWER';
  const permissions = getPermissionsForRole(activeRole);
  const activeWorkspaceName =
    user && effectiveWorkspaceId === user.uid
      ? `${user.displayName || user.email?.split('@')[0] || 'My'} Fleet`
      : activeMembership?.workspaceName ?? 'Shared Workspace';

  const handleSwitchWorkspace = async (nextWorkspaceId: string) => {
    if (!user || nextWorkspaceId === effectiveWorkspaceId) return;
    setActiveWorkspaceId(nextWorkspaceId);
    setFocusedEntityId(null);
    await loadWorkspaceData(nextWorkspaceId, nextWorkspaceId === user.uid);
  };

  const handleAcceptInvite = async (invite: TeamInviteRecord) => {
    if (!user || !user.email) return;
    setDataError(null);
    try {
      const member = await acceptTeamInviteAtomic(invite, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0] || 'Team Member',
      });
      setPendingMyInvites((prev) => prev.filter((i) => i.id !== invite.id));
      setMyMemberships((prev) => [
        member,
        ...prev.filter((m) => m.ownerId !== member.ownerId),
      ]);
      setActiveWorkspaceId(member.ownerId);
      await loadWorkspaceData(member.ownerId, false);
      if (member.role !== 'VIEWER') {
        const logEntry: ActionLogRecord = {
          id: `log-join-${Date.now()}`,
          ownerId: member.ownerId,
          actionType: 'TEAM_INVITE_ACCEPTED',
          sourceEntityId: invite.id,
          summary: `${member.email} accepted invite and joined as ${ROLE_META[member.role].shortLabel}`,
          payload: {
            inviteId: invite.id,
            memberUid: member.memberUid,
            email: member.email,
            role: member.role,
          },
          createdAt: new Date().toISOString(),
        };
        await appendActionLog(logEntry);
        handleLogAppended(logEntry);
      }
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    }
  };

  const handleDeclineInvite = async (invite: TeamInviteRecord) => {
    if (!user) return;
    setDataError(null);
    try {
      await declineTeamInvite(invite, user.uid);
      setPendingMyInvites((prev) => prev.filter((i) => i.id !== invite.id));
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to decline invitation.');
    }
  };

  const handleLeaveActiveWorkspace = async () => {
    if (!user || !activeMembership) return;
    setDataError(null);
    try {
      await removeWorkspaceMember(activeMembership.id);
      setMyMemberships((prev) => prev.filter((m) => m.id !== activeMembership.id));
      setActiveWorkspaceId(user.uid);
      await loadWorkspaceData(user.uid, true);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to leave workspace.');
    }
  };

  const handleSeedSample = async () => {
    if (!user || !permissions.isOwner) return;
    setSeeding(true);
    setDataError(null);
    try {
      const seeded = await seedSampleFleet(effectiveWorkspaceId);
      setVehicles(seeded.vehicles);
      setDrivers(seeded.drivers);
      setTrips(seeded.trips);
      setDocuments(seeded.documents);
      setComplianceAlerts(seeded.complianceAlerts);
      setActionLogs(seeded.actionLogs);
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Could not seed sample fleet.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleNavigate = (tab: NavTab, entityId?: string) => {
    setFocusedEntityId(entityId ?? null);
    setActiveTab(tab);
  };

  const handleLogAppended = (log: ActionLogRecord) => {
    setActionLogs((prev) => [log, ...prev]);
  };

  const syncComplianceAlerts = async (
    nextVehicles: VehicleRecord[],
    nextDrivers: DriverRecord[],
    nextTrips: TripRecord[],
    scopedEntityId?: string
  ) => {
    if (!user) return;
    const derived = deriveComplianceAlerts(
      effectiveWorkspaceId,
      nextVehicles,
      nextDrivers,
      nextTrips
    );
    const derivedMap = new Map(derived.map((a) => [a.id, a]));
    const existingMap = new Map(complianceAlerts.map((a) => [a.id, a]));
    const mergedMap = new Map(complianceAlerts.map((a) => [a.id, a]));
    const writes: Promise<void>[] = [];

    for (const alert of derived) {
      const existing = existingMap.get(alert.id);
      if (!existing) {
        mergedMap.set(alert.id, alert);
        writes.push(upsertComplianceAlert(alert, false));
      } else if (
        existing.expiryDate !== alert.expiryDate ||
        existing.tier !== alert.tier ||
        existing.daysRemaining !== alert.daysRemaining
      ) {
        const updated: ComplianceAlertRecord = {
          ...existing,
          expiryDate: alert.expiryDate,
          daysRemaining: alert.daysRemaining,
          tier: alert.tier,
          status: existing.tier === alert.tier ? existing.status : 'OPEN',
          whatsappAlertCard: alert.whatsappAlertCard,
        };
        mergedMap.set(alert.id, updated);
        writes.push(upsertComplianceAlert(updated, true));
      }
    }

    if (scopedEntityId) {
      for (const existing of complianceAlerts) {
        if (
          existing.entityId === scopedEntityId &&
          existing.status !== 'RESOLVED' &&
          !derivedMap.has(existing.id)
        ) {
          let expiryDate = existing.expiryDate;
          if (existing.entityType === 'VEHICLE') {
            const v = nextVehicles.find((item) => item.id === scopedEntityId);
            if (v) {
              expiryDate =
                existing.requirement === 'COF'
                  ? v.cofExpiryDate
                  : existing.requirement === 'CBRTA_PERMIT'
                    ? v.cbrtaExpiryDate
                    : v.yellowCardExpiryDate;
            }
          } else if (existing.entityType === 'DRIVER') {
            const d = nextDrivers.find((item) => item.id === scopedEntityId);
            if (d) {
              expiryDate =
                existing.requirement === 'PDP'
                  ? d.pdpExpiryDate
                  : d.passportExpiryDate;
            }
          }
          const resolved: ComplianceAlertRecord = {
            ...existing,
            expiryDate,
            daysRemaining:
              existing.requirement === 'BURS_PRE_CLEARANCE'
                ? 0
                : daysUntil(expiryDate),
            tier: 'OK',
            status: 'RESOLVED',
          };
          mergedMap.set(existing.id, resolved);
          writes.push(upsertComplianceAlert(resolved, true));
        }
      }
    }

    if (writes.length > 0) {
      await Promise.all(writes);
    }
    const nextList = Array.from(mergedMap.values()).sort(
      (a, b) => a.daysRemaining - b.daysRemaining
    );
    setComplianceAlerts(nextList);
  };

  const handleSaveVehicle = async (record: VehicleRecord, isEdit: boolean) => {
    if (!user) return;
    if (isEdit) {
      await updateVehicleRecord(record.id, {
        corridor: record.corridor,
        cofExpiryDate: record.cofExpiryDate,
        cbrtaPermitNo: record.cbrtaPermitNo,
        cbrtaExpiryDate: record.cbrtaExpiryDate,
        yellowCardExpiryDate: record.yellowCardExpiryDate,
        lastGpsLat: record.lastGpsLat,
        lastGpsLng: record.lastGpsLng,
        heading: record.heading,
        status: record.status,
      });
    } else {
      await saveVehicleRecord(record);
    }
    const nextVehicles = isEdit
      ? vehicles.map((v) => (v.id === record.id ? record : v))
      : [record, ...vehicles];
    setVehicles(nextVehicles);
    await syncComplianceAlerts(nextVehicles, drivers, trips, record.id);

    const logEntry: ActionLogRecord = {
      id: `log-${Date.now()}`,
      ownerId: effectiveWorkspaceId,
      actionType: 'VEHICLE_SAVED',
      sourceEntityId: record.id,
      summary: `${isEdit ? 'Updated' : 'Created'} vehicle ${record.registration} (${record.status})`,
      payload: {
        mode: isEdit ? 'UPDATE' : 'CREATE',
        registration: record.registration,
        corridor: record.corridor,
        cofExpiryDate: record.cofExpiryDate,
        cbrtaPermitNo: record.cbrtaPermitNo,
        cbrtaExpiryDate: record.cbrtaExpiryDate,
        yellowCardExpiryDate: record.yellowCardExpiryDate,
        status: record.status,
      },
      createdAt: new Date().toISOString(),
    };
    await appendActionLog(logEntry);
    handleLogAppended(logEntry);
  };

  const handleSaveDriver = async (record: DriverRecord, isEdit: boolean) => {
    if (!user) return;
    if (isEdit) {
      await updateDriverRecord(record.id, {
        fullName: record.fullName,
        whatsappNumber: record.whatsappNumber,
        pdpExpiryDate: record.pdpExpiryDate,
        passportExpiryDate: record.passportExpiryDate,
        medicalExpiryDate: record.medicalExpiryDate,
        assignedVehicleId: record.assignedVehicleId,
      });
    } else {
      await saveDriverRecord(record);
    }
    const nextDrivers = isEdit
      ? drivers.map((d) => (d.id === record.id ? record : d))
      : [record, ...drivers];
    setDrivers(nextDrivers);
    await syncComplianceAlerts(vehicles, nextDrivers, trips, record.id);

    const logEntry: ActionLogRecord = {
      id: `log-${Date.now()}`,
      ownerId: effectiveWorkspaceId,
      actionType: 'DRIVER_SAVED',
      sourceEntityId: record.id,
      summary: `${isEdit ? 'Updated' : 'Created'} driver ${record.fullName} (${record.whatsappNumber})`,
      payload: {
        mode: isEdit ? 'UPDATE' : 'CREATE',
        fullName: record.fullName,
        whatsappNumber: record.whatsappNumber,
        pdpExpiryDate: record.pdpExpiryDate,
        passportExpiryDate: record.passportExpiryDate,
        medicalExpiryDate: record.medicalExpiryDate,
        assignedVehicleId: record.assignedVehicleId,
      },
      createdAt: new Date().toISOString(),
    };
    await appendActionLog(logEntry);
    handleLogAppended(logEntry);
  };

  const handleSaveTrip = async (record: TripRecord, isEdit: boolean) => {
    if (!user) return;
    if (isEdit) {
      await updateTripRecord(record.id, {
        bursStatus: record.bursStatus,
        bursReference: record.bursReference,
        sad500Ref: record.sad500Ref,
        rfmRef: record.rfmRef,
        sadcOriginCertRef: record.sadcOriginCertRef,
        dispatchStatus: record.dispatchStatus,
        etaLabel: record.etaLabel,
        routeDistanceKm: record.routeDistanceKm,
        routeDurationMin: record.routeDurationMin,
        borderPost: record.borderPost,
      });
    } else {
      await saveTripRecord(record);
    }
    const nextTrips = isEdit
      ? trips.map((t) => (t.id === record.id ? record : t))
      : [record, ...trips];
    setTrips(nextTrips);
    await syncComplianceAlerts(vehicles, drivers, nextTrips, record.id);

    const logEntry: ActionLogRecord = {
      id: `log-${Date.now()}`,
      ownerId: effectiveWorkspaceId,
      actionType: 'TRIP_SAVED',
      sourceEntityId: record.id,
      summary: `${isEdit ? 'Updated' : 'Created'} trip ${record.tripRef} via ${record.borderPost} (${record.dispatchStatus})`,
      payload: {
        mode: isEdit ? 'UPDATE' : 'CREATE',
        tripRef: record.tripRef,
        borderPost: record.borderPost,
        bursStatus: record.bursStatus,
        bursReference: record.bursReference,
        dispatchStatus: record.dispatchStatus,
        routeDistanceKm: record.routeDistanceKm,
        etaLabel: record.etaLabel,
      },
      createdAt: new Date().toISOString(),
    };
    await appendActionLog(logEntry);
    handleLogAppended(logEntry);
  };

  const quotaBanner = mapsQuotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col">
        {quotaBanner}
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-64 space-y-3">
            <div className="h-5 bg-surface-muted rounded animate-pulse" />
            <div className="h-4 bg-surface-muted rounded w-3/4 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col">
        {quotaBanner}
        <header className="px-6 py-4 border-b border-border-hairline bg-surface flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0">
            Fr8ConnectionChat
          </span>
          <button
            type="button"
            disabled={signingIn}
            onClick={handleSignIn}
            className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {signingIn ? 'Signing in…' : 'Sign in with Google'}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-2xl w-full bg-surface border border-border-hairline rounded-lg p-8 md:p-10">
            <p className="text-xs font-medium text-brand">SADC Cross-Border Freight Operations</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink leading-tight">
              WhatsApp document intake, pre-clearance gates, and live corridor routing
            </h1>
            <p className="mt-3 text-sm text-ink-muted leading-relaxed">
              Sign in with your operations Google account to manage persistent trips, extract rain-stained or thermal-printed PODs, weighbridge slips, and diesel dockets with confidence scores, issue 1-tap WhatsApp confirmation cards, and enforce BURS PROCEED TO BORDER checks.
            </p>

            <div className="mt-6 pt-6 border-t border-border-hairline grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-ink-muted">
              <div>
                <div className="font-semibold text-ink">1-Tap WhatsApp Cards</div>
                <p className="mt-1">Separate Driver &amp; Dispatcher payloads with Meta Cloud API limit checks.</p>
              </div>
              <div>
                <div className="font-semibold text-ink">30 / 14 / 3-Day Compliance</div>
                <p className="mt-1">COF, PrDP, C-BRTA permits, Yellow Cards, and Groblersbrug BURS gates.</p>
              </div>
              <div>
                <div className="font-semibold text-ink">Live Corridor Routing</div>
                <p className="mt-1">Google Maps tracking and modern Routes API optimization.</p>
              </div>
            </div>

            {authError && (
              <div className="mt-5 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-critical break-words overflow-x-auto">
                {authError}
              </div>
            )}

            <div className="mt-7 flex items-center gap-3">
              <button
                type="button"
                disabled={signingIn}
                onClick={handleSignIn}
                className="px-5 py-2.5 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
              >
                {signingIn ? 'Opening Google Sign-In…' : 'Continue with Google'}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      {quotaBanner}
      <div className="flex-1 flex min-w-0">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex md:flex-col md:w-52 lg:w-60 bg-surface border-r border-border-hairline shrink-0">
          <div className="px-5 py-4 border-b border-border-hairline space-y-2.5">
            <span className="font-display text-base font-bold tracking-tight text-ink whitespace-nowrap block">
              Fr8ConnectionChat
            </span>
            {myMemberships.length > 0 && (
              <select
                value={effectiveWorkspaceId}
                onChange={(e) => handleSwitchWorkspace(e.target.value)}
                aria-label="Active workspace"
                className="w-full px-2.5 py-1.5 text-xs font-medium bg-canvas border border-border-hairline rounded text-ink"
              >
                <option value={user.uid}>My Fleet (Owner)</option>
                {myMemberships.map((m) => (
                  <option key={m.id} value={m.ownerId}>
                    {m.workspaceName} ({ROLE_META[m.role].shortLabel})
                  </option>
                ))}
              </select>
            )}
          </div>

          <nav className="flex-1 p-3 space-y-1">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              const badge = id === 'team' && pendingMyInvites.length > 0
                ? ` (${pendingMyInvites.length})`
                : '';
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavigate(id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-muted hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}{badge}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-border-hairline space-y-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-ink truncate">
                {user.displayName || 'Dispatcher'}
              </div>
              <div className="text-[11px] text-ink-subtle truncate">
                {user.email}
              </div>
              <div className="mt-1 text-[11px] font-mono text-brand font-medium truncate">
                Role: {ROLE_META[activeRole].label}
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="px-3.5 sm:px-5 lg:px-7 py-3 bg-surface border-b border-border-hairline flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="md:hidden p-1.5 -ml-1 text-ink hover:bg-canvas rounded-md transition-colors shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="md:hidden font-display font-bold text-ink truncate">
                Fr8ConnectionChat
              </span>
              <span className="hidden md:inline text-ink-subtle shrink-0">Operations</span>
              <span className="hidden md:inline text-ink-subtle shrink-0">/</span>
              <h1 className="hidden md:block font-display text-base font-semibold text-ink truncate">
                {TAB_TITLE[activeTab]}
              </h1>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="hidden lg:inline text-xs font-mono text-ink-muted whitespace-nowrap">
                {ROLE_META[activeRole].shortLabel}
              </span>
              {permissions.canUploadDocs && (
                <button
                  type="button"
                  onClick={() => handleNavigate('intake')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Slip</span>
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 p-5 lg:p-7 max-w-[1440px] w-full mx-auto">
            {pendingMyInvites.length > 0 && activeTab !== 'team' && (
              <div className="mb-5 px-4 py-3 bg-amber-50 border border-amber-200 rounded-md flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                <span>
                  You have <strong>{pendingMyInvites.length}</strong> pending team invitation(s) for{' '}
                  <span className="font-mono">{user.email}</span>.
                </span>
                <button
                  type="button"
                  onClick={() => handleNavigate('team')}
                  className="px-3 py-1.5 font-medium text-white bg-brand hover:bg-brand-hover rounded transition-colors whitespace-nowrap"
                >
                  Review Invite
                </button>
              </div>
            )}

            {dataError && (
              <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-md text-xs text-critical break-all overflow-x-auto">
                {dataError}
              </div>
            )}

            {loadingFleet ? (
              <div className="space-y-4">
                <div className="h-24 bg-surface border border-border-hairline rounded-lg animate-pulse" />
                <div className="h-64 bg-surface border border-border-hairline rounded-lg animate-pulse" />
              </div>
            ) : activeTab === 'overview' ? (
              <OverviewView
                ownerId={effectiveWorkspaceId}
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                documents={documents}
                complianceAlerts={complianceAlerts}
                actionLogs={actionLogs}
                onNavigate={handleNavigate}
                onLogAppended={handleLogAppended}
                onOpenFleetModal={setFleetModal}
                onExportWaybill={setWaybillModal}
                onSeedSample={trips.length === 0 && permissions.isOwner ? handleSeedSample : undefined}
                seeding={seeding}
                canCreateTrip={permissions.canCreateTrip}
                canEditTrip={permissions.canEditTrip}
                canManageVehiclesDrivers={permissions.canManageVehiclesDrivers}
                canUploadDocs={permissions.canUploadDocs}
                canFlagFuel={permissions.canFlagFuel}
              />
            ) : activeTab === 'intake' ? (
              <DocumentIntakeView
                ownerId={effectiveWorkspaceId}
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                documents={documents}
                selectedDocId={focusedEntityId}
                onDocumentsChanged={setDocuments}
                onLogAppended={handleLogAppended}
              />
            ) : activeTab === 'compliance' ? (
              <ComplianceView
                ownerId={effectiveWorkspaceId}
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                alerts={complianceAlerts}
                onTripsChanged={setTrips}
                onVehiclesChanged={setVehicles}
                onDriversChanged={setDrivers}
                onAlertsChanged={setComplianceAlerts}
                onLogAppended={handleLogAppended}
                onOpenFleetModal={setFleetModal}
                onExportWaybill={setWaybillModal}
                canCreateTrip={permissions.canCreateTrip}
                canEditTrip={permissions.canEditTrip}
                canManageVehiclesDrivers={permissions.canManageVehiclesDrivers}
                canManageCompliance={permissions.canManageCompliance}
              />
            ) : activeTab === 'tariffs' ? (
              <TariffCalculatorView
                ownerId={effectiveWorkspaceId}
                trips={trips}
                onLogAppended={handleLogAppended}
                canLogActions={permissions.canLogActions}
              />
            ) : activeTab === 'map' ? (
              <LiveCorridorMapView
                ownerId={effectiveWorkspaceId}
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                actionLogs={actionLogs}
                initialTripId={focusedEntityId}
                onTripsChanged={setTrips}
                onLogAppended={handleLogAppended}
              />
            ) : activeTab === 'team' ? (
              <TeamAccessView
                currentUserUid={user.uid}
                currentUserEmail={user.email || ''}
                currentUserName={user.displayName || user.email?.split('@')[0] || 'Dispatcher'}
                activeWorkspaceId={effectiveWorkspaceId}
                activeWorkspaceName={activeWorkspaceName}
                activeRole={activeRole}
                members={workspaceMembers}
                invites={workspaceInvites}
                pendingMyInvites={pendingMyInvites}
                onMembersChanged={setWorkspaceMembers}
                onInvitesChanged={setWorkspaceInvites}
                onAcceptInvite={handleAcceptInvite}
                onDeclineInvite={handleDeclineInvite}
                onLeaveActiveWorkspace={handleLeaveActiveWorkspace}
                onLogAppended={handleLogAppended}
              />
            ) : (
              <ActionLogView logs={actionLogs} initialLogId={focusedEntityId} />
            )}
          </main>
        </div>
      </div>

      {fleetModal && (
        <FleetDirectoryModal
          ownerId={effectiveWorkspaceId}
          modal={fleetModal}
          vehicles={vehicles}
          drivers={drivers}
          onClose={() => setFleetModal(null)}
          onSaveVehicle={handleSaveVehicle}
          onSaveDriver={handleSaveDriver}
          onSaveTrip={handleSaveTrip}
        />
      )}

      {waybillModal && trips.length > 0 && (
        <WaybillExportModal
          ownerId={effectiveWorkspaceId}
          modal={waybillModal}
          trips={trips}
          vehicles={vehicles}
          drivers={drivers}
          documents={documents}
          canLogActions={permissions.canLogActions}
          onClose={() => setWaybillModal(null)}
          onLogAppended={handleLogAppended}
        />
      )}
      <MobileDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        navItems={NAV_ITEMS}
        activeTab={activeTab}
        onSelectTab={(tab) => handleNavigate(tab)}
        pendingInvitesCount={pendingMyInvites.length}
        userDisplayName={user.displayName || 'Dispatcher'}
        userEmail={user.email || ''}
        activeRole={activeRole}
        userUid={user.uid}
        effectiveWorkspaceId={effectiveWorkspaceId}
        myMemberships={myMemberships}
        onSwitchWorkspace={handleSwitchWorkspace}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
