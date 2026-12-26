import type {
  ExtractedDocumentRecord,
  ExtractedField,
  TripRecord,
} from '../../shared/types.ts';

export interface FuelCheckPrefs {
  benchmarkLPer100Km: number;
  varianceAlertPct: number;
  maxTankCapacityL: number;
  referencePricePerL: number;
}

export type FuelRiskLevel = 'NOMINAL' | 'WARNING' | 'CRITICAL';

export interface FuelAnomalyFlag {
  code:
    | 'RECEIPT_MATH_MISMATCH'
    | 'TANK_OVERFILL'
    | 'EXCESS_BURN_RATE'
    | 'UNIT_PRICE_SPIKE'
    | 'DUPLICATE_RECEIPT'
    | 'ODOMETER_ROLLBACK'
    | 'LOW_CONFIDENCE_FUEL'
    | 'UNMATCHED_DISTANCE';
  severity: 'WARNING' | 'CRITICAL';
  message: string;
}

export interface FuelDocketAnalysis {
  docId: string;
  tripId: string;
  tripRef: string;
  vehicleReg: string;
  driverName: string;
  receiptNo: string;
  receiptDate: string;
  stationName: string;
  litres: number | null;
  unitPrice: number | null;
  totalAmount: number | null;
  odometerKm: number | null;
  distanceKm: number | null;
  distanceSource: 'ODOMETER_DELTA' | 'TRIP_LEG' | 'NONE';
  expectedLitres: number | null;
  varianceLitres: number | null;
  variancePct: number | null;
  burnRateLPer100Km: number | null;
  estimatedExcessZar: number;
  riskLevel: FuelRiskLevel;
  flags: FuelAnomalyFlag[];
  billingStage: ExtractedDocumentRecord['billingStage'];
}

export interface FuelFleetSummary {
  docketCount: number;
  totalLitres: number;
  totalSpendZar: number;
  flaggedCount: number;
  criticalCount: number;
  estimatedExcessLitres: number;
  estimatedExcessZar: number;
}

export const FUEL_PREFS_KEY = 'kd_fuel_check_prefs_v1';

export const DEFAULT_FUEL_PREFS: FuelCheckPrefs = {
  benchmarkLPer100Km: 50,
  varianceAlertPct: 20,
  maxTankCapacityL: 1200,
  referencePricePerL: 21.5,
};

export function loadFuelPrefs(): FuelCheckPrefs {
  try {
    const raw = window.localStorage.getItem(FUEL_PREFS_KEY);
    if (!raw) return DEFAULT_FUEL_PREFS;
    const parsed = JSON.parse(raw) as Partial<FuelCheckPrefs>;
    return {
      benchmarkLPer100Km:
        typeof parsed.benchmarkLPer100Km === 'number' &&
        parsed.benchmarkLPer100Km >= 15 &&
        parsed.benchmarkLPer100Km <= 150
          ? parsed.benchmarkLPer100Km
          : DEFAULT_FUEL_PREFS.benchmarkLPer100Km,
      varianceAlertPct:
        typeof parsed.varianceAlertPct === 'number' &&
        parsed.varianceAlertPct >= 5 &&
        parsed.varianceAlertPct <= 100
          ? parsed.varianceAlertPct
          : DEFAULT_FUEL_PREFS.varianceAlertPct,
      maxTankCapacityL:
        typeof parsed.maxTankCapacityL === 'number' &&
        parsed.maxTankCapacityL >= 100 &&
        parsed.maxTankCapacityL <= 3000
          ? parsed.maxTankCapacityL
          : DEFAULT_FUEL_PREFS.maxTankCapacityL,
      referencePricePerL:
        typeof parsed.referencePricePerL === 'number' &&
        parsed.referencePricePerL >= 5 &&
        parsed.referencePricePerL <= 100
          ? parsed.referencePricePerL
          : DEFAULT_FUEL_PREFS.referencePricePerL,
    };
  } catch {
    return DEFAULT_FUEL_PREFS;
  }
}

