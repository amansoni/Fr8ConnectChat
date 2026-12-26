import { useState, type FormEvent } from 'react';
import { addDays, format } from 'date-fns';
import { AlertTriangle, X } from 'lucide-react';
import {
  BORDER_POST_COORDS,
  SADC_HUB_COORDS,
  type BorderPost,
  type BursStatus,
  type DispatchStatus,
  type DriverRecord,
  type TripRecord,
  type VehicleRecord,
  type VehicleStatus,
} from '../../shared/types.ts';

export type FleetEntityModalState =
  | { kind: 'VEHICLE'; existing?: VehicleRecord }
  | { kind: 'DRIVER'; existing?: DriverRecord }
  | { kind: 'TRIP'; existing?: TripRecord };

interface FleetDirectoryModalProps {
  ownerId: string;
  modal: FleetEntityModalState;
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  onClose: () => void;
  onSaveVehicle: (record: VehicleRecord, isEdit: boolean) => Promise<void>;
  onSaveDriver: (record: DriverRecord, isEdit: boolean) => Promise<void>;
  onSaveTrip: (record: TripRecord, isEdit: boolean) => Promise<void>;
}

function defaultFutureDate(days: number): string {
  return format(addDays(new Date(), days), 'yyyy-MM-dd');
}

function makeScopedId(prefix: string, ownerId: string): string {
  const scope = ownerId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'user';
  return `${prefix}-${scope}-${Date.now()}`;
}

const HUB_NAMES = Object.keys(SADC_HUB_COORDS);
const BORDER_POSTS = Object.keys(BORDER_POST_COORDS) as BorderPost[];

