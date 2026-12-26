import { useState } from 'react';
import { FileDown, Pencil, Plus } from 'lucide-react';
import type {
  DriverRecord,
  TripRecord,
  VehicleRecord,
} from '../../shared/types.ts';
import type { FleetEntityModalState } from './FleetDirectoryModal.tsx';
import type { WaybillModalState } from './WaybillExportModal.tsx';

type DirectoryTab = 'TRIPS' | 'VEHICLES' | 'DRIVERS';

interface FleetRecordsSectionProps {
  trips: TripRecord[];
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  onOpenModal: (modal: FleetEntityModalState) => void;
  onExportWaybill?: (modal: WaybillModalState) => void;
  canCreateTrip?: boolean;
  canEditTrip?: boolean;
  canManageVehiclesDrivers?: boolean;
}

export function FleetRecordsSection({
  trips,
  vehicles,
  drivers,
  onOpenModal,
  onExportWaybill,
  canCreateTrip = true,
  canEditTrip = true,
  canManageVehiclesDrivers = true,
}: FleetRecordsSectionProps) {
  const [tab, setTab] = useState<DirectoryTab>('TRIPS');

  const handleCreate = () => {
    if (tab === 'VEHICLES') onOpenModal({ kind: 'VEHICLE' });
    else if (tab === 'DRIVERS') onOpenModal({ kind: 'DRIVER' });
    else onOpenModal({ kind: 'TRIP' });
  };

  return (
    <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border-hairline flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Fleet Directory</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Create and edit cross-border trips, trucks, and drivers — expiry dates sync straight into compliance alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md">
            {(
              [
                ['TRIPS', `Trips (${trips.length})`],
                ['VEHICLES', `Vehicles (${vehicles.length})`],
                ['DRIVERS', `Drivers (${drivers.length})`],
              ] as Array<[DirectoryTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  tab === id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {((tab === 'TRIPS' && canCreateTrip) ||
            ((tab === 'VEHICLES' || tab === 'DRIVERS') && canManageVehiclesDrivers)) && (
            <button
              type="button"
              onClick={handleCreate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {tab === 'VEHICLES'
                  ? 'New Vehicle'
                  : tab === 'DRIVERS'
                    ? 'New Driver'
                    : 'New Trip'}
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        {tab === 'TRIPS' && (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-xs text-ink-muted font-medium">
                <th className="py-2.5 px-4">Trip</th>
                <th className="py-2.5 px-4">Rig / Driver</th>
                <th className="py-2.5 px-4">Route &amp; Border</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Distance</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-[13px]">
              {trips.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-ink-muted">
                    No trips yet. Add a vehicle and driver first, then create your first cross-border trip.
                  </td>
                </tr>
              ) : (
                trips.map((trip) => {
                  const v = vehicles.find((x) => x.id === trip.vehicleId);
                  const d = drivers.find((x) => x.id === trip.driverId);
                  return (
                    <tr key={trip.id} className="hover:bg-canvas/60">
                      <td className="py-3 px-4 font-mono font-medium text-ink whitespace-nowrap">
                        {trip.tripRef}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-ink">{v?.registration ?? '—'}</div>
                        <div className="text-xs text-ink-muted">{d?.fullName ?? '—'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-ink">
                          {trip.origin} → {trip.destination}
                        </div>
                        <div className="text-xs text-ink-muted">{trip.borderPost}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs font-mono text-ink-muted">
                        {trip.dispatchStatus} · {trip.bursStatus}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                        {trip.routeDistanceKm} km
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {onExportWaybill && (
                            <button
                              type="button"
                              onClick={() => onExportWaybill({ tripId: trip.id })}
                              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                            >
                              <FileDown className="w-3 h-3" />
                              <span>Waybill</span>
                            </button>
                          )}
                          {canEditTrip && (
                            <button
                              type="button"
                              onClick={() => onOpenModal({ kind: 'TRIP', existing: trip })}
                              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}

        {tab === 'VEHICLES' && (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-xs text-ink-muted font-medium">
                <th className="py-2.5 px-4">Registration</th>
                <th className="py-2.5 px-4">Make / Corridor</th>
                <th className="py-2.5 px-4">C-BRTA Permit</th>
                <th className="py-2.5 px-4 text-right">COF Expiry</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-[13px]">
              {vehicles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-ink-muted">
                    No vehicles added yet. Click <strong>New Vehicle</strong> to register a truck.
                  </td>
                </tr>
              ) : (
                vehicles.map((veh) => (
                  <tr key={veh.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4 font-mono font-medium text-ink whitespace-nowrap">
                      {veh.registration}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-ink">{veh.makeModel}</div>
                      <div className="text-xs text-ink-muted">{veh.corridor}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                      {veh.cbrtaPermitNo}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                      {veh.cofExpiryDate}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs font-medium text-ink-muted">
                      <span
                        className={
                          veh.status === 'active'
                            ? 'text-nominal'
                            : veh.status === 'border_hold'
                              ? 'text-critical'
                              : 'text-warning'
                        }
                      >
                        {veh.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canManageVehiclesDrivers && (
                        <button
                          type="button"
                          onClick={() => onOpenModal({ kind: 'VEHICLE', existing: veh })}
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'DRIVERS' && (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-xs text-ink-muted font-medium">
                <th className="py-2.5 px-4">Driver</th>
                <th className="py-2.5 px-4">WhatsApp</th>
                <th className="py-2.5 px-4">Assigned Rig</th>
                <th className="py-2.5 px-4 text-right">PrDP Expiry</th>
                <th className="py-2.5 px-4 text-right">Passport Expiry</th>
                <th className="py-2.5 px-4 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-[13px]">
              {drivers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-ink-muted">
                    No drivers added yet. Click <strong>New Driver</strong> to add a driver profile.
                  </td>
                </tr>
              ) : (
                drivers.map((drv) => {
                  const veh = vehicles.find((x) => x.id === drv.assignedVehicleId);
                  return (
                    <tr key={drv.id} className="hover:bg-canvas/60">
                      <td className="py-3 px-4 font-medium text-ink whitespace-nowrap">
                        {drv.fullName}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                        {drv.whatsappNumber}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                        {veh?.registration ?? 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                        {drv.pdpExpiryDate}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                        {drv.passportExpiryDate}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManageVehiclesDrivers && (
                          <button
                            type="button"
                            onClick={() => onOpenModal({ kind: 'DRIVER', existing: drv })}
                            className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