export function saveFuelPrefs(prefs: FuelCheckPrefs): void {
  try {
    window.localStorage.setItem(FUEL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage unavailable
  }
}

function parseNum(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function findField(fields: ExtractedField[], keys: string[]): ExtractedField | undefined {
  const lower = keys.map((k) => k.toLowerCase());
  return fields.find(
    (f) =>
      lower.includes(f.key.toLowerCase()) ||
      lower.some((lk) => f.label.toLowerCase().includes(lk))
  );
}

export function analyzeFuelDockets(
  documents: ExtractedDocumentRecord[],
  trips: TripRecord[],
  prefs: FuelCheckPrefs
): { rows: FuelDocketAnalysis[]; summary: FuelFleetSummary } {
  const tripMap = new Map(trips.map((t) => [t.id, t]));
  const dieselDocs = documents
    .filter((d) => d.docType === 'DIESEL_DOCKET')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // Track previous readings per vehicle for odometer delta & duplicate detection
  const lastOdoByVehicle = new Map<string, { odo: number; date: string; docId: string }>();
  const seenReceipts = new Map<string, string>();
  const seenFills: Array<{ vehicleReg: string; date: string; litres: number; docId: string }> = [];

  const rows: FuelDocketAnalysis[] = dieselDocs.map((doc) => {
    const fields = doc.extractedFields;
    const receiptNo = findField(fields, ['receipt_no', 'receipt', 'invoice'])?.value?.trim() || '—';
    const receiptDate =
      findField(fields, ['receipt_date', 'date'])?.value?.trim() || doc.createdAt.slice(0, 10);
    const stationName =
      findField(fields, ['station_name', 'station', 'vendor', 'depot'])?.value?.trim() ||
      'Unknown Station';

    const litresField = findField(fields, ['litres', 'volume', 'qty']);
    const unitPriceField = findField(fields, ['unit_price', 'price_per_litre', 'rate']);
    const totalField = findField(fields, ['total_amount', 'total']);
    const odoField = findField(fields, ['odometer_km', 'odometer', 'odo']);

    const litres = parseNum(litresField?.value);
    const unitPrice = parseNum(unitPriceField?.value);
    const totalAmount = parseNum(totalField?.value);
    const odometerKm = parseNum(odoField?.value);

    const flags: FuelAnomalyFlag[] = [];

    // 1. Receipt arithmetic mismatch
    if (litres !== null && unitPrice !== null && totalAmount !== null) {
      const expectedTotal = litres * unitPrice;
      const diff = Math.abs(expectedTotal - totalAmount);
      const tolerance = Math.max(15, totalAmount * 0.02);
      if (diff > tolerance) {
        flags.push({
          code: 'RECEIPT_MATH_MISMATCH',
          severity: 'CRITICAL',
          message: `${litres.toFixed(1)} L × R${unitPrice.toFixed(2)} = R${expectedTotal.toFixed(2)}, differs from slip total R${totalAmount.toFixed(2)} by R${diff.toFixed(2)}.`,
        });
      }
    }

    // 2. Tank overfill / siphon signature
    if (litres !== null && litres > prefs.maxTankCapacityL) {
      flags.push({
        code: 'TANK_OVERFILL',
        severity: 'CRITICAL',
        message: `Slip volume ${litres.toFixed(0)} L exceeds configured rig tank cap of ${prefs.maxTankCapacityL.toFixed(0)} L (+${(litres - prefs.maxTankCapacityL).toFixed(0)} L).`,
      });
    }

    // 3. Unit price spike vs wholesale corridor reference
    if (unitPrice !== null && unitPrice > prefs.referencePricePerL * 1.12) {
      const pctOver = Math.round(
        ((unitPrice - prefs.referencePricePerL) / prefs.referencePricePerL) * 100
      );
      flags.push({
        code: 'UNIT_PRICE_SPIKE',
        severity: 'WARNING',
        message: `Pump price R${unitPrice.toFixed(2)}/L is ${pctOver}% above reference R${prefs.referencePricePerL.toFixed(2)}/L.`,
      });
    }

    // 4. Duplicate receipt or near-identical same-day fill
    if (receiptNo !== '—') {
      const key = receiptNo.toUpperCase();
      if (seenReceipts.has(key)) {
        flags.push({
          code: 'DUPLICATE_RECEIPT',
          severity: 'CRITICAL',
          message: `Receipt number ${receiptNo} was already submitted on another docket.`,
        });
      } else {
        seenReceipts.set(key, doc.id);
      }
    }
    if (litres !== null) {
      const dupeFill = seenFills.find(
        (f) =>
          f.vehicleReg.toUpperCase() === doc.vehicleReg.toUpperCase() &&
          f.date === receiptDate &&
          Math.abs(f.litres - litres) <= 2
      );
      if (dupeFill) {
        flags.push({
          code: 'DUPLICATE_RECEIPT',
          severity: 'CRITICAL',
          message: `Duplicate fill pattern: ${doc.vehicleReg} logged ~${litres.toFixed(0)} L twice on ${receiptDate}.`,
        });
      } else {
        seenFills.push({
          vehicleReg: doc.vehicleReg,
          date: receiptDate,
          litres,
          docId: doc.id,
        });
      }
    }

    // 5. Distance source: odometer delta preferred, fallback to trip leg distance
    let distanceKm: number | null = null;
    let distanceSource: FuelDocketAnalysis['distanceSource'] = 'NONE';
    const vehKey = doc.vehicleReg.toUpperCase();
    const prevOdo = lastOdoByVehicle.get(vehKey);

    if (odometerKm !== null) {
      if (prevOdo) {
        const delta = odometerKm - prevOdo.odo;
        if (delta < 0) {
          flags.push({
            code: 'ODOMETER_ROLLBACK',
            severity: 'CRITICAL',
            message: `Odometer dropped from ${prevOdo.odo.toLocaleString('en-ZA')} km to ${odometerKm.toLocaleString('en-ZA')} km.`,
          });
        } else if (delta > 0) {
          distanceKm = delta;
          distanceSource = 'ODOMETER_DELTA';
        }
      }
      lastOdoByVehicle.set(vehKey, { odo: odometerKm, date: receiptDate, docId: doc.id });
    }

    if (distanceKm === null) {
      const trip = tripMap.get(doc.tripId);
      if (trip && trip.routeDistanceKm > 0) {
        distanceKm = trip.routeDistanceKm;
        distanceSource = 'TRIP_LEG';
      }
    }

    // 6. Burn rate & excess fuel calculation
    let expectedLitres: number | null = null;
    let varianceLitres: number | null = null;
    let variancePct: number | null = null;
    let burnRateLPer100Km: number | null = null;
    let estimatedExcessZar = 0;

    if (litres !== null && distanceKm !== null && distanceKm > 0) {
      expectedLitres = Number(((distanceKm * prefs.benchmarkLPer100Km) / 100).toFixed(1));
      varianceLitres = Number((litres - expectedLitres).toFixed(1));
      variancePct =
        expectedLitres > 0 ? Math.round((varianceLitres / expectedLitres) * 100) : null;
      burnRateLPer100Km = Number(((litres / distanceKm) * 100).toFixed(1));

      if (variancePct !== null && variancePct > prefs.varianceAlertPct) {
        const severity: FuelAnomalyFlag['severity'] =
          variancePct >= Math.max(40, prefs.varianceAlertPct * 2) ? 'CRITICAL' : 'WARNING';
        const price = unitPrice ?? prefs.referencePricePerL;
        estimatedExcessZar = Math.max(0, Math.round(varianceLitres * price));
        const basisLabel =
          distanceSource === 'ODOMETER_DELTA' ? 'odometer delta' : 'assigned trip leg';
        flags.push({
          code: 'EXCESS_BURN_RATE',
          severity,
          message: `Burn rate ${burnRateLPer100Km.toFixed(1)} L/100km (+${variancePct}% vs ${prefs.benchmarkLPer100Km} L/100km benchmark across ${distanceKm} km ${basisLabel}). Confirm whether fill covers return leg.`,
        });
      }
    } else if (litres !== null) {
      flags.push({
        code: 'UNMATCHED_DISTANCE',
        severity: 'WARNING',
        message: 'No linked trip distance or prior odometer reading to compute burn rate.',
      });
    }

    // 7. Low OCR confidence on critical fuel digits
    const lowConf = [litresField, totalField].filter((f) => f && f.confidence < 0.8);
    if (lowConf.length > 0) {
      flags.push({
        code: 'LOW_CONFIDENCE_FUEL',
        severity: 'WARNING',
        message: `Low OCR confidence on ${lowConf.map((f) => f!.label).join(' & ')} — verify slip photo before approving payment.`,
      });
    }

    // Include excess ZAR from tank overfill if not already accounted for
    if (
      estimatedExcessZar === 0 &&
      litres !== null &&
      litres > prefs.maxTankCapacityL
    ) {
      const price = unitPrice ?? prefs.referencePricePerL;
      estimatedExcessZar = Math.round((litres - prefs.maxTankCapacityL) * price);
    }

    const hasCritical = flags.some((f) => f.severity === 'CRITICAL');
    const hasWarning = flags.some((f) => f.severity === 'WARNING');
    const riskLevel: FuelRiskLevel = hasCritical
      ? 'CRITICAL'
      : hasWarning
        ? 'WARNING'
        : 'NOMINAL';

    return {
      docId: doc.id,
      tripId: doc.tripId,
      tripRef: doc.tripRef,
      vehicleReg: doc.vehicleReg,
      driverName: doc.driverName,
      receiptNo,
      receiptDate,
      stationName,
      litres,
      unitPrice,
      totalAmount,
      odometerKm,
      distanceKm,
      distanceSource,
      expectedLitres,
      varianceLitres,
      variancePct,
      burnRateLPer100Km,
      estimatedExcessZar,
      riskLevel,
      flags,
      billingStage: doc.billingStage,
    };
  });

  // Sort most severe first, then newest date
  rows.sort((a, b) => {
    const rank = { CRITICAL: 0, WARNING: 1, NOMINAL: 2 };
    if (rank[a.riskLevel] !== rank[b.riskLevel]) return rank[a.riskLevel] - rank[b.riskLevel];
    return b.receiptDate.localeCompare(a.receiptDate);
  });

  const summary: FuelFleetSummary = {
    docketCount: rows.length,
    totalLitres: Number(rows.reduce((sum, r) => sum + (r.litres ?? 0), 0).toFixed(1)),
    totalSpendZar: Math.round(rows.reduce((sum, r) => sum + (r.totalAmount ?? 0), 0)),
    flaggedCount: rows.filter((r) => r.riskLevel !== 'NOMINAL').length,
    criticalCount: rows.filter((r) => r.riskLevel === 'CRITICAL').length,
    estimatedExcessLitres: Number(
      rows
        .reduce((sum, r) => sum + Math.max(0, r.varianceLitres ?? 0), 0)
        .toFixed(1)
    ),
    estimatedExcessZar: rows.reduce((sum, r) => sum + r.estimatedExcessZar, 0),
  };

  return { rows, summary };
}

export interface SpotCheckInput {
  litres: number;
  distanceKm: number;
  unitPrice: number;
  slipTotal: number;
}

export interface SpotCheckResult {
  burnRateLPer100Km: number;
  expectedLitres: number;
  varianceLitres: number;
  variancePct: number;
  expectedTotal: number;
  totalDiff: number;
  estimatedExcessZar: number;
  riskLevel: FuelRiskLevel;
  findings: string[];
}

export function evaluateSpotFuelCheck(
  input: SpotCheckInput,
  prefs: FuelCheckPrefs
): SpotCheckResult {
  const expectedLitres = (input.distanceKm * prefs.benchmarkLPer100Km) / 100;
  const varianceLitres = input.litres - expectedLitres;
  const variancePct = expectedLitres > 0 ? Math.round((varianceLitres / expectedLitres) * 100) : 0;
  const burnRateLPer100Km = input.distanceKm > 0 ? (input.litres / input.distanceKm) * 100 : 0;
  const expectedTotal = input.litres * input.unitPrice;
  const totalDiff = Math.abs(expectedTotal - input.slipTotal);
  const mathTol = Math.max(15, input.slipTotal * 0.02);

  const findings: string[] = [];
  let hasCritical = false;
  let hasWarning = false;

  if (input.slipTotal > 0 && totalDiff > mathTol) {
    hasCritical = true;
    findings.push(
      `Math mismatch: ${input.litres.toFixed(1)} L × R${input.unitPrice.toFixed(2)} = R${expectedTotal.toFixed(2)} vs slip R${input.slipTotal.toFixed(2)}.`
    );
  }
  if (input.litres > prefs.maxTankCapacityL) {
    hasCritical = true;
    findings.push(
      `Exceeds tank capacity (${prefs.maxTankCapacityL.toFixed(0)} L) by ${(input.litres - prefs.maxTankCapacityL).toFixed(0)} L.`
    );
  }
  if (input.distanceKm > 0 && variancePct > prefs.varianceAlertPct) {
    if (variancePct >= Math.max(40, prefs.varianceAlertPct * 2)) {
      hasCritical = true;
    } else {
      hasWarning = true;
    }
    findings.push(
      `Burn rate ${burnRateLPer100Km.toFixed(1)} L/100km is +${variancePct}% above ${prefs.benchmarkLPer100Km} L/100km target.`
    );
  }
  if (input.unitPrice > prefs.referencePricePerL * 1.12) {
    hasWarning = true;
    findings.push(
      `Unit price R${input.unitPrice.toFixed(2)}/L is above reference R${prefs.referencePricePerL.toFixed(2)}/L.`
    );
  }

  const estimatedExcessZar =
    varianceLitres > 0 && variancePct > prefs.varianceAlertPct
      ? Math.round(varianceLitres * (input.unitPrice || prefs.referencePricePerL))
      : 0;

  return {
    burnRateLPer100Km,
    expectedLitres,
    varianceLitres,
    variancePct,
    expectedTotal,
    totalDiff,
    estimatedExcessZar,
    riskLevel: hasCritical ? 'CRITICAL' : hasWarning ? 'WARNING' : 'NOMINAL',
    findings,
  };
}
