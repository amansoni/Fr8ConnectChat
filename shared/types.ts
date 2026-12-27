export type DocumentType = 'POD' | 'WEIGHBRIDGE_SLIP' | 'DIESEL_DOCKET';

export type BorderPost =
  | "Groblersbrug/Martin's Drift"
  | 'Beitbridge'
  | 'Kazungula'
  | 'Lebombo/Ressano Garcia'
  | 'Chirundu One-Stop'
  | 'Trans-Kalahari'
  | 'Kasumbalesa'
  | 'Forbes/Machipanda';

export type BursStatus = 'PENDING' | 'PROCEED_TO_BORDER' | 'HOLD';

export type DispatchStatus =
  | 'PRE_CLEARANCE'
  | 'DISPATCHED'
  | 'IN_TRANSIT'
  | 'DELIVERED';

export type VehicleStatus = 'active' | 'border_hold' | 'maintenance';

export type ComplianceRequirement =
  | 'COF'
  | 'PDP'
  | 'CBRTA_PERMIT'
  | 'PASSPORT'
  | 'YELLOW_CARD'
  | 'BURS_PRE_CLEARANCE';

export type ComplianceTier = 'OVERDUE' | '3_DAY' | '14_DAY' | '30_DAY' | 'OK';

export type BillingStage =
  | 'EXTRACTED'
  | 'DRIVER_CONFIRMED'
  | 'DISPATCHER_APPROVED_BILLING'
  | 'DISPUTED'
  | 'REUPLOAD_REQUESTED'
  | 'HOLD_QUERY';

export type CardAudience = 'DRIVER' | 'DISPATCHER';

export type WhatsAppButtonAction =
  | 'CONFIRM_SLIP'
  | 'DISPUTE'
  | 'RETAKE_PHOTO'
  | 'CALL_DISPATCH'
  | 'SEND_NOTE'
  | 'APPROVE_BILLING'
  | 'EDIT_FIELDS'
  | 'HOLD_QUERY';

export const ID_PATTERN = '^[a-zA-Z0-9_\\-]+$';
export const FIELD_LIMITS = {
  id: 128,
  shortText: 120,
  mediumText: 300,
  longText: 1024,
  refCode: 64,
  maxQualityFlags: 10,
  maxAnomalies: 10,
} as const;

export interface ExtractedField {
  key: string;
  label: string;
  value: string;
  confidence: number; // 0.00 - 1.00
  unit?: string;
  critical?: boolean;
  needsReview?: boolean;
}

export interface AnomalyCheck {
  code: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  message: string;
}

export interface WhatsAppReplyButton {
  type: 'reply';
  reply: {
    id: string; // doc:<action>:<docId>:<role>:<version>
    title: string; // <= 20 chars
  };
}

export interface WhatsAppInteractiveMessagePayload {
  messaging_product: 'whatsapp';
  recipient_type: 'individual';
  to: string;
  type: 'interactive';
  interactive: {
    type: 'button';
    header: {
      type: 'text';
      text: string; // <= 60 chars
    };
    body: {
      text: string; // <= 1024 chars
    };
    footer: {
      text: string; // <= 60 chars
    };
    action: {
      buttons: WhatsAppReplyButton[]; // 1..3 buttons
    };
  };
}

export interface CardConstraintMetrics {
  headerLen: number;
  headerMax: 60;
  bodyLen: number;
  bodyMax: 1024;
  footerLen: number;
  footerMax: 60;
  buttonCount: number;
  maxButtonTitleLen: number;
  buttonTitleMax: 20;
  allValid: boolean;
}

export interface GeneratedWhatsAppCard {
  audience: CardAudience;
  confidenceBand: 'HIGH' | 'MEDIUM' | 'LOW';
  routingDecision:
    | 'DIRECT_CONFIRM'
    | 'FLAGGED_REVIEW'
    | 'FORCE_RETAKE'
    | 'BILLING_AUDIT'
    | 'HOLD_COMPLIANCE';
  message: WhatsAppInteractiveMessagePayload;
  metrics: CardConstraintMetrics;
  generatedAt: string;
}

