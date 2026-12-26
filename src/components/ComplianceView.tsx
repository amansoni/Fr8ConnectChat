import { useState } from 'react';
import { addDays, format } from 'date-fns';
import { ShieldAlert, ShieldCheck, Check, Copy, FileDown } from 'lucide-react';
import {
  BORDER_POST_COORDS,
  type ActionLogRecord,
  type BorderPost,
  type BursStatus,
  type ComplianceAlertRecord,
  type DriverRecord,
  type TripRecord,
  type VehicleRecord,
  type WhatsAppInteractiveMessagePayload,
} from '../../shared/types.ts';
import { daysUntil, evaluatePreClearance } from '../lib/compliance.ts';
import {
  appendActionLog,
  updateComplianceAlert,
  updateDriverRecord,
  updateTripRecord,
  updateVehicleRecord,
} from '../lib/fleetStore.ts';
import type { FleetEntityModalState } from './FleetDirectoryModal.tsx';
import type { WaybillModalState } from './WaybillExportModal.tsx';
import { FleetRecordsSection } from './FleetRecordsSection.tsx';

interface ComplianceViewProps {
  ownerId: string;
  trips: TripRecord[];
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  alerts: ComplianceAlertRecord[];
  onTripsChanged: (next: TripRecord[]) => void;
  onVehiclesChanged: (next: VehicleRecord[]) => void;
  onDriversChanged: (next: DriverRecord[]) => void;
  onAlertsChanged: (next: ComplianceAlertRecord[]) => void;
  onLogAppended: (log: ActionLogRecord) => void;
  onOpenFleetModal: (modal: FleetEntityModalState) => void;
  onExportWaybill?: (modal: WaybillModalState) => void;
  canCreateTrip?: boolean;
  canEditTrip?: boolean;
  canManageVehiclesDrivers?: boolean;
  canManageCompliance?: boolean;
}

type FilterMode = 'ALL' | '3_DAY' | '14_DAY' | '30_DAY' | 'BURS';

