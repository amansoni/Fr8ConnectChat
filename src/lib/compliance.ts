import type {
  ComplianceAlertRecord,
  ComplianceTier,
  DriverRecord,
  TripRecord,
  VehicleRecord,
} from '../../shared/types.ts';
import { buildComplianceExpiryCard } from '../../shared/whatsappCardEngine.ts';

export function daysUntil(dateStr: string): number {
  if (!dateStr) return -999;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return -999;
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function classifyTier(days: number): ComplianceTier {
  if (days < 0) return 'OVERDUE';
  if (days <= 3) return '3_DAY';
  if (days <= 14) return '14_DAY';
  if (days <= 30) return '30_DAY';
  return 'OK';
}

export function evaluatePreClearance(
  trip: TripRecord,
  vehicle: VehicleRecord | undefined,
  driver: DriverRecord | undefined
): { cleared: boolean; missingItems: string[] } {
  const missing: string[] = [];

  if (trip.bursStatus !== 'PROCEED_TO_BORDER' || !trip.bursReference.trim()) {
    missing.push('BURS PROCEED TO BORDER reference pending');
  }
  if (!trip.sad500Ref.trim()) missing.push('SARS SAD500 export declaration');
  if (!trip.rfmRef.trim()) missing.push('Road Freight Manifest (RFM)');
  if (!trip.sadcOriginCertRef.trim()) missing.push('SADC Certificate of Origin');

  if (!vehicle) {
    missing.push('Assigned vehicle missing');
  } else {
    if (daysUntil(vehicle.cofExpiryDate) < 0) {
      missing.push(`COF expired (${vehicle.cofExpiryDate})`);
    }
    if (daysUntil(vehicle.cbrtaExpiryDate) < 0) {
      missing.push(`C-BRTA permit expired (${vehicle.cbrtaExpiryDate})`);
    }
    if (daysUntil(vehicle.yellowCardExpiryDate) < 0) {
      missing.push(`SADC Yellow Card expired (${vehicle.yellowCardExpiryDate})`);
    }
  }

  if (!driver) {
    missing.push('Assigned driver missing');
  } else {
    if (daysUntil(driver.pdpExpiryDate) < 0) {
      missing.push(`PrDP / PDP expired (${driver.pdpExpiryDate})`);
    }
    if (daysUntil(driver.passportExpiryDate) < 0) {
      missing.push(`Passport expired (${driver.passportExpiryDate})`);
    }
  }

  return { cleared: missing.length === 0, missingItems: missing };
}

export function deriveComplianceAlerts(
  ownerId: string,
  vehicles: VehicleRecord[],
  drivers: DriverRecord[],
  trips: TripRecord[]
): ComplianceAlertRecord[] {
  const alerts: ComplianceAlertRecord[] = [];
  const driverByVeh: Record<string, DriverRecord> = {};
  drivers.forEach((d) => {
    if (d.assignedVehicleId) driverByVeh[d.assignedVehicleId] = d;
  });

  vehicles.forEach((v) => {
    const phone = driverByVeh[v.id]?.whatsappNumber || '+27820001000';
    const items: Array<{ req: ComplianceAlertRecord['requirement']; date: string }> = [
      { req: 'COF', date: v.cofExpiryDate },
      { req: 'CBRTA_PERMIT', date: v.cbrtaExpiryDate },
      { req: 'YELLOW_CARD', date: v.yellowCardExpiryDate },
    ];
    items.forEach((item) => {
      const days = daysUntil(item.date);
      const tier = classifyTier(days);
      if (tier !== 'OK') {
        const id = `alt-${v.id}-${item.req.toLowerCase()}`;
        alerts.push({
          id,
          ownerId,
          entityType: 'VEHICLE',
          entityId: v.id,
          entityLabel: v.registration,
          requirement: item.req,
          tier,
          expiryDate: item.date,
          daysRemaining: days,
          status: 'OPEN',
          whatsappAlertCard: buildComplianceExpiryCard({
            alertId: id,
            entityLabel: v.registration,
            requirement: item.req,
            daysRemaining: days,
            expiryDate: item.date,
            recipientPhone: phone,
          }),
        });
      }
    });
  });

  drivers.forEach((d) => {
    const items: Array<{ req: ComplianceAlertRecord['requirement']; date: string }> = [
      { req: 'PDP', date: d.pdpExpiryDate },
      { req: 'PASSPORT', date: d.passportExpiryDate },
    ];
    items.forEach((item) => {
      const days = daysUntil(item.date);
      const tier = classifyTier(days);
      if (tier !== 'OK') {
        const id = `alt-${d.id}-${item.req.toLowerCase()}`;
        alerts.push({
          id,
          ownerId,
          entityType: 'DRIVER',
          entityId: d.id,
          entityLabel: d.fullName,
          requirement: item.req,
          tier,
          expiryDate: item.date,
          daysRemaining: days,
          status: 'OPEN',
          whatsappAlertCard: buildComplianceExpiryCard({
            alertId: id,
            entityLabel: d.fullName,
            requirement: item.req,
            daysRemaining: days,
            expiryDate: item.date,
            recipientPhone: d.whatsappNumber,
          }),
        });
      }
    });
  });

  trips.forEach((t) => {
    if (t.bursStatus !== 'PROCEED_TO_BORDER') {
      const v = vehicles.find((veh) => veh.id === t.vehicleId);
      const d = drivers.find((drv) => drv.id === t.driverId);
      const id = `alt-${t.id}-burs`;
      alerts.push({
        id,
        ownerId,
        entityType: 'TRIP',
        entityId: t.id,
        entityLabel: `${t.tripRef} · ${v?.registration ?? t.vehicleId}`,
        requirement: 'BURS_PRE_CLEARANCE',
        tier: t.bursStatus === 'HOLD' ? '3_DAY' : '14_DAY',
        expiryDate: new Date().toISOString().slice(0, 10),
        daysRemaining: t.bursStatus === 'HOLD' ? 0 : 2,
        status: 'OPEN',
        whatsappAlertCard: buildComplianceExpiryCard({
          alertId: id,
          entityLabel: t.tripRef,
          requirement: 'BURS_PRE_CLEARANCE',
          daysRemaining: t.bursStatus === 'HOLD' ? 0 : 1,
          expiryDate: new Date().toISOString().slice(0, 10),
          recipientPhone: d?.whatsappNumber || '+27820001000',
        }),
      });
    }
  });

  return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}