export interface VehicleRecord {
  id: string;
  ownerId: string;
  registration: string;
  makeModel: string;
  corridor: string;
  cofExpiryDate: string; // YYYY-MM-DD
  cbrtaPermitNo: string;
  cbrtaExpiryDate: string;
  yellowCardExpiryDate: string;
  lastGpsLat: number;
  lastGpsLng: number;
  heading: number;
  status: VehicleStatus;
}

export interface DriverRecord {
  id: string;
  ownerId: string;
  fullName: string;
  whatsappNumber: string;
  pdpExpiryDate: string;
  passportExpiryDate: string;
  medicalExpiryDate: string;
  assignedVehicleId: string;
}

export interface TripRecord {
  id: string;
  ownerId: string;
  tripRef: string;
  vehicleId: string;
  driverId: string;
  origin: string;
  originLat: number;
  originLng: number;
  borderPost: BorderPost;
  destination: string;
  destinationLat: number;
  destinationLng: number;
  cargoSummary: string;
  bursStatus: BursStatus;
  bursReference: string;
  sad500Ref: string;
  rfmRef: string;
  sadcOriginCertRef: string;
  dispatchStatus: DispatchStatus;
  etaLabel: string;
  routeDistanceKm: number;
  routeDurationMin: number;
}

export interface ExtractedDocumentRecord {
  id: string;
  ownerId: string;
  tripId: string;
  tripRef: string;
  driverName: string;
  driverPhone: string;
  vehicleReg: string;
  docType: DocumentType;
  qualityFlags: string[];
  extractedFields: ExtractedField[];
  anomalies: AnomalyCheck[];
  overallConfidence: number;
  lowestConfidence: number;
  billingStage: BillingStage;
  version: number;
  driverConfirmedAt?: string;
  dispatcherApprovedAt?: string;
  lastCallbackNote?: string;
  driverCard: GeneratedWhatsAppCard;
  dispatcherCard: GeneratedWhatsAppCard;
  createdAt: string;
  updatedAt: string;
}

export interface ComplianceAlertRecord {
  id: string;
  ownerId: string;
  entityType: 'VEHICLE' | 'DRIVER' | 'TRIP';
  entityId: string;
  entityLabel: string;
  requirement: ComplianceRequirement;
  tier: ComplianceTier;
  expiryDate: string;
  daysRemaining: number;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  whatsappAlertCard?: WhatsAppInteractiveMessagePayload;
}

export type ActionEventType =
  | 'DOCUMENT_EXTRACTED'
  | 'WHATSAPP_CARD_GENERATED'
  | 'DRIVER_CONFIRMED_SLIP'
  | 'BILLING_APPROVED'
  | 'DOCUMENT_DISPUTED'
  | 'REUPLOAD_REQUESTED'
  | 'HOLD_QUERY_OPENED'
  | 'PRE_CLEARANCE_GRANTED'
  | 'HOLD_PRE_CLEARANCE'
  | 'COMPLIANCE_ALERT_ACKNOWLEDGED'
  | 'ROUTE_OPTIMIZED'
  | 'TRIP_DISPATCHED'
  | 'BORDER_ARRIVED'
  | 'BORDER_CLEARED'
  | 'VEHICLE_SAVED'
  | 'DRIVER_SAVED'
  | 'TRIP_SAVED'
  | 'FUEL_ANOMALY_FLAGGED'
  | 'TEAM_INVITE_CREATED'
  | 'TEAM_INVITE_ACCEPTED'
  | 'TEAM_MEMBER_UPDATED'
  | 'TEAM_MEMBER_REMOVED'
  | 'TARIFF_QUOTE_SAVED'
  | 'WAYBILL_EXPORTED'
  | 'QUEUE_CAMERA_ANALYZED';