export function ComplianceView({
  ownerId,
  trips,
  vehicles,
  drivers,
  alerts,
  onTripsChanged,
  onVehiclesChanged,
  onDriversChanged,
  onAlertsChanged,
  onLogAppended,
  onOpenFleetModal,
  onExportWaybill,
  canCreateTrip = true,
  canEditTrip = true,
  canManageVehiclesDrivers = true,
  canManageCompliance = true,
}: ComplianceViewProps) {
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [selectedTripId, setSelectedTripId] = useState<string>(trips[0]?.id ?? '');
  const [gateCard, setGateCard] = useState<WhatsAppInteractiveMessagePayload | null>(null);
  const [gateResultMsg, setGateResultMsg] = useState<string | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [copiedCard, setCopiedCard] = useState(false);

  const selectedTrip = trips.find((t) => t.id === selectedTripId) ?? trips[0] ?? null;
  const [bursStatus, setBursStatus] = useState<BursStatus>(selectedTrip?.bursStatus ?? 'PENDING');
  const [bursRef, setBursRef] = useState(selectedTrip?.bursReference ?? '');
  const [sad500Ref, setSad500Ref] = useState(selectedTrip?.sad500Ref ?? '');
  const [rfmRef, setRfmRef] = useState(selectedTrip?.rfmRef ?? '');
  const [originCertRef, setOriginCertRef] = useState(selectedTrip?.sadcOriginCertRef ?? '');
  const [borderPost, setBorderPost] = useState<BorderPost>(
    selectedTrip?.borderPost ?? "Groblersbrug/Martin's Drift"
  );

  const selectTrip = (trip: TripRecord) => {
    setSelectedTripId(trip.id);
    setBursStatus(trip.bursStatus);
    setBursRef(trip.bursReference);
    setSad500Ref(trip.sad500Ref);
    setRfmRef(trip.rfmRef);
    setOriginCertRef(trip.sadcOriginCertRef);
    setBorderPost(trip.borderPost);
    setGateCard(null);
    setGateResultMsg(null);
  };

  const filteredAlerts = alerts.filter((a) => {
    if (filter === 'ALL') return true;
    if (filter === '3_DAY') return a.tier === 'OVERDUE' || a.tier === '3_DAY';
    if (filter === '14_DAY') return a.tier === 'OVERDUE' || a.tier === '3_DAY' || a.tier === '14_DAY';
    if (filter === '30_DAY') return true;
    return a.requirement === 'BURS_PRE_CLEARANCE';
  });

  const handleRunGateCheck = async () => {
    if (!selectedTrip) return;
    const vehicle = vehicles.find((v) => v.id === selectedTrip.vehicleId);
    const driver = drivers.find((d) => d.id === selectedTrip.driverId);

    setGateBusy(true);
    setGateResultMsg(null);
    try {
      const tripPatch = {
        bursStatus,
        bursReference: bursRef.trim(),
        sad500Ref: sad500Ref.trim(),
        rfmRef: rfmRef.trim(),
        sadcOriginCertRef: originCertRef.trim(),
        borderPost,
      };
      await updateTripRecord(selectedTrip.id, tripPatch);
      const updatedTrip: TripRecord = { ...selectedTrip, ...tripPatch };
      onTripsChanged(trips.map((t) => (t.id === selectedTrip.id ? updatedTrip : t)));

      const res = await fetch('/api/compliance/gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: updatedTrip.id,
          tripRef: updatedTrip.tripRef,
          vehicleReg: vehicle?.registration ?? 'UNKNOWN',
          borderPost: updatedTrip.borderPost,
          recipientPhone: driver?.whatsappNumber ?? '+27820001000',
          bursStatus: updatedTrip.bursStatus,
          bursReference: updatedTrip.bursReference,
          sad500Ref: updatedTrip.sad500Ref,
          rfmRef: updatedTrip.rfmRef,
          sadcOriginCertRef: updatedTrip.sadcOriginCertRef,
          cofExpiryDate: vehicle?.cofExpiryDate ?? '',
          cbrtaExpiryDate: vehicle?.cbrtaExpiryDate ?? '',
          yellowCardExpiryDate: vehicle?.yellowCardExpiryDate ?? '',
          pdpExpiryDate: driver?.pdpExpiryDate ?? '',
          passportExpiryDate: driver?.passportExpiryDate ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gate check failed.');

      setGateCard(data.whatsappCard ?? null);
      if (data.cleared) {
        setGateResultMsg(
          `PROCEED TO BORDER granted for ${updatedTrip.tripRef} via ${updatedTrip.borderPost}.`
        );
      } else {
        setGateResultMsg(
          `HOLD enforced for ${updatedTrip.tripRef}: ${data.missingItems.length} requirement(s) missing or expired.`
        );
      }

      const logEntry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType: data.action_type,
        sourceEntityId: updatedTrip.id,
        summary: data.cleared
          ? `${updatedTrip.tripRef} cleared for ${updatedTrip.borderPost} (BURS ${updatedTrip.bursReference})`
          : `${updatedTrip.tripRef} HOLD enforced · ${data.missingItems.join('; ')}`,
        payload: {
          action_type: data.action_type,
          tripRef: updatedTrip.tripRef,
          borderPost: updatedTrip.borderPost,
          cleared: data.cleared,
          missingItems: data.missingItems,
          whatsappCard: data.whatsappCard,
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
    } catch (err) {
      setGateResultMsg(err instanceof Error ? err.message : 'Gate check failed.');
    } finally {
      setGateBusy(false);
    }
  };

  const handleDispatchTrip = async () => {
    if (!selectedTrip) return;
    const vehicle = vehicles.find((v) => v.id === selectedTrip.vehicleId);
    const driver = drivers.find((d) => d.id === selectedTrip.driverId);
    const check = evaluatePreClearance(
      {
        ...selectedTrip,
        bursStatus,
        bursReference: bursRef,
        sad500Ref,
        rfmRef,
        sadcOriginCertRef: originCertRef,
        borderPost,
      },
      vehicle,
      driver
    );
    if (!check.cleared) {
      await handleRunGateCheck();
      return;
    }

    await updateTripRecord(selectedTrip.id, { dispatchStatus: 'DISPATCHED' });
    const nextTrips = trips.map((t) =>
      t.id === selectedTrip.id ? { ...t, dispatchStatus: 'DISPATCHED' as const } : t
    );
    onTripsChanged(nextTrips);
    setGateResultMsg(`${selectedTrip.tripRef} released for dispatch to ${borderPost}.`);

    const logEntry: ActionLogRecord = {
      id: `log-${Date.now()}`,
      ownerId,
      actionType: 'TRIP_DISPATCHED',
      sourceEntityId: selectedTrip.id,
      summary: `${selectedTrip.tripRef} dispatched via ${borderPost} with BURS ${bursRef}`,
      payload: {
        action_type: 'TRIP_DISPATCHED',
        tripRef: selectedTrip.tripRef,
        bursReference: bursRef,
        borderPost,
      },
      createdAt: new Date().toISOString(),
    };
    await appendActionLog(logEntry);
    onLogAppended(logEntry);
  };

  const handleAcknowledgeAlert = async (alert: ComplianceAlertRecord) => {
    await updateComplianceAlert(alert.id, { status: 'ACKNOWLEDGED' });
    onAlertsChanged(
      alerts.map((a) => (a.id === alert.id ? { ...a, status: 'ACKNOWLEDGED' } : a))
    );
    const logEntry: ActionLogRecord = {
      id: `log-${Date.now()}`,
      ownerId,
      actionType: 'COMPLIANCE_ALERT_ACKNOWLEDGED',
      sourceEntityId: alert.id,
      summary: `Acknowledged ${alert.requirement} alert for ${alert.entityLabel}`,
      payload: {
        action_type: 'COMPLIANCE_ALERT_ACKNOWLEDGED',
        alertId: alert.id,
        requirement: alert.requirement,
        entityLabel: alert.entityLabel,
      },
      createdAt: new Date().toISOString(),
    };
    await appendActionLog(logEntry);
    onLogAppended(logEntry);
  };

  const handleMarkRenewed = async (alert: ComplianceAlertRecord) => {
    const newExpiry = format(addDays(new Date(), 365), 'yyyy-MM-dd');
    const newDays = daysUntil(newExpiry);

    if (alert.entityType === 'VEHICLE') {
      const patch =
        alert.requirement === 'COF'
          ? { cofExpiryDate: newExpiry }
          : alert.requirement === 'CBRTA_PERMIT'
            ? { cbrtaExpiryDate: newExpiry }
            : { yellowCardExpiryDate: newExpiry };
      await updateVehicleRecord(alert.entityId, patch);
      onVehiclesChanged(
        vehicles.map((v) => (v.id === alert.entityId ? { ...v, ...patch } : v))
      );
    } else if (alert.entityType === 'DRIVER') {
      const patch =
        alert.requirement === 'PDP'
          ? { pdpExpiryDate: newExpiry }
          : { passportExpiryDate: newExpiry };
      await updateDriverRecord(alert.entityId, patch);
      onDriversChanged(
        drivers.map((d) => (d.id === alert.entityId ? { ...d, ...patch } : d))
      );
    }

    await updateComplianceAlert(alert.id, {
      status: 'RESOLVED',
      expiryDate: newExpiry,
      daysRemaining: newDays,
      tier: 'OK',
    });
    onAlertsChanged(
      alerts.map((a) =>
        a.id === alert.id
          ? { ...a, status: 'RESOLVED', expiryDate: newExpiry, daysRemaining: newDays, tier: 'OK' }
          : a
      )
    );
  };

  const handleCopyGateCard = async () => {
    if (!gateCard) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(gateCard, null, 2));
      setCopiedCard(true);
      window.setTimeout(() => setCopiedCard(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      {selectedTrip && (
        <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-border-hairline flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-ink">
                Corridor Pre-Clearance Gate
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Enforces mandatory BURS PROCEED TO BORDER status and non-expired COF, PrDP, C-BRTA permit, and Yellow Card before dispatch
              </p>
            </div>
            <select
              value={selectedTrip.id}
              onChange={(e) => {
                const t = trips.find((x) => x.id === e.target.value);
                if (t) selectTrip(t);
              }}
              className="px-3 py-2 text-xs font-medium bg-surface border border-border-hairline rounded-md text-ink"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tripRef} · {t.origin} → {t.destination}
                </option>
              ))}
            </select>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Border Post</span>
                <select
                  value={borderPost}
                  onChange={(e) => setBorderPost(e.target.value as BorderPost)}
                  className="w-full px-3 py-2 text-sm border border-border-hairline rounded-md bg-surface text-ink"
                >
                  {(Object.keys(BORDER_POST_COORDS) as BorderPost[]).map((bp) => (
                    <option key={bp} value={bp}>
                      {BORDER_POST_COORDS[bp].label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">BURS / Customs Status</span>
                <select
                  value={bursStatus}
                  onChange={(e) => setBursStatus(e.target.value as BursStatus)}
                  className="w-full px-3 py-2 text-sm border border-border-hairline rounded-md bg-surface text-ink"
                >
                  <option value="PENDING">PENDING</option>
                  <option value="PROCEED_TO_BORDER">PROCEED TO BORDER</option>
                  <option value="HOLD">HOLD</option>
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">BURS Reference</span>
                <input
                  type="text"
                  value={bursRef}
                  onChange={(e) => setBursRef(e.target.value)}
                  placeholder="BURS-MD-2026-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono border border-border-hairline rounded-md bg-surface text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">SARS SAD500</span>
                <input
                  type="text"
                  value={sad500Ref}
                  onChange={(e) => setSad500Ref(e.target.value)}
                  placeholder="SAD500-JNB-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono border border-border-hairline rounded-md bg-surface text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Road Freight Manifest (RFM)</span>
                <input
                  type="text"
                  value={rfmRef}
                  onChange={(e) => setRfmRef(e.target.value)}
                  placeholder="RFM-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono border border-border-hairline rounded-md bg-surface text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">SADC Certificate of Origin</span>
                <input
                  type="text"
                  value={originCertRef}
                  onChange={(e) => setOriginCertRef(e.target.value)}
                  placeholder="SADC-CO-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono border border-border-hairline rounded-md bg-surface text-ink"
                />
              </label>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-3 pt-1">
                {canManageCompliance ? (
                  <>
                    <button
                      type="button"
                      disabled={gateBusy}
                      onClick={handleRunGateCheck}
                      className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      {gateBusy ? 'Checking Gate…' : 'Verify & Save Pre-Clearance'}
                    </button>
                    <button
                      type="button"
                      disabled={gateBusy}
                      onClick={handleDispatchTrip}
                      className="px-4 py-2 text-sm font-medium text-ink border border-border-hairline hover:bg-surface-muted rounded-md transition-colors whitespace-nowrap"
                    >
                      Release to Dispatch
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-ink-subtle">
                    Read-only view — only Owners, Dispatchers, and Compliance Officers can modify pre-clearance status.
                  </p>
                )}
                {onExportWaybill && (
                  <button
                    type="button"
                    onClick={() =>
                      onExportWaybill({
                        tripId: selectedTrip.id,
                        overrides: {
                          borderPost,
                          bursStatus,
                          bursReference: bursRef,
                          sad500Ref,
                          rfmRef,
                          sadcOriginCertRef: originCertRef,
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-brand border border-brand/30 bg-brand-soft/50 hover:bg-brand-soft rounded-md transition-colors whitespace-nowrap"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>Export Waybill PDF</span>
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col gap-3">
              {gateResultMsg && (
                <div
                  className={`px-4 py-3 rounded-md border text-xs flex items-start gap-2 ${
                    gateCard
                      ? 'bg-red-50 border-red-200 text-critical'
                      : 'bg-green-50 border-green-200 text-nominal'
                  }`}
                >
                  {gateCard ? (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="font-medium leading-relaxed">{gateResultMsg}</span>
                </div>
              )}

              {gateCard ? (
                <div className="bg-slate-950 text-slate-100 rounded-md p-3.5 overflow-x-auto">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono text-slate-400">
                      WhatsApp HOLD_PRE_CLEARANCE Payload
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyGateCard}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white"
                    >
                      {copiedCard ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCard ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono leading-relaxed max-h-60 overflow-y-auto">
                    {JSON.stringify(gateCard, null, 2)}
                  </pre>
                </div>
              ) : (
                <div className="h-full border border-dashed border-border-hairline rounded-md p-5 flex items-center justify-center text-center text-xs text-ink-muted">
                  Run a gate verification to inspect compliance status or emit a structured WhatsApp hold alert card.
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <FleetRecordsSection
        trips={trips}
        vehicles={vehicles}
        drivers={drivers}
        onOpenModal={onOpenFleetModal}
        onExportWaybill={onExportWaybill}
        canCreateTrip={canCreateTrip}
        canEditTrip={canEditTrip}
        canManageVehiclesDrivers={canManageVehiclesDrivers}
      />

      <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-border-hairline flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-ink">
            30 / 14 / 3-Day Compliance Alerts
          </h2>
          <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md overflow-x-auto">
            {(
              [
                ['ALL', 'All Alerts'],
                ['3_DAY', '≤ 3 Days'],
                ['14_DAY', '≤ 14 Days'],
                ['30_DAY', '≤ 30 Days'],
                ['BURS', 'BURS Gates'],
              ] as Array<[FilterMode, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  filter === key ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-xs text-ink-muted font-medium">
                <th className="py-2.5 px-4">Entity</th>
                <th className="py-2.5 px-4">Requirement</th>
                <th className="py-2.5 px-4">Tier</th>
                <th className="py-2.5 px-4 text-right">Expiry</th>
                <th className="py-2.5 px-4 text-right">Days Left</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-[13px]">
              {filteredAlerts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-ink-muted">
                    No compliance alerts match this filter.
                  </td>
                </tr>
              ) : (
                filteredAlerts.map((alert) => (
                  <tr key={alert.id} className="hover:bg-canvas/70">
                    <td className="py-3 px-4 font-medium text-ink">{alert.entityLabel}</td>
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted">
                      {alert.requirement.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          alert.tier === 'OVERDUE' || alert.tier === '3_DAY'
                            ? 'text-critical'
                            : alert.tier === '14_DAY'
                              ? 'text-warning'
                              : alert.tier === 'OK'
                                ? 'text-nominal'
                                : 'text-ink-muted'
                        }`}
                      >
                        {alert.tier.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted">
                      {alert.expiryDate}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink">
                      {alert.daysRemaining}d
                    </td>
                    <td className="py-3 px-4 text-xs text-ink-muted">{alert.status}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {alert.status !== 'RESOLVED' && canManageCompliance && (
                        <div className="inline-flex items-center gap-3 text-xs font-medium">
                          {alert.status === 'OPEN' && (
                            <button
                              type="button"
                              onClick={() => handleAcknowledgeAlert(alert)}
                              className="text-ink-muted hover:text-ink"
                            >
                              Acknowledge
                            </button>
                          )}
                          {alert.requirement !== 'BURS_PRE_CLEARANCE' && (
                            <button
                              type="button"
                              onClick={() => handleMarkRenewed(alert)}
                              className="text-brand hover:underline"
                            >
                              Renewed +1yr
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
