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
  LogOut,
  Upload,
} from 'lucide-react';
import type {
  ActionLogRecord,
  ComplianceAlertRecord,
  DriverRecord,
  ExtractedDocumentRecord,
  TripRecord,
  VehicleRecord,
} from '../shared/types.ts';
import { auth, googleProvider, testConnection } from './lib/firebase.ts';
import {
  ensureUserProfile,
  fetchFleetData,
  seedSampleFleet,
} from './lib/fleetStore.ts';
import { OverviewView } from './components/OverviewView.tsx';
import { DocumentIntakeView } from './components/DocumentIntakeView.tsx';
import { ComplianceView } from './components/ComplianceView.tsx';
import { LiveCorridorMapView } from './components/LiveCorridorMapView.tsx';
import { ActionLogView } from './components/ActionLogView.tsx';

type NavTab = 'overview' | 'intake' | 'compliance' | 'map' | 'logs';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'intake', label: 'WhatsApp Intake', icon: MessageSquareText },
  { id: 'compliance', label: 'Compliance Gate', icon: ShieldCheck },
  { id: 'map', label: 'Live Corridor Map', icon: MapPin },
  { id: 'logs', label: 'JSON Action Log', icon: FileJson2 },
];

const TAB_TITLE: Record<NavTab, string> = {
  overview: 'Fleet Overview',
  intake: 'WhatsApp Intake & 1-Tap Cards',
  compliance: 'Compliance & BURS Pre-Clearance',
  map: 'Live Corridor Map',
  logs: 'JSON Action Log',
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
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
        setVehicles([]);
        setDrivers([]);
        setTrips([]);
        setDocuments([]);
        setComplianceAlerts([]);
        setActionLogs([]);
        return;
      }

      setLoadingFleet(true);
      setDataError(null);
      try {
        await ensureUserProfile(nextUser);
        const snapshot = await fetchFleetData(nextUser.uid);
        setVehicles(snapshot.vehicles);
        setDrivers(snapshot.drivers);
        setTrips(snapshot.trips);
        setDocuments(snapshot.documents);
        setComplianceAlerts(snapshot.complianceAlerts);
        setActionLogs(snapshot.actionLogs);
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

  const handleSeedSample = async () => {
    if (!user) return;
    setSeeding(true);
    setDataError(null);
    try {
      const seeded = await seedSampleFleet(user.uid);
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
            Kalahari Dispatch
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
              <div className="mt-5 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-critical">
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
        <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-surface border-r border-border-hairline shrink-0">
          <div className="px-5 py-4 border-b border-border-hairline">
            <span className="font-display text-base font-bold tracking-tight text-ink whitespace-nowrap">
              Kalahari Dispatch
            </span>
          </div>

          <nav className="flex-1 p-3 space-y-1">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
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
                  <span>{label}</span>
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
          <header className="px-5 lg:px-7 py-3.5 bg-surface border-b border-border-hairline flex items-center justify-between gap-6">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="lg:hidden font-display font-bold text-ink whitespace-nowrap">
                Kalahari
              </span>
              <span className="hidden sm:inline text-ink-subtle">Operations</span>
              <span className="hidden sm:inline text-ink-subtle">/</span>
              <h1 className="font-display text-base font-semibold text-ink truncate">
                {TAB_TITLE[activeTab]}
              </h1>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => handleNavigate('intake')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Slip</span>
              </button>
            </div>
          </header>

          {/* Mobile Tab Strip */}
          <nav className="lg:hidden flex items-center gap-1 px-4 py-2 bg-surface border-b border-border-hairline overflow-x-auto">
            {NAV_ITEMS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => handleNavigate(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  activeTab === id
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <main className="flex-1 p-5 lg:p-7 max-w-[1440px] w-full mx-auto">
            {dataError && (
              <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-md text-xs text-critical">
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
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                documents={documents}
                complianceAlerts={complianceAlerts}
                actionLogs={actionLogs}
                onNavigate={handleNavigate}
                onSeedSample={trips.length === 0 ? handleSeedSample : undefined}
                seeding={seeding}
              />
            ) : activeTab === 'intake' ? (
              <DocumentIntakeView
                ownerId={user.uid}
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
                ownerId={user.uid}
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                alerts={complianceAlerts}
                onTripsChanged={setTrips}
                onVehiclesChanged={setVehicles}
                onDriversChanged={setDrivers}
                onAlertsChanged={setComplianceAlerts}
                onLogAppended={handleLogAppended}
              />
            ) : activeTab === 'map' ? (
              <LiveCorridorMapView
                ownerId={user.uid}
                trips={trips}
                vehicles={vehicles}
                drivers={drivers}
                initialTripId={focusedEntityId}
                onTripsChanged={setTrips}
                onLogAppended={handleLogAppended}
              />
            ) : (
              <ActionLogView logs={actionLogs} initialLogId={focusedEntityId} />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
