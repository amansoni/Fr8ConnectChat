import { addDays, format } from 'date-fns';
import type {
  ActionLogRecord,
  ComplianceAlertRecord,
  DriverRecord,
  ExtractedDocumentRecord,
  ExtractedField,
  TripRecord,
  VehicleRecord,
} from '../../shared/types.ts';
import {
  buildConfirmationCard,
  runDocumentAnomalyChecks,
} from '../../shared/whatsappCardEngine.ts';
import { deriveComplianceAlerts } from './compliance.ts';

function dateOffset(days: number): string {
  return format(addDays(new Date(), days), 'yyyy-MM-dd');
}

export function buildSampleFleetSeed(ownerId: string): {
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  trips: TripRecord[];
  documents: ExtractedDocumentRecord[];
  alerts: ComplianceAlertRecord[];
  actionLogs: ActionLogRecord[];
} {
  const nowIso = new Date().toISOString();
  const scope = ownerId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) || 'user';

  const vehGp442 = `veh-${scope}-gp-442`;
  const vehGp719 = `veh-${scope}-gp-719`;
  const vehGp903 = `veh-${scope}-gp-903`;

  const drvThabo = `drv-${scope}-thabo`;
  const drvSipho = `drv-${scope}-sipho`;
  const drvFarai = `drv-${scope}-farai`;

  const trp4801 = `trp-${scope}-4801`;
  const trp4804 = `trp-${scope}-4804`;
  const trp4809 = `trp-${scope}-4809`;

  const docDiesel4801 = `doc-${scope}-diesel-4801`;
  const docWb4804 = `doc-${scope}-wb-4804`;

  const vehicles: VehicleRecord[] = [
    {
      id: vehGp442,
      ownerId,
      registration: 'KJ 442 GP',
      makeModel: 'Scania R500 Interlink',
      corridor: 'N1 / A1 Gauteng–Gaborone',
      cofExpiryDate: dateOffset(68),
      cbrtaPermitNo: 'CBR-BW-88412',
      cbrtaExpiryDate: dateOffset(11),
      yellowCardExpiryDate: dateOffset(142),
      lastGpsLat: -24.1422,
      lastGpsLng: 26.8638,
      heading: 315,
      status: 'active',
    },
    {
      id: vehGp719,
      ownerId,
      registration: 'LM 719 GP',
      makeModel: 'Volvo FH16 540 Superlink',
      corridor: 'N1 / R572 Groblersbrug–Francistown',
      cofExpiryDate: dateOffset(2),
      cbrtaPermitNo: 'CBR-BW-55209',
      cbrtaExpiryDate: dateOffset(27),
      yellowCardExpiryDate: dateOffset(95),
      lastGpsLat: -23.0651,
      lastGpsLng: 27.9125,
      heading: 12,
      status: 'border_hold',
    },
    {
      id: vehGp903,
      ownerId,
      registration: 'MN 903 GP',
      makeModel: 'Mercedes-Benz Actros 2652',
      corridor: 'N1 Beitbridge–Harare',
      cofExpiryDate: dateOffset(45),
      cbrtaPermitNo: 'CBR-ZW-33108',
      cbrtaExpiryDate: dateOffset(120),
      yellowCardExpiryDate: dateOffset(22),
      lastGpsLat: -20.914,
      lastGpsLng: 29.406,
      heading: 24,
      status: 'active',
    },
  ];

  const drivers: DriverRecord[] = [
    {
      id: drvThabo,
      ownerId,
      fullName: 'Thabo Mokoena',
      whatsappNumber: '+27824419012',
      pdpExpiryDate: dateOffset(112),
      passportExpiryDate: dateOffset(420),
      medicalExpiryDate: dateOffset(190),
      assignedVehicleId: vehGp442,
    },
    {
      id: drvSipho,
      ownerId,
      fullName: 'Sipho Ndlovu',
      whatsappNumber: '+27837192844',
      pdpExpiryDate: dateOffset(9),
      passportExpiryDate: dateOffset(265),
      medicalExpiryDate: dateOffset(45),
      assignedVehicleId: vehGp719,
    },
    {
      id: drvFarai,
      ownerId,
      fullName: 'Farai Chikwanda',
      whatsappNumber: '+263772903118',
      pdpExpiryDate: dateOffset(28),
      passportExpiryDate: dateOffset(180),
      medicalExpiryDate: dateOffset(150),
      assignedVehicleId: vehGp903,
    },
  ];

  const trips: TripRecord[] = [
    {
      id: trp4801,
      ownerId,
      tripRef: 'KD-4801',
      vehicleId: vehGp442,
      driverId: drvThabo,
      origin: 'Johannesburg City Deep',
      originLat: -26.2286,
      originLng: 28.0816,
      borderPost: "Groblersbrug/Martin's Drift",
      destination: 'Gaborone Commerce Park',
      destinationLat: -24.6581,
      destinationLng: 25.9122,
      cargoSummary: '32t Palletized FMCG Beverages',
      bursStatus: 'PROCEED_TO_BORDER',
      bursReference: 'BURS-MD-2026-99412',
      sad500Ref: 'SAD500-JNB-77412',
      rfmRef: 'RFM-88120',
      sadcOriginCertRef: 'SADC-CO-44901',
      dispatchStatus: 'IN_TRANSIT',
      etaLabel: '2h 40m',
      routeDistanceKm: 562,
      routeDurationMin: 448,
    },
    {
      id: trp4804,
      ownerId,
      tripRef: 'KD-4804',
      vehicleId: vehGp719,
      driverId: drvSipho,
      origin: 'Pretoria Rosslyn Depot',
      originLat: -25.6226,
      originLng: 28.0972,
      borderPost: "Groblersbrug/Martin's Drift",
      destination: 'Francistown Industrial',
      destinationLat: -21.17,
      destinationLng: 27.5078,
      cargoSummary: '30t Mining Steel Sections',
      bursStatus: 'HOLD',
      bursReference: '',
      sad500Ref: 'SAD500-PTA-31904',
      rfmRef: '',
      sadcOriginCertRef: 'SADC-CO-45019',
      dispatchStatus: 'PRE_CLEARANCE',
      etaLabel: 'Held at Gate',
      routeDistanceKm: 794,
      routeDurationMin: 615,
    },
    {
      id: trp4809,
      ownerId,
      tripRef: 'KD-4809',
      vehicleId: vehGp903,
      driverId: drvFarai,
      origin: 'Johannesburg City Deep',
      originLat: -26.2286,
      originLng: 28.0816,
      borderPost: 'Beitbridge',
      destination: 'Harare Msasa Hub',
      destinationLat: -17.8384,
      destinationLng: 31.1132,
      cargoSummary: '28t Agricultural Inputs & Fertilizer',
      bursStatus: 'PROCEED_TO_BORDER',
      bursReference: 'ZIMRA-BB-2026-44108',
      sad500Ref: 'SAD500-JNB-81002',
      rfmRef: 'RFM-89004',
      sadcOriginCertRef: 'SADC-CO-45221',
      dispatchStatus: 'IN_TRANSIT',
      etaLabel: '5h 15m',
      routeDistanceKm: 1126,
      routeDurationMin: 890,
    },
  ];

  // Sample extracted documents showcasing WhatsApp 1-tap confirmation cards
  const dieselFields: ExtractedField[] = [
    { key: 'receipt_no', label: 'Receipt No', value: 'ENG-441908', confidence: 0.94, critical: true },
    { key: 'receipt_date', label: 'Date', value: dateOffset(-1), confidence: 0.96 },
    { key: 'station_name', label: 'Station', value: 'Engen Lephalale Truck Stop', confidence: 0.91 },
    { key: 'litres', label: 'Litres', value: '620.00', confidence: 0.78, unit: 'L', critical: true, needsReview: true },
    { key: 'unit_price', label: 'Unit Price', value: '21.85', confidence: 0.89, unit: 'ZAR/L' },
    { key: 'total_amount', label: 'Total Amount', value: '13547.00', confidence: 0.74, unit: 'ZAR', critical: true, needsReview: true },
    { key: 'odometer_km', label: 'Odometer', value: '418920', confidence: 0.88, unit: 'km' },
  ];
  const dieselAnomalies = runDocumentAnomalyChecks('DIESEL_DOCKET', dieselFields, ['thermal_fade']);
  const dieselInput = {
    docId: docDiesel4801,
    tripRef: 'KD-4801',
    vehicleReg: 'KJ 442 GP',
    driverName: 'Thabo Mokoena',
    recipientPhone: '+27824419012',
    docType: 'DIESEL_DOCKET' as const,
    fields: dieselFields,
    anomalies: dieselAnomalies,
    qualityFlags: ['thermal_fade'],
    overallConfidence: 0.87,
    lowestConfidence: 0.74,
    version: 1,
  };

  const weighFields: ExtractedField[] = [
    { key: 'ticket_no', label: 'Ticket No', value: 'WB-GBR-20814', confidence: 0.93, critical: true },
    { key: 'weigh_date', label: 'Date', value: dateOffset(0), confidence: 0.95 },
    { key: 'gross_mass', label: 'Gross Mass', value: '54280', confidence: 0.62, unit: 'kg', critical: true, needsReview: true },
    { key: 'tare_mass', label: 'Tare Mass', value: '18900', confidence: 0.92, unit: 'kg' },
    { key: 'net_mass', label: 'Net Mass', value: '34950', confidence: 0.81, unit: 'kg', critical: true, needsReview: true },
    { key: 'station_name', label: 'Weighbridge', value: 'Groblersbrug Control', confidence: 0.89 },
  ];
  const weighAnomalies = runDocumentAnomalyChecks('WEIGHBRIDGE_SLIP', weighFields, ['rain_stained']);
  const weighInput = {
    docId: docWb4804,
    tripRef: 'KD-4804',
    vehicleReg: 'LM 719 GP',
    driverName: 'Sipho Ndlovu',
    recipientPhone: '+27837192844',
    docType: 'WEIGHBRIDGE_SLIP' as const,
    fields: weighFields,
    anomalies: weighAnomalies,
    qualityFlags: ['rain_stained'],
    overallConfidence: 0.85,
    lowestConfidence: 0.62,
    version: 1,
  };

  const documents: ExtractedDocumentRecord[] = [
    {
      id: docDiesel4801,
      ownerId,
      tripId: trp4801,
      tripRef: 'KD-4801',
      driverName: 'Thabo Mokoena',
      driverPhone: '+27824419012',
      vehicleReg: 'KJ 442 GP',
      docType: 'DIESEL_DOCKET',
      qualityFlags: ['thermal_fade'],
      extractedFields: dieselFields,
      anomalies: dieselAnomalies,
      overallConfidence: 0.87,
      lowestConfidence: 0.74,
      billingStage: 'EXTRACTED',
      version: 1,
      driverCard: buildConfirmationCard(dieselInput, 'DRIVER'),
      dispatcherCard: buildConfirmationCard(dieselInput, 'DISPATCHER'),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: docWb4804,
      ownerId,
      tripId: trp4804,
      tripRef: 'KD-4804',
      driverName: 'Sipho Ndlovu',
      driverPhone: '+27837192844',
      vehicleReg: 'LM 719 GP',
      docType: 'WEIGHBRIDGE_SLIP',
      qualityFlags: ['rain_stained'],
      extractedFields: weighFields,
      anomalies: weighAnomalies,
      overallConfidence: 0.85,
      lowestConfidence: 0.62,
      billingStage: 'EXTRACTED',
      version: 1,
      driverCard: buildConfirmationCard(weighInput, 'DRIVER'),
      dispatcherCard: buildConfirmationCard(weighInput, 'DISPATCHER'),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const alerts = deriveComplianceAlerts(ownerId, vehicles, drivers, trips);

  const actionLogs: ActionLogRecord[] = [
    {
      id: `log-${scope}-seed-1`,
      ownerId,
      actionType: 'DOCUMENT_EXTRACTED',
      sourceEntityId: docDiesel4801,
      summary: 'Diesel docket extracted for KD-4801 (KJ 442 GP) · 87% avg confidence · Driver 1-tap card ready',
      payload: documents[0].driverCard.message as unknown as Record<string, unknown>,
      createdAt: nowIso,
    },
    {
      id: `log-${scope}-seed-2`,
      ownerId,
      actionType: 'HOLD_PRE_CLEARANCE',
      sourceEntityId: trp4804,
      summary: 'HOLD issued for KD-4804 (LM 719 GP) · Missing BURS PROCEED TO BORDER reference & RFM',
      payload: {
        action_type: 'HOLD_PRE_CLEARANCE',
        tripRef: 'KD-4804',
        borderPost: "Groblersbrug/Martin's Drift",
        bursStatus: 'HOLD',
        missingItems: ['BURS PROCEED TO BORDER reference pending', 'Road Freight Manifest (RFM)'],
      },
      createdAt: nowIso,
    },
  ];

  return { vehicles, drivers, trips, documents, alerts, actionLogs };
}