export function FleetDirectoryModal({
  ownerId,
  modal,
  vehicles,
  drivers,
  onClose,
  onSaveVehicle,
  onSaveDriver,
  onSaveTrip,
}: FleetDirectoryModalProps) {
  const isEdit = Boolean(modal.existing);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Vehicle form state
  const existingV = modal.kind === 'VEHICLE' ? modal.existing : undefined;
  const [vReg, setVReg] = useState(existingV?.registration ?? '');
  const [vMake, setVMake] = useState(existingV?.makeModel ?? '');
  const [vCorridor, setVCorridor] = useState(
    existingV?.corridor ?? 'N1 / A1 Gauteng–Gaborone'
  );
  const [vStatus, setVStatus] = useState<VehicleStatus>(existingV?.status ?? 'active');
  const [vCof, setVCof] = useState(existingV?.cofExpiryDate ?? defaultFutureDate(180));
  const [vCbrtaNo, setVCbrtaNo] = useState(existingV?.cbrtaPermitNo ?? '');
  const [vCbrtaExp, setVCbrtaExp] = useState(
    existingV?.cbrtaExpiryDate ?? defaultFutureDate(180)
  );
  const [vYellowExp, setVYellowExp] = useState(
    existingV?.yellowCardExpiryDate ?? defaultFutureDate(180)
  );
  const [vLat, setVLat] = useState(String(existingV?.lastGpsLat ?? -26.2286));
  const [vLng, setVLng] = useState(String(existingV?.lastGpsLng ?? 28.0816));

  // Driver form state
  const existingD = modal.kind === 'DRIVER' ? modal.existing : undefined;
  const [dName, setDName] = useState(existingD?.fullName ?? '');
  const [dPhone, setDPhone] = useState(existingD?.whatsappNumber ?? '+27');
  const [dVehicleId, setDVehicleId] = useState(existingD?.assignedVehicleId ?? '');
  const [dPdp, setDPdp] = useState(existingD?.pdpExpiryDate ?? defaultFutureDate(180));
  const [dPassport, setDPassport] = useState(
    existingD?.passportExpiryDate ?? defaultFutureDate(365)
  );
  const [dMedical, setDMedical] = useState(
    existingD?.medicalExpiryDate ?? defaultFutureDate(365)
  );

  // Trip form state
  const existingT = modal.kind === 'TRIP' ? modal.existing : undefined;
  const [tRef, setTRef] = useState(existingT?.tripRef ?? `KD-${Math.floor(4810 + (Date.now() % 900))}`);
  const [tVehicleId, setTVehicleId] = useState(existingT?.vehicleId ?? vehicles[0]?.id ?? '');
  const [tDriverId, setTDriverId] = useState(existingT?.driverId ?? drivers[0]?.id ?? '');
  const [tOrigin, setTOrigin] = useState(existingT?.origin ?? HUB_NAMES[0]);
  const [tDestination, setTDestination] = useState(existingT?.destination ?? HUB_NAMES[2]);
  const [tBorder, setTBorder] = useState<BorderPost>(
    existingT?.borderPost ?? "Groblersbrug/Martin's Drift"
  );
  const [tCargo, setTCargo] = useState(existingT?.cargoSummary ?? '');
  const [tBursStatus, setTBursStatus] = useState<BursStatus>(existingT?.bursStatus ?? 'PENDING');
  const [tDispatchStatus, setTDispatchStatus] = useState<DispatchStatus>(
    existingT?.dispatchStatus ?? 'PRE_CLEARANCE'
  );
  const [tBursRef, setTBursRef] = useState(existingT?.bursReference ?? '');
  const [tSad500, setTSad500] = useState(existingT?.sad500Ref ?? '');
  const [tRfm, setTRfm] = useState(existingT?.rfmRef ?? '');
  const [tOriginCert, setTOriginCert] = useState(existingT?.sadcOriginCertRef ?? '');
  const [tDistKm, setTDistKm] = useState(String(existingT?.routeDistanceKm ?? 560));
  const [tDurMin, setTDurMin] = useState(String(existingT?.routeDurationMin ?? 450));
  const [tEta, setTEta] = useState(existingT?.etaLabel ?? 'Pending');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);

    try {
      if (modal.kind === 'VEHICLE') {
        const reg = vReg.trim();
        const make = vMake.trim();
        const corridor = vCorridor.trim();
        const permitNo = vCbrtaNo.trim();
        const lat = Number(vLat);
        const lng = Number(vLng);

        if (!reg || reg.length > 32) throw new Error('Registration must be 1–32 characters.');
        if (!make || make.length > 120) throw new Error('Make & model must be 1–120 characters.');
        if (!corridor || corridor.length > 120) throw new Error('Corridor must be 1–120 characters.');
        if (!permitNo || permitNo.length > 64) throw new Error('C-BRTA permit no. must be 1–64 characters.');
        if (!vCof || !vCbrtaExp || !vYellowExp) throw new Error('All three expiry dates are required.');
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('GPS coordinates must be valid numbers.');

        const record: VehicleRecord = {
          id: existingV?.id ?? makeScopedId('veh', ownerId),
          ownerId,
          registration: existingV ? existingV.registration : reg,
          makeModel: existingV ? existingV.makeModel : make,
          corridor,
          cofExpiryDate: vCof,
          cbrtaPermitNo: permitNo,
          cbrtaExpiryDate: vCbrtaExp,
          yellowCardExpiryDate: vYellowExp,
          lastGpsLat: lat,
          lastGpsLng: lng,
          heading: existingV?.heading ?? 0,
          status: vStatus,
        };
        await onSaveVehicle(record, isEdit);
      } else if (modal.kind === 'DRIVER') {
        const name = dName.trim();
        const phone = dPhone.trim();

        if (!name || name.length > 120) throw new Error('Full name must be 1–120 characters.');
        if (phone.length < 4 || phone.length > 32) throw new Error('WhatsApp number must be 4–32 characters.');
        if (!dPdp || !dPassport || !dMedical) throw new Error('All three compliance expiry dates are required.');

        const record: DriverRecord = {
          id: existingD?.id ?? makeScopedId('drv', ownerId),
          ownerId,
          fullName: name,
          whatsappNumber: phone,
          pdpExpiryDate: dPdp,
          passportExpiryDate: dPassport,
          medicalExpiryDate: dMedical,
          assignedVehicleId: dVehicleId,
        };
        await onSaveDriver(record, isEdit);
      } else {
        const ref = tRef.trim();
        const cargo = tCargo.trim();
        const distKm = Math.max(0, Math.round(Number(tDistKm) || 0));
        const durMin = Math.max(0, Math.round(Number(tDurMin) || 0));

        if (!isEdit) {
          if (!ref || ref.length > 64) throw new Error('Trip reference must be 1–64 characters.');
          if (!tVehicleId) throw new Error('Select a vehicle (add one in Vehicles if none exist).');
          if (!tDriverId) throw new Error('Select a driver (add one in Drivers if none exist).');
          if (!cargo || cargo.length > 200) throw new Error('Cargo summary must be 1–200 characters.');
        }

        const originCoords = SADC_HUB_COORDS[tOrigin] ?? { lat: -26.2286, lng: 28.0816 };
        const destCoords = SADC_HUB_COORDS[tDestination] ?? { lat: -24.6581, lng: 25.9122 };

        const record: TripRecord = {
          id: existingT?.id ?? makeScopedId('trp', ownerId),
          ownerId,
          tripRef: existingT ? existingT.tripRef : ref,
          vehicleId: existingT ? existingT.vehicleId : tVehicleId,
          driverId: existingT ? existingT.driverId : tDriverId,
          origin: existingT ? existingT.origin : tOrigin,
          originLat: existingT ? existingT.originLat : originCoords.lat,
          originLng: existingT ? existingT.originLng : originCoords.lng,
          borderPost: tBorder,
          destination: existingT ? existingT.destination : tDestination,
          destinationLat: existingT ? existingT.destinationLat : destCoords.lat,
          destinationLng: existingT ? existingT.destinationLng : destCoords.lng,
          cargoSummary: existingT ? existingT.cargoSummary : cargo,
          bursStatus: tBursStatus,
          bursReference: tBursRef.trim().slice(0, 64),
          sad500Ref: tSad500.trim().slice(0, 64),
          rfmRef: tRfm.trim().slice(0, 64),
          sadcOriginCertRef: tOriginCert.trim().slice(0, 64),
          dispatchStatus: tDispatchStatus,
          etaLabel: tEta.trim().slice(0, 64),
          routeDistanceKm: distKm,
          routeDurationMin: durMin,
        };
        await onSaveTrip(record, isEdit);
      }

      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save record.');
    } finally {
      setSaving(false);
    }
  };

  const title =
    modal.kind === 'VEHICLE'
      ? isEdit
        ? `Edit Vehicle · ${existingV?.registration}`
        : 'New Vehicle'
      : modal.kind === 'DRIVER'
        ? isEdit
          ? `Edit Driver · ${existingD?.fullName}`
          : 'New Driver'
        : isEdit
          ? `Edit Trip · ${existingT?.tripRef}`
          : 'New Cross-Border Trip';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-surface border border-border-hairline rounded-lg w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="px-5 py-4 border-b border-border-hairline flex items-center justify-between gap-4">
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1 text-ink-muted hover:text-ink rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {modal.kind === 'VEHICLE' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Registration</span>
                <input
                  type="text"
                  value={vReg}
                  disabled={isEdit}
                  onChange={(e) => setVReg(e.target.value)}
                  maxLength={32}
                  placeholder="KJ 442 GP"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Status</span>
                <select
                  value={vStatus}
                  onChange={(e) => setVStatus(e.target.value as VehicleStatus)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
                >
                  <option value="active">Active</option>
                  <option value="border_hold">Border Hold</option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-ink-muted mb-1">Make &amp; Model</span>
                <input
                  type="text"
                  value={vMake}
                  disabled={isEdit}
                  onChange={(e) => setVMake(e.target.value)}
                  maxLength={120}
                  placeholder="Scania R500 Interlink"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-ink-muted mb-1">Primary Corridor</span>
                <input
                  type="text"
                  value={vCorridor}
                  onChange={(e) => setVCorridor(e.target.value)}
                  maxLength={120}
                  placeholder="N1 / A1 Gauteng–Gaborone"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">C-BRTA Permit No.</span>
                <input
                  type="text"
                  value={vCbrtaNo}
                  onChange={(e) => setVCbrtaNo(e.target.value)}
                  maxLength={64}
                  placeholder="CBR-BW-88412"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">C-BRTA Expiry</span>
                <input
                  type="date"
                  value={vCbrtaExp}
                  onChange={(e) => setVCbrtaExp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">COF Expiry</span>
                <input
                  type="date"
                  value={vCof}
                  onChange={(e) => setVCof(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Yellow Card Expiry</span>
                <input
                  type="date"
                  value={vYellowExp}
                  onChange={(e) => setVYellowExp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Last GPS Latitude</span>
                <input
                  type="number"
                  step="any"
                  value={vLat}
                  onChange={(e) => setVLat(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Last GPS Longitude</span>
                <input
                  type="number"
                  step="any"
                  value={vLng}
                  onChange={(e) => setVLng(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              {isEdit && (
                <p className="sm:col-span-2 text-[11px] text-ink-subtle">
                  Registration and make/model are locked after creation to preserve audit integrity.
                </p>
              )}
            </div>
          )}

          {modal.kind === 'DRIVER' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-ink-muted mb-1">Full Name</span>
                <input
                  type="text"
                  value={dName}
                  onChange={(e) => setDName(e.target.value)}
                  maxLength={120}
                  placeholder="Thabo Mokoena"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">WhatsApp Number (E.164)</span>
                <input
                  type="text"
                  value={dPhone}
                  onChange={(e) => setDPhone(e.target.value)}
                  maxLength={32}
                  placeholder="+27824419012"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Assigned Vehicle</span>
                <select
                  value={dVehicleId}
                  onChange={(e) => setDVehicleId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
                >
                  <option value="">Unassigned</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.registration} · {v.makeModel}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">PrDP / PDP Expiry</span>
                <input
                  type="date"
                  value={dPdp}
                  onChange={(e) => setDPdp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Passport Expiry</span>
                <input
                  type="date"
                  value={dPassport}
                  onChange={(e) => setDPassport(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-ink-muted mb-1">Medical Certificate Expiry</span>
                <input
                  type="date"
                  value={dMedical}
                  onChange={(e) => setDMedical(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>
            </div>
          )}

          {modal.kind === 'TRIP' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Trip Reference</span>
                <input
                  type="text"
                  value={tRef}
                  disabled={isEdit}
                  onChange={(e) => setTRef(e.target.value)}
                  maxLength={64}
                  placeholder="KD-4812"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Border Post</span>
                <select
                  value={tBorder}
                  onChange={(e) => setTBorder(e.target.value as BorderPost)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
                >
                  {BORDER_POSTS.map((bp) => (
                    <option key={bp} value={bp}>
                      {BORDER_POST_COORDS[bp].label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Vehicle</span>
                <select
                  value={tVehicleId}
                  disabled={isEdit}
                  onChange={(e) => setTVehicleId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                >
                  {vehicles.length === 0 ? (
                    <option value="">No vehicles yet</option>
                  ) : (
                    vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.registration} · {v.makeModel}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Driver</span>
                <select
                  value={tDriverId}
                  disabled={isEdit}
                  onChange={(e) => setTDriverId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                >
                  {drivers.length === 0 ? (
                    <option value="">No drivers yet</option>
                  ) : (
                    drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Origin Hub</span>
                <select
                  value={tOrigin}
                  disabled={isEdit}
                  onChange={(e) => setTOrigin(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                >
                  {HUB_NAMES.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Destination Hub</span>
                <select
                  value={tDestination}
                  disabled={isEdit}
                  onChange={(e) => setTDestination(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                >
                  {HUB_NAMES.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-ink-muted mb-1">Cargo Summary</span>
                <input
                  type="text"
                  value={tCargo}
                  disabled={isEdit}
                  onChange={(e) => setTCargo(e.target.value)}
                  maxLength={200}
                  placeholder="30t Palletized Building Materials"
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink disabled:bg-canvas disabled:text-ink-muted"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Dispatch Status</span>
                <select
                  value={tDispatchStatus}
                  onChange={(e) => setTDispatchStatus(e.target.value as DispatchStatus)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
                >
                  <option value="PRE_CLEARANCE">Pre-Clearance</option>
                  <option value="DISPATCHED">Dispatched</option>
                  <option value="IN_TRANSIT">In Transit</option>
                  <option value="DELIVERED">Delivered</option>
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">BURS Status</span>
                <select
                  value={tBursStatus}
                  onChange={(e) => setTBursStatus(e.target.value as BursStatus)}
                  className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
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
                  value={tBursRef}
                  onChange={(e) => setTBursRef(e.target.value)}
                  maxLength={64}
                  placeholder="BURS-MD-2026-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">SARS SAD500</span>
                <input
                  type="text"
                  value={tSad500}
                  onChange={(e) => setTSad500(e.target.value)}
                  maxLength={64}
                  placeholder="SAD500-JNB-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">RFM Reference</span>
                <input
                  type="text"
                  value={tRfm}
                  onChange={(e) => setTRfm(e.target.value)}
                  maxLength={64}
                  placeholder="RFM-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">SADC Origin Cert</span>
                <input
                  type="text"
                  value={tOriginCert}
                  onChange={(e) => setTOriginCert(e.target.value)}
                  maxLength={64}
                  placeholder="SADC-CO-XXXXX"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">Distance (km)</span>
                <input
                  type="number"
                  min={0}
                  value={tDistKm}
                  onChange={(e) => setTDistKm(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">ETA Label</span>
                <input
                  type="text"
                  value={tEta}
                  onChange={(e) => setTEta(e.target.value)}
                  maxLength={64}
                  placeholder="3h 20m"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-ink-muted mb-1">Estimated Drive Duration (minutes)</span>
                <input
                  type="number"
                  min={0}
                  value={tDurMin}
                  onChange={(e) => setTDurMin(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-surface border border-border-hairline rounded-md text-ink"
                />
              </label>

              {isEdit && (
                <p className="sm:col-span-2 text-[11px] text-ink-subtle">
                  Trip ref, assigned vehicle/driver, hubs, and cargo summary are locked after creation to preserve audit integrity.
                </p>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-critical flex items-start gap-2 break-words">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="pt-3 border-t border-border-hairline flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
