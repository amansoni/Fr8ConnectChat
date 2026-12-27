import { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Plus } from 'lucide-react';
import type {
  ActionLogRecord,
  ComplianceAlertRecord,
  DriverRecord,
  ExtractedDocumentRecord,
  TripRecord,
  VehicleRecord,
} from '../../shared/types.ts';
import { evaluatePreClearance } from '../lib/compliance.ts';
import {
  computeBorderDwellByCorridor,
  readTrafficCache,
  type CorridorId,
  type CorridorTrafficSnapshot,
} from '../lib/borderCheckins.ts';
import {
  borderPostToCorridorId,
  computeCorridorRisk,
} from '../lib/corridorRisk.ts';
import { CorridorRiskBadge } from './CorridorRiskBadge.tsx';
import { CorridorAnalyticsCard } from './CorridorAnalyticsCard.tsx';
import { StandingTimeCalculatorCard } from './StandingTimeCalculatorCard.tsx';
import { FuelAnomalyCard } from './FuelAnomalyCard.tsx';
import { MobileActionGrid } from './MobileActionGrid.tsx';
import type { FleetEntityModalState } from './FleetDirectoryModal.tsx';
import type { WaybillModalState } from './WaybillExportModal.tsx';

interface OverviewViewProps {
  ownerId: string;
  trips: TripRecord[];
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  documents: ExtractedDocumentRecord[];
  complianceAlerts: ComplianceAlertRecord[];
  actionLogs: ActionLogRecord[];
  onNavigate: (tab: 'intake' | 'compliance' | 'map' | 'logs', entityId?: string) => void;
  onLogAppended: (log: ActionLogRecord) => void;
  onOpenFleetModal: (modal: FleetEntityModalState) => void;
  onExportWaybill?: (modal: WaybillModalState) => void;
  onSeedSample?: () => void;
  seeding?: boolean;
  canCreateTrip?: boolean;
  canEditTrip?: boolean;
  canManageVehiclesDrivers?: boolean;
  canUploadDocs?: boolean;
  canFlagFuel?: boolean;
}