export type TeamRole =
  | 'DISPATCHER'
  | 'COMPLIANCE_OFFICER'
  | 'FINANCE_CLERK'
  | 'VIEWER';

export type WorkspaceRole = 'OWNER' | TeamRole;

export interface TeamInviteRecord {
  id: string;
  ownerId: string;
  workspaceName: string;
  email: string;
  displayName: string;
  role: TeamRole;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  invitedByEmail: string;
  acceptedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMemberRecord {
  id: string; // ownerId_memberUid
  ownerId: string;
  memberUid: string;
  workspaceName: string;
  email: string;
  displayName: string;
  role: TeamRole;
  inviteId: string;
  joinedAt: string;
}

export interface ActionLogRecord {
  id: string;
  ownerId: string;
  actionType: ActionEventType;
  sourceEntityId: string;
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export const BORDER_POST_COORDS: Record<
  BorderPost,
  { lat: number; lng: number; label: string; authority: string }
> = {
  "Groblersbrug/Martin's Drift": {
    lat: -22.9981,
    lng: 27.9412,
    label: "Groblersbrug / Martin's Drift (ZA–BW)",
    authority: 'BURS / SARS',
  },
  Beitbridge: {
    lat: -22.2167,
    lng: 29.9978,
    label: 'Beitbridge (ZA–ZW)',
    authority: 'ZIMRA / SARS',
  },
  Kazungula: {
    lat: -17.7915,
    lng: 25.2634,
    label: 'Kazungula One-Stop (BW–ZM)',
    authority: 'BURS / ZRA',
  },
  'Lebombo/Ressano Garcia': {
    lat: -25.4426,
    lng: 31.9885,
    label: 'Lebombo / Ressano Garcia (N4, ZA–MZ)',
    authority: 'BMA / SARS / AT',
  },
  'Chirundu One-Stop': {
    lat: -16.0358,
    lng: 28.8506,
    label: 'Chirundu One-Stop (ZW–ZM)',
    authority: 'ZIMRA / ZRA',
  },
  'Trans-Kalahari': {
    lat: -22.2756,
    lng: 20.0028,
    label: 'Trans-Kalahari · Buitepos / Mamuno (NA–BW)',
    authority: 'NamRA / BURS',
  },
  Kasumbalesa: {
    lat: -12.2633,
    lng: 27.8017,
    label: 'Kasumbalesa (ZM–DRC)',
    authority: 'ZRA / DGDA',
  },
  'Forbes/Machipanda': {
    lat: -18.9722,
    lng: 32.7356,
    label: 'Forbes / Machipanda (ZW–MZ)',
    authority: 'ZIMRA / AT',
  },
};

export const SADC_HUB_COORDS: Record<string, { lat: number; lng: number }> = {
  'Johannesburg City Deep': { lat: -26.2286, lng: 28.0816 },
  'Pretoria Rosslyn Depot': { lat: -25.6226, lng: 28.0972 },
  'Gaborone Commerce Park': { lat: -24.6581, lng: 25.9122 },
  'Francistown Industrial': { lat: -21.1700, lng: 27.5078 },
  'Bulawayo Freight Yard': { lat: -20.1325, lng: 28.6265 },
  'Harare Msasa Hub': { lat: -17.8384, lng: 31.1132 },
  'Lusaka Industrial South': { lat: -15.4367, lng: 28.2683 },
  'Durban Bayhead Terminal': { lat: -29.8781, lng: 31.0155 },
  'Maputo Port Terminal': { lat: -25.9718, lng: 32.5625 },
  'Beira Corridor Port': { lat: -19.8390, lng: 34.8321 },
  'Walvis Bay Port': { lat: -22.9486, lng: 14.4996 },
  'Windhoek Freight Hub': { lat: -22.5609, lng: 17.0658 },
  'Ndola Copperbelt Yard': { lat: -12.9587, lng: 28.6366 },
  'Lubumbashi Copper Depot': { lat: -11.6876, lng: 27.5026 },
};