export function OverviewView({
  ownerId,
  trips,
  vehicles,
  drivers,
  documents,
  complianceAlerts,
  actionLogs,
  onNavigate,
  onLogAppended,
  onOpenFleetModal,
  onExportWaybill,
  onSeedSample,
  seeding,
  canCreateTrip = true,
  canEditTrip = true,
  canManageVehiclesDrivers = true,
  canUploadDocs = true,
  canFlagFuel = true,
}: OverviewViewProps) {
  const [trafficSnapshots, setTrafficSnapshots] = useState<
    Partial<Record<CorridorId, CorridorTrafficSnapshot>>
  >(() => readTrafficCache());
  const [showDelaysMobile, setShowDelaysMobile] = useState(false);
  const [externalRefreshNonce, setExternalRefreshNonce] = useState(0);
  const [externalCheckInNonce, setExternalCheckInNonce] = useState(0);
  const dwellByCorridor = computeBorderDwellByCorridor(
    actionLogs,
    7 * 24 * 60 * 60 * 1000
  );
  const pendingDocs = documents.filter(
    (d) => d.billingStage !== 'DISPATCHER_APPROVED_BILLING'
  ).length;
  const expiringSoon = complianceAlerts.filter(
    (a) => a.status !== 'RESOLVED' && (a.tier === 'OVERDUE' || a.tier === '3_DAY' || a.tier === '14_DAY')
  ).length;
  const clearedTrips = trips.filter((t) => {
    const v = vehicles.find((veh) => veh.id === t.vehicleId);
    const d = drivers.find((drv) => drv.id === t.driverId);
    return evaluatePreClearance(t, v, d).cleared;
  }).length;
  const activeRigs = vehicles.filter((v) => v.status === 'active').length;

  if (trips.length === 0) {
    return (
      <div className="bg-surface border border-border-hairline rounded-lg p-10 text-center max-w-xl mx-auto mt-10">
        <h2 className="text-xl font-semibold text-ink">No fleet records yet</h2>
        <p className="mt-2 text-sm text-ink-muted leading-relaxed">
          Load a sample SADC cross-border fleet operating across Groblersbrug/Martin&apos;s Drift, Beitbridge, and Gaborone to explore WhatsApp 1-tap confirmation cards, compliance gates, and live Google Maps routing.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {onSeedSample && (
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedSample}
              className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
            >
              {seeding ? 'Loading Sample Fleet…' : 'Load Sample SADC Fleet'}
            </button>
          )}
          {canUploadDocs && (
            <button
              type="button"
              onClick={() => onNavigate('intake')}
              className="px-4 py-2 text-sm font-medium text-ink border border-border-hairline hover:bg-surface-muted rounded-md transition-colors whitespace-nowrap"
            >
              Upload First Slip
            </button>
          )}
        </div>
        {(canManageVehiclesDrivers || canCreateTrip) && (
          <div className="mt-5 pt-5 border-t border-border-hairline flex flex-wrap items-center justify-center gap-3 text-xs font-medium">
            {canManageVehiclesDrivers && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenFleetModal({ kind: 'VEHICLE' })}
                  className="inline-flex items-center gap-1 text-brand hover:underline whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Vehicle</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenFleetModal({ kind: 'DRIVER' })}
                  className="inline-flex items-center gap-1 text-brand hover:underline whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Driver</span>
                </button>
              </>
            )}
            {canCreateTrip && (
              <button
                type="button"
                onClick={() => onOpenFleetModal({ kind: 'TRIP' })}
                className="inline-flex items-center gap-1 text-brand hover:underline whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Trip</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const handleMobileRefreshTraffic = () => {
    setShowDelaysMobile(true);
    setExternalRefreshNonce((n) => n + 1);
  };

  const handleMobileLogCheckIn = () => {
    setShowDelaysMobile(true);
    setExternalCheckInNonce((n) => n + 1);
  };

  return (
    <div className="space-y-5">
      {/* Mobile: Action-first landing with compact status strip & >=60px buttons */}
      <MobileActionGrid
        pendingDocs={pendingDocs}
        expiringSoon={expiringSoon}
        clearedTrips={clearedTrips}
        totalTrips={trips.length}
        activeRigs={activeRigs}
        canUploadDocs={canUploadDocs}
        onUploadSlip={() => onNavigate('intake')}
        onOpenIntake={() => onNavigate('intake')}
        onOpenCompliance={() => onNavigate('compliance')}
        onRefreshTraffic={handleMobileRefreshTraffic}
        onLogCheckIn={handleMobileLogCheckIn}
      />

      {/* Desktop: Single clean 4-column KPI strip */}
      <div className="hidden md:grid grid-cols-4 bg-surface border border-border-hairline rounded-lg divide-x divide-border-hairline">
        <div className="px-5 py-4">
          <p className="text-xs text-ink-muted truncate">Pending 1-Tap Approvals</p>
          <p className="mt-1 text-2xl font-semibold text-ink font-mono tabular-nums">
            {pendingDocs}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-subtle truncate">Open driver/dispatch reviews</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-ink-muted truncate">Expiring in ≤ 14 Days</p>
          <p className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${expiringSoon > 0 ? 'text-critical' : 'text-nominal'}`}>
            {expiringSoon}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-subtle truncate">COF, PrDP, permits &amp; BURS</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-ink-muted truncate">Pre-Cleared to Depart</p>
          <p className="mt-1 text-2xl font-semibold text-nominal font-mono tabular-nums">
            {clearedTrips} / {trips.length}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-subtle truncate">BURS &amp; statutory docs verified</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-ink-muted truncate">Active Corridor Rigs</p>
          <p className="mt-1 text-2xl font-semibold text-ink font-mono tabular-nums">
            {activeRigs}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-subtle truncate">Reporting GPS across SADC</p>
        </div>
      </div>

      {/* Primary Operational Table — front and center above analytics */}
      <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border-hairline flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">Active Cross-Border Trips</h2>
            <p className="text-xs text-ink-muted mt-0.5 truncate">
              Pre-clearance gates and corridor risk across SADC border posts
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {canCreateTrip && (
              <button
                type="button"
                onClick={() => onOpenFleetModal({ kind: 'TRIP' })}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Trip</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('compliance')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline whitespace-nowrap shrink-0"
            >
              <span>Open Compliance Gate</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-xs text-ink-muted font-medium">
                <th className="py-2.5 px-4">Trip</th>
                <th className="py-2.5 px-4">Rig / Driver</th>
                <th className="py-2.5 px-4">Corridor &amp; Border Post</th>
                <th className="py-2.5 px-4">BURS / Gate Status</th>
                <th className="py-2.5 px-4 text-right">Distance</th>
                <th className="py-2.5 px-4 text-right">ETA</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-[13px]">
              {trips.map((trip) => {
                const vehicle = vehicles.find((v) => v.id === trip.vehicleId);
                const driver = drivers.find((d) => d.id === trip.driverId);
                const gate = evaluatePreClearance(trip, vehicle, driver);
                const corridorId = borderPostToCorridorId(trip.borderPost);
                const corridorRisk = computeCorridorRisk(corridorId, {
                  trafficSnapshot: trafficSnapshots[corridorId] ?? null,
                  dwell: dwellByCorridor[corridorId],
                });

                return (
                  <tr key={trip.id} className="hover:bg-canvas/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-ink whitespace-nowrap">
                      {trip.tripRef}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-ink">{vehicle?.registration ?? '—'}</div>
                      <div className="text-xs text-ink-muted">{driver?.fullName ?? '—'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-ink">
                        {trip.origin} → {trip.destination}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <span>{trip.borderPost}</span>
                        <CorridorRiskBadge risk={corridorRisk} compact />
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {gate.cleared ? (
                        <span className="text-xs font-medium text-nominal">
                          PROCEED TO BORDER
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-critical">
                          HOLD · {gate.missingItems.length} item(s) missing
                        </span>
                      )}
                      {trip.bursReference && (
                        <div className="text-[11px] font-mono text-ink-muted mt-0.5">
                          {trip.bursReference}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                      {trip.routeDistanceKm} km
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                      {trip.etaLabel}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-medium">
                        {canEditTrip && (
                          <button
                            type="button"
                            onClick={() => onOpenFleetModal({ kind: 'TRIP', existing: trip })}
                            className="text-ink-muted hover:text-ink"
                          >
                            Edit
                          </button>
                        )}
                        {onExportWaybill && (
                          <button
                            type="button"
                            onClick={() => onExportWaybill({ tripId: trip.id })}
                            className="text-brand hover:underline"
                          >
                            Waybill
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigate('intake', trip.id)}
                          className="text-ink-muted hover:text-ink"
                        >
                          Slips
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('map', trip.id)}
                          className="text-ink-muted hover:text-ink"
                        >
                          Map
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mobile toggle for secondary corridor delays chart */}
      <button
        type="button"
        onClick={() => setShowDelaysMobile((prev) => !prev)}
        className="md:hidden w-full min-h-[48px] px-4 py-2.5 bg-surface border border-border-hairline rounded-lg flex items-center justify-between gap-2 text-sm font-medium text-ink"
      >
        <span>{showDelaysMobile ? 'Hide Corridor Delays' : 'View Corridor Delays'}</span>
        {showDelaysMobile ? (
          <ChevronUp className="w-4 h-4 text-ink-muted" />
        ) : (
          <ChevronDown className="w-4 h-4 text-ink-muted" />
        )}
      </button>

      {/* Below the fold on desktop; collapsible behind toggle on mobile */}
      <div className={showDelaysMobile ? 'block' : 'hidden md:block'}>
        <CorridorAnalyticsCard
          ownerId={ownerId}
          trips={trips}
          actionLogs={actionLogs}
          onLogAppended={onLogAppended}
          onTrafficUpdated={setTrafficSnapshots}
          externalRefreshNonce={externalRefreshNonce}
          externalCheckInNonce={externalCheckInNonce}
        />
      </div>

      <StandingTimeCalculatorCard
        trips={trips}
        actionLogs={actionLogs}
        trafficSnapshots={trafficSnapshots}
      />

      <FuelAnomalyCard
        ownerId={ownerId}
        documents={documents}
        trips={trips}
        onNavigate={onNavigate}
        onLogAppended={onLogAppended}
        canFlag={canFlagFuel}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border-hairline flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">WhatsApp Review Queue</h3>
            <button
              type="button"
              onClick={() => onNavigate('intake')}
              className="text-xs font-medium text-brand hover:underline"
            >
              View all
            </button>
          </div>
          <div className="divide-y divide-border-hairline">
            {documents.slice(0, 4).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onNavigate('intake', d.id)}
                className="w-full px-5 py-3 text-left hover:bg-canvas transition-colors flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-ink truncate">
                    {d.docType.replace('_', ' ')} · {d.tripRef} ({d.vehicleReg})
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    {d.driverName} · Avg {Math.round(d.overallConfidence * 100)}% · Min {Math.round(d.lowestConfidence * 100)}%
                  </div>
                </div>
                <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                  d.billingStage === 'DISPATCHER_APPROVED_BILLING'
                    ? 'text-nominal'
                    : d.billingStage === 'EXTRACTED' || d.billingStage === 'DRIVER_CONFIRMED'
                      ? 'text-warning'
                      : 'text-critical'
                }`}>
                  {d.billingStage === 'DISPATCHER_APPROVED_BILLING'
                    ? 'Approved'
                    : d.billingStage === 'DRIVER_CONFIRMED'
                      ? 'Dispatcher Tap'
                      : d.billingStage === 'EXTRACTED'
                        ? 'Driver Tap'
                        : 'Action Req.'}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border-hairline flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Recent JSON Actions</h3>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-medium text-brand hover:underline"
            >
              Audit ledger
            </button>
          </div>
          <div className="divide-y divide-border-hairline">
            {actionLogs.slice(0, 4).map((log) => (
              <button
                key={log.id}
                type="button"
                onClick={() => onNavigate('logs', log.id)}
                className="w-full px-5 py-3 text-left hover:bg-canvas transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-medium text-brand">{log.actionType}</span>
                  <span className="text-[11px] font-mono tabular-nums text-ink-subtle">
                    {log.createdAt.slice(11, 19)} UTC
                  </span>
                </div>
                <p className="text-xs text-ink-muted mt-1 line-clamp-1">{log.summary}</p>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
