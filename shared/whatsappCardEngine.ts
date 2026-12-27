import type {
  AnomalyCheck,
  BillingStage,
  CardAudience,
  CardConstraintMetrics,
  ComplianceRequirement,
  DocumentType,
  ExtractedField,
  GeneratedWhatsAppCard,
  WhatsAppButtonAction,
  WhatsAppInteractiveMessagePayload,
  WhatsAppReplyButton,
} from './types.ts';

export const WA_LIMITS = {
  HEADER_MAX: 60,
  BODY_MAX: 1024,
  FOOTER_MAX: 60,
  BUTTON_TITLE_MAX: 20,
  BUTTON_COUNT_MAX: 3,
} as const;

export const CONFIDENCE_THRESHOLDS = {
  HIGH: 0.85,
  MEDIUM: 0.65,
} as const;

function clampText(input: string, maxLen: number): string {
  const cleaned = input.replace(/\r\n/g, '\n').trim();
  if (cleaned.length <= maxLen) return cleaned;
  if (maxLen <= 1) return cleaned.slice(0, maxLen);
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function parseNumeric(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function findField(fields: ExtractedField[], keys: string[]): ExtractedField | undefined {
  const lowerKeys = keys.map((k) => k.toLowerCase());
  return fields.find(
    (f) =>
      lowerKeys.includes(f.key.toLowerCase()) ||
      lowerKeys.some((lk) => f.label.toLowerCase().includes(lk))
  );
}

/**
 * Computes arithmetic and completeness anomalies tailored to SADC freight slips.
 */
export function runDocumentAnomalyChecks(
  docType: DocumentType,
  fields: ExtractedField[],
  qualityFlags: string[]
): AnomalyCheck[] {
  const anomalies: AnomalyCheck[] = [];

  const lowerFlags = qualityFlags.map((q) => q.toLowerCase());
  if (lowerFlags.some((q) => q.includes('rain') || q.includes('water'))) {
    anomalies.push({
      code: 'IMG_RAIN_STAIN',
      severity: 'WARNING',
      message: 'Rain stain detected on photo — verify numeric digits before billing.',
    });
  }
  if (lowerFlags.some((q) => q.includes('thermal') || q.includes('fade'))) {
    anomalies.push({
      code: 'IMG_THERMAL_FADE',
      severity: 'WARNING',
      message: 'Thermal print fading detected — inspect low-confidence totals.',
    });
  }

  if (docType === 'WEIGHBRIDGE_SLIP') {
    const gross = parseNumeric(findField(fields, ['gross_mass', 'gross'])?.value);
    const tare = parseNumeric(findField(fields, ['tare_mass', 'tare'])?.value);
    const net = parseNumeric(findField(fields, ['net_mass', 'net'])?.value);
    if (gross !== null && tare !== null && net !== null) {
      const expected = gross - tare;
      const diff = Math.abs(expected - net);
      if (diff > 100) {
        anomalies.push({
          code: 'MASS_MISMATCH',
          severity: 'CRITICAL',
          message: `Gross (${gross} kg) − Tare (${tare} kg) = ${expected} kg, variance ${diff} kg vs Net (${net} kg).`,
        });
      }
    }
    if (gross !== null && gross > 56000) {
      anomalies.push({
        code: 'OVERLOAD_RISK',
        severity: 'CRITICAL',
        message: `Gross vehicle mass ${gross} kg exceeds standard 56,000 kg SADC interlink limit.`,
      });
    }
  }

  if (docType === 'DIESEL_DOCKET') {
    const litres = parseNumeric(findField(fields, ['litres', 'volume', 'qty'])?.value);
    const unitPrice = parseNumeric(findField(fields, ['unit_price', 'price_per_litre', 'rate'])?.value);
    const total = parseNumeric(findField(fields, ['total_amount', 'total'])?.value);
    if (litres !== null && unitPrice !== null && total !== null) {
      const expected = litres * unitPrice;
      const variance = Math.abs(expected - total);
      const tolerance = Math.max(15, total * 0.02);
      if (variance > tolerance) {
        anomalies.push({
          code: 'FUEL_TOTAL_MISMATCH',
          severity: 'CRITICAL',
          message: `${litres} L × ${unitPrice.toFixed(2)} = ${expected.toFixed(2)}, variance ${variance.toFixed(2)} vs Total (${total.toFixed(2)}).`,
        });
      }
    }
  }

  if (docType === 'POD') {
    const sig = findField(fields, ['receiver_signature', 'signature']);
    const consign = findField(fields, ['consignment_no', 'pod_number', 'waybill']);
    if (!sig || /missing|no|unsigned|none/i.test(sig.value) || sig.confidence < 0.6) {
      anomalies.push({
        code: 'POD_SIGNATURE_RISK',
        severity: 'CRITICAL',
        message: 'Receiver signature appears missing or unreadable — hold final billing.',
      });
    }
    if (!consign || !consign.value.trim()) {
      anomalies.push({
        code: 'POD_CONSIGNMENT_MISSING',
        severity: 'WARNING',
        message: 'Consignment / waybill reference missing on POD.',
      });
    }
  }

  const lowFields = fields.filter((f) => f.confidence < CONFIDENCE_THRESHOLDS.MEDIUM);
  if (lowFields.length > 0) {
    anomalies.push({
      code: 'LOW_CONFIDENCE_FIELDS',
      severity: 'WARNING',
      message: `${lowFields.length} field(s) scored below 65% confidence: ${lowFields.map((f) => f.label).join(', ')}.`,
    });
  }

  return anomalies;
}

export function encodeButtonId(
  action: WhatsAppButtonAction,
  docId: string,
  role: CardAudience,
  version: number
): string {
  const safeDocId = docId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `doc:${action}:${safeDocId}:${role}:${version}`;
}

export interface ParsedButtonCallback {
  prefix: 'doc';
  action: WhatsAppButtonAction;
  docId: string;
  role: CardAudience;
  version: number;
}

const VALID_ACTIONS = new Set<WhatsAppButtonAction>([
  'CONFIRM_SLIP',
  'DISPUTE',
  'RETAKE_PHOTO',
  'CALL_DISPATCH',
  'SEND_NOTE',
  'APPROVE_BILLING',
  'EDIT_FIELDS',
  'HOLD_QUERY',
]);

export function parseButtonId(rawId: string): ParsedButtonCallback | null {
  const parts = rawId.trim().split(':');
  if (parts.length !== 5 || parts[0] !== 'doc') return null;
  const [, action, docId, role, verStr] = parts;
  if (!VALID_ACTIONS.has(action as WhatsAppButtonAction)) return null;
  if (role !== 'DRIVER' && role !== 'DISPATCHER') return null;
  if (!/^[a-zA-Z0-9_-]{1,48}$/.test(docId)) return null;
  const version = Number(verStr);
  if (!Number.isInteger(version) || version < 1) return null;
  return {
    prefix: 'doc',
    action: action as WhatsAppButtonAction,
    docId,
    role,
    version,
  };
}

export function docTypeLabel(docType: DocumentType): string {
  switch (docType) {
    case 'POD':
      return 'POD';
    case 'WEIGHBRIDGE_SLIP':
      return 'Weighbridge';
    case 'DIESEL_DOCKET':
      return 'Diesel Slip';
  }
}

export function computeCardMetrics(
  payload: WhatsAppInteractiveMessagePayload
): CardConstraintMetrics {
  const headerLen = payload.interactive.header.text.length;
  const bodyLen = payload.interactive.body.text.length;
  const footerLen = payload.interactive.footer.text.length;
  const buttons = payload.interactive.action.buttons;
  const maxButtonTitleLen = buttons.reduce(
    (max, btn) => Math.max(max, btn.reply.title.length),
    0
  );
  const allValid =
    headerLen <= WA_LIMITS.HEADER_MAX &&
    bodyLen <= WA_LIMITS.BODY_MAX &&
    footerLen <= WA_LIMITS.FOOTER_MAX &&
    buttons.length >= 1 &&
    buttons.length <= WA_LIMITS.BUTTON_COUNT_MAX &&
    maxButtonTitleLen <= WA_LIMITS.BUTTON_TITLE_MAX;

  return {
    headerLen,
    headerMax: WA_LIMITS.HEADER_MAX,
    bodyLen,
    bodyMax: WA_LIMITS.BODY_MAX,
    footerLen,
    footerMax: WA_LIMITS.FOOTER_MAX,
    buttonCount: buttons.length,
    maxButtonTitleLen,
    buttonTitleMax: WA_LIMITS.BUTTON_TITLE_MAX,
    allValid,
  };
}

function getConfidenceBand(score: number): 'HIGH' | 'MEDIUM' | 'LOW' {
  if (score >= CONFIDENCE_THRESHOLDS.HIGH) return 'HIGH';
  if (score >= CONFIDENCE_THRESHOLDS.MEDIUM) return 'MEDIUM';
  return 'LOW';
}

function formatFieldLine(field: ExtractedField, includeScore: boolean): string {
  const unit = field.unit ? ` ${field.unit}` : '';
  const flagged = field.confidence < CONFIDENCE_THRESHOLDS.HIGH;
  const pct = Math.round(field.confidence * 100);
  if (includeScore) {
    const marker = field.confidence < CONFIDENCE_THRESHOLDS.MEDIUM ? ' [LOW]' : flagged ? ' [CHK]' : '';
    return `• ${field.label}: ${field.value || 'Unreadable'}${unit} (${pct}%${marker})`;
  }
  return `• ${field.label}: ${field.value || 'Unreadable'}${unit}${flagged ? ' (?)' : ''}`;
}

export interface BuildCardInput {
  docId: string;
  tripRef: string;
  vehicleReg: string;
  driverName: string;
  recipientPhone: string;
  docType: DocumentType;
  fields: ExtractedField[];
  anomalies: AnomalyCheck[];
  qualityFlags: string[];
  overallConfidence: number;
  lowestConfidence: number;
  version: number;
  driverConfirmedAt?: string;
}

/**
 * Generates an interactive 1-tap WhatsApp Cloud API confirmation card
 * specifically formatted for either a Driver (mobile-first, plain text)
 * or a Dispatcher (pre-billing audit with confidence scores & anomalies).
 */
export function buildConfirmationCard(
  input: BuildCardInput,
  audience: CardAudience
): GeneratedWhatsAppCard {
  const label = docTypeLabel(input.docType);
  const band = getConfidenceBand(input.lowestConfidence);
  const avgPct = Math.round(input.overallConfidence * 100);
  const minPct = Math.round(input.lowestConfidence * 100);

  if (audience === 'DRIVER') {
    const header = clampText(`${label} Check · ${input.tripRef}`, WA_LIMITS.HEADER_MAX);
    const bodyLines: string[] = [];

    if (band === 'LOW') {
      bodyLines.push(`Hi ${input.driverName.split(' ')[0]}, parts of your ${label} are hard to read.`);
      if (input.qualityFlags.length > 0) {
        bodyLines.push(`Issue: ${input.qualityFlags.join(', ')}`);
      }
      bodyLines.push('');
      input.fields.slice(0, 6).forEach((f) => bodyLines.push(formatFieldLine(f, false)));
      bodyLines.push('');
      bodyLines.push('Please retake a clear flat photo before we send to billing.');
    } else if (band === 'MEDIUM') {
      bodyLines.push(`Hi ${input.driverName.split(' ')[0]}, check the items marked (?) on your ${label}:`);
      bodyLines.push('');
      input.fields.slice(0, 8).forEach((f) => bodyLines.push(formatFieldLine(f, false)));
      bodyLines.push('');
      bodyLines.push('Tap Confirm Slip if every detail matches your paper copy.');
    } else {
      bodyLines.push(`Hi ${input.driverName.split(' ')[0]}, please confirm your ${label} for ${input.vehicleReg}:`);
      bodyLines.push('');
      input.fields.slice(0, 8).forEach((f) => bodyLines.push(formatFieldLine(f, false)));
      bodyLines.push('');
      bodyLines.push('Tap Confirm Slip to send to dispatch for billing.');
    }

    const body = clampText(bodyLines.join('\n'), WA_LIMITS.BODY_MAX);
    const footer = clampText(
      `Fr8ConnectionChat · v${input.version} · ${input.vehicleReg}`,
      WA_LIMITS.FOOTER_MAX
    );

    const buttons: WhatsAppReplyButton[] =
      band === 'LOW'
        ? [
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('RETAKE_PHOTO', input.docId, 'DRIVER', input.version),
                title: 'Retake Photo',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('CALL_DISPATCH', input.docId, 'DRIVER', input.version),
                title: 'Call Dispatch',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('SEND_NOTE', input.docId, 'DRIVER', input.version),
                title: 'Send Note',
              },
            },
          ]
        : [
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('CONFIRM_SLIP', input.docId, 'DRIVER', input.version),
                title: 'Confirm Slip',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('DISPUTE', input.docId, 'DRIVER', input.version),
                title: 'Fix / Dispute',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('RETAKE_PHOTO', input.docId, 'DRIVER', input.version),
                title: 'Retake Photo',
              },
            },
          ];

    const message: WhatsAppInteractiveMessagePayload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: input.recipientPhone,
      type: 'interactive',
      interactive: {
        type: 'button',
        header: { type: 'text', text: header },
        body: { text: body },
        footer: { text: footer },
        action: { buttons },
      },
    };

    return {
      audience: 'DRIVER',
      confidenceBand: band,
      routingDecision:
        band === 'LOW' ? 'FORCE_RETAKE' : band === 'MEDIUM' ? 'FLAGGED_REVIEW' : 'DIRECT_CONFIRM',
      message,
      metrics: computeCardMetrics(message),
      generatedAt: new Date().toISOString(),
    };
  }

  // DISPATCHER pre-billing review card
  const header = clampText(
    `Billing Review · ${label} · ${input.tripRef}`,
    WA_LIMITS.HEADER_MAX
  );
  const bodyLines: string[] = [
    `Rig: ${input.vehicleReg} | Driver: ${input.driverName}`,
    `Confidence: Avg ${avgPct}% · Lowest ${minPct}% (${band})`,
  ];

  if (input.driverConfirmedAt) {
    bodyLines.push(`Driver ACK: ${input.driverConfirmedAt}`);
  } else {
    bodyLines.push('Driver ACK: Pending driver confirmation');
  }

  if (input.qualityFlags.length > 0) {
    bodyLines.push(`Photo Flags: ${input.qualityFlags.join(', ')}`);
  }

  bodyLines.push('');
  input.fields.slice(0, 10).forEach((f) => bodyLines.push(formatFieldLine(f, true)));

  if (input.anomalies.length > 0) {
    bodyLines.push('');
    bodyLines.push('Audit Checks:');
    input.anomalies.slice(0, 3).forEach((a) => {
      bodyLines.push(`[${a.severity}] ${a.message}`);
    });
  } else {
    bodyLines.push('');
    bodyLines.push('Audit Checks: Passed arithmetic & completeness validation.');
  }

  const body = clampText(bodyLines.join('\n'), WA_LIMITS.BODY_MAX);
  const footer = clampText(
    `Pre-Billing Gate · v${input.version} · ${input.docId.slice(0, 12)}`,
    WA_LIMITS.FOOTER_MAX
  );

  const hasCriticalAnomaly = input.anomalies.some((a) => a.severity === 'CRITICAL');
  const buttons: WhatsAppReplyButton[] = hasCriticalAnomaly || band === 'LOW'
    ? [
        {
          type: 'reply',
          reply: {
            id: encodeButtonId('EDIT_FIELDS', input.docId, 'DISPATCHER', input.version),
            title: 'Edit Fields',
          },
        },
        {
          type: 'reply',
          reply: {
            id: encodeButtonId('HOLD_QUERY', input.docId, 'DISPATCHER', input.version),
            title: 'Hold & Query',
          },
        },
        {
          type: 'reply',
          reply: {
            id: encodeButtonId('RETAKE_PHOTO', input.docId, 'DISPATCHER', input.version),
            title: 'Request Retake',
          },
        },
      ]
    : [
        {
          type: 'reply',
          reply: {
            id: encodeButtonId('APPROVE_BILLING', input.docId, 'DISPATCHER', input.version),
            title: 'Approve Billing',
          },
        },
        {
          type: 'reply',
          reply: {
            id: encodeButtonId('EDIT_FIELDS', input.docId, 'DISPATCHER', input.version),
            title: 'Edit Fields',
          },
        },
        {
          type: 'reply',
          reply: {
            id: encodeButtonId('HOLD_QUERY', input.docId, 'DISPATCHER', input.version),
            title: 'Hold & Query',
          },
        },
      ];

  const message: WhatsAppInteractiveMessagePayload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '+27110004800', // Operations desk WA number placeholder
    type: 'interactive',
    interactive: {
      type: 'button',
      header: { type: 'text', text: header },
      body: { text: body },
      footer: { text: footer },
      action: { buttons },
    },
  };

  return {
    audience: 'DISPATCHER',
    confidenceBand: band,
    routingDecision: hasCriticalAnomaly || band === 'LOW' ? 'HOLD_COMPLIANCE' : 'BILLING_AUDIT',
    message,
    metrics: computeCardMetrics(message),
    generatedAt: new Date().toISOString(),
  };
}

export interface TransitionResult {
  allowed: boolean;
  reason: string;
  nextStage: BillingStage;
  nextActionType:
    | 'DRIVER_CONFIRMED_SLIP'
    | 'BILLING_APPROVED'
    | 'DOCUMENT_DISPUTED'
    | 'REUPLOAD_REQUESTED'
    | 'HOLD_QUERY_OPENED';
}

export function resolveButtonTransition(
  currentStage: BillingStage,
  action: WhatsAppButtonAction,
  role: CardAudience
): TransitionResult {
  if (currentStage === 'DISPATCHER_APPROVED_BILLING') {
    return {
      allowed: false,
      reason: 'Document is already locked and approved for billing.',
      nextStage: currentStage,
      nextActionType: 'BILLING_APPROVED',
    };
  }

  switch (action) {
    case 'CONFIRM_SLIP':
      if (role !== 'DRIVER') {
        return {
          allowed: false,
          reason: 'Only drivers can tap Confirm Slip.',
          nextStage: currentStage,
          nextActionType: 'DRIVER_CONFIRMED_SLIP',
        };
      }
      return {
        allowed: true,
        reason: 'Driver confirmed extracted fields; escalated to dispatcher pre-billing review.',
        nextStage: 'DRIVER_CONFIRMED',
        nextActionType: 'DRIVER_CONFIRMED_SLIP',
      };
    case 'APPROVE_BILLING':
      if (role !== 'DISPATCHER') {
        return {
          allowed: false,
          reason: 'Only dispatchers can approve final billing.',
          nextStage: currentStage,
          nextActionType: 'BILLING_APPROVED',
        };
      }
      return {
        allowed: true,
        reason: 'Dispatcher approved extracted document for final billing.',
        nextStage: 'DISPATCHER_APPROVED_BILLING',
        nextActionType: 'BILLING_APPROVED',
      };
    case 'DISPUTE':
    case 'EDIT_FIELDS':
    case 'SEND_NOTE':
      return {
        allowed: true,
        reason: `${role === 'DRIVER' ? 'Driver' : 'Dispatcher'} flagged fields for manual correction.`,
        nextStage: 'DISPUTED',
        nextActionType: 'DOCUMENT_DISPUTED',
      };
    case 'RETAKE_PHOTO':
      return {
        allowed: true,
        reason: 'Replacement clear photo requested via WhatsApp.',
        nextStage: 'REUPLOAD_REQUESTED',
        nextActionType: 'REUPLOAD_REQUESTED',
      };
    case 'HOLD_QUERY':
    case 'CALL_DISPATCH':
      return {
        allowed: true,
        reason: 'Document placed on billing hold pending dispatch query resolution.',
        nextStage: 'HOLD_QUERY',
        nextActionType: 'HOLD_QUERY_OPENED',
      };
  }
}

export function buildPreClearanceAlertCard(params: {
  tripId: string;
  tripRef: string;
  vehicleReg: string;
  borderPost: string;
  recipientPhone: string;
  missingItems: string[];
  bursStatus: string;
}): WhatsAppInteractiveMessagePayload {
  const header = clampText(`HOLD · ${params.tripRef} Pre-Clearance`, WA_LIMITS.HEADER_MAX);
  const body = clampText(
    [
      `Vehicle ${params.vehicleReg} is BLOCKED from departing toward ${params.borderPost}.`,
      `BURS Status: ${params.bursStatus}`,
      '',
      'Missing / Expired Gates:',
      ...params.missingItems.map((item) => `• ${item}`),
      '',
      'Do not proceed to border without PROCEED TO BORDER clearance (risk: P10,000 fine).',
    ].join('\n'),
    WA_LIMITS.BODY_MAX
  );

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.recipientPhone,
    type: 'interactive',
    interactive: {
      type: 'button',
      header: { type: 'text', text: header },
      body: { text: body },
      footer: { text: clampText('SADC Border Compliance Gate', WA_LIMITS.FOOTER_MAX) },
      action: {
        buttons: [
          {
            type: 'reply',
            reply: {
              id: `cmp:ACK:${params.tripId.slice(0, 32)}`,
              title: 'Acknowledge Hold',
            },
          },
          {
            type: 'reply',
            reply: {
              id: `cmp:UPD:${params.tripId.slice(0, 32)}`,
              title: 'Submit BURS Ref',
            },
          },
          {
            type: 'reply',
            reply: {
              id: `cmp:ESC:${params.tripId.slice(0, 32)}`,
              title: 'Call Clearing',
            },
          },
        ],
      },
    },
  };
}

export function buildComplianceExpiryCard(params: {
  alertId: string;
  entityLabel: string;
  requirement: ComplianceRequirement;
  daysRemaining: number;
  expiryDate: string;
  recipientPhone: string;
}): WhatsAppInteractiveMessagePayload {
  const urgency =
    params.daysRemaining <= 0
      ? 'EXPIRED'
      : params.daysRemaining <= 3
        ? 'CRITICAL (<=3d)'
        : params.daysRemaining <= 14
          ? 'WARNING (<=14d)'
          : 'UPCOMING (<=30d)';

  const header = clampText(
    `${params.requirement} ${urgency} · ${params.entityLabel}`,
    WA_LIMITS.HEADER_MAX
  );
  const body = clampText(
    [
      `Compliance Alert for ${params.entityLabel}`,
      `Document: ${params.requirement}`,
      `Expiry Date: ${params.expiryDate} (${params.daysRemaining} day(s) remaining)`,
      '',
      'Cross-border dispatch will be gated if not renewed prior to expiry.',
    ].join('\n'),
    WA_LIMITS.BODY_MAX
  );

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.recipientPhone,
    type: 'interactive',
    interactive: {
      type: 'button',
      header: { type: 'text', text: header },
      body: { text: body },
      footer: { text: 'Fr8ConnectionChat Compliance' },
      action: {
        buttons: [
          {
            type: 'reply',
            reply: { id: `alt:ACK:${params.alertId.slice(0, 32)}`, title: 'Acknowledge' },
          },
          {
            type: 'reply',
            reply: { id: `alt:REN:${params.alertId.slice(0, 32)}`, title: 'Mark Renewed' },
          },
          {
            type: 'reply',
            reply: { id: `alt:HOLD:${params.alertId.slice(0, 32)}`, title: 'Hold Rig' },
          },
        ],
      },
    },
  };
}

export const WHATSAPP_BUTTON_ACTIONS: Array<{
  action: WhatsAppButtonAction;
  label: string;
  audienceHint: 'DRIVER' | 'DISPATCHER' | 'BOTH';
}> = [
  { action: 'CONFIRM_SLIP', label: 'Confirm Slip', audienceHint: 'DRIVER' },
  { action: 'APPROVE_BILLING', label: 'Approve Billing', audienceHint: 'DISPATCHER' },
  { action: 'DISPUTE', label: 'Fix / Dispute', audienceHint: 'BOTH' },
  { action: 'EDIT_FIELDS', label: 'Edit Fields', audienceHint: 'DISPATCHER' },
  { action: 'RETAKE_PHOTO', label: 'Retake Photo', audienceHint: 'BOTH' },
  { action: 'HOLD_QUERY', label: 'Hold & Query', audienceHint: 'DISPATCHER' },
  { action: 'CALL_DISPATCH', label: 'Call Dispatch', audienceHint: 'DRIVER' },
  { action: 'SEND_NOTE', label: 'Send Note', audienceHint: 'DRIVER' },
];

export interface MetaValidationIssue {
  field: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
}

export interface MetaValidationResult {
  valid: boolean;
  errors: MetaValidationIssue[];
  warnings: MetaValidationIssue[];
  metrics: CardConstraintMetrics;
}

/**
 * Validates a Meta WhatsApp Cloud API interactive button message payload
 * against Cloud API v21.0 limits and Fr8ConnectionChat callback ID parsing rules.
 */
export function validateMetaWhatsAppPayload(
  payload: WhatsAppInteractiveMessagePayload,
  expectedDocId?: string,
  expectedVersion?: number
): MetaValidationResult {
  const errors: MetaValidationIssue[] = [];
  const warnings: MetaValidationIssue[] = [];
  const metrics = computeCardMetrics(payload);

  if (payload.messaging_product !== 'whatsapp') {
    errors.push({
      field: 'messaging_product',
      severity: 'ERROR',
      message: 'messaging_product must be "whatsapp".',
    });
  }
  if (payload.type !== 'interactive' || payload.interactive?.type !== 'button') {
    errors.push({
      field: 'type',
      severity: 'ERROR',
      message: 'Message type must be "interactive" with interactive.type "button".',
    });
  }

  const phone = (payload.to ?? '').trim();
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
    errors.push({
      field: 'to',
      severity: 'ERROR',
      message: 'Recipient phone must use E.164 format (e.g. +27824419012).',
    });
  }

  const headerText = payload.interactive?.header?.text ?? '';
  if (headerText.trim().length === 0) {
    errors.push({
      field: 'header',
      severity: 'ERROR',
      message: 'Header text cannot be empty.',
    });
  } else if (headerText.length > WA_LIMITS.HEADER_MAX) {
    errors.push({
      field: 'header',
      severity: 'ERROR',
      message: `Header exceeds ${WA_LIMITS.HEADER_MAX} characters (${headerText.length}/${WA_LIMITS.HEADER_MAX}).`,
    });
  }

  const bodyText = payload.interactive?.body?.text ?? '';
  if (bodyText.trim().length === 0) {
    errors.push({
      field: 'body',
      severity: 'ERROR',
      message: 'Body text cannot be empty.',
    });
  } else if (bodyText.length > WA_LIMITS.BODY_MAX) {
    errors.push({
      field: 'body',
      severity: 'ERROR',
      message: `Body exceeds ${WA_LIMITS.BODY_MAX} characters (${bodyText.length}/${WA_LIMITS.BODY_MAX}).`,
    });
  }

  const footerText = payload.interactive?.footer?.text ?? '';
  if (footerText.length > WA_LIMITS.FOOTER_MAX) {
    errors.push({
      field: 'footer',
      severity: 'ERROR',
      message: `Footer exceeds ${WA_LIMITS.FOOTER_MAX} characters (${footerText.length}/${WA_LIMITS.FOOTER_MAX}).`,
    });
  }

  const buttons = payload.interactive?.action?.buttons ?? [];
  if (buttons.length < 1 || buttons.length > WA_LIMITS.BUTTON_COUNT_MAX) {
    errors.push({
      field: 'buttons',
      severity: 'ERROR',
      message: `Interactive cards require 1 to ${WA_LIMITS.BUTTON_COUNT_MAX} reply buttons (found ${buttons.length}).`,
    });
  }

  const seenTitles = new Set<string>();
  const seenIds = new Set<string>();
  buttons.forEach((btn, idx) => {
    const label = `Button ${idx + 1}`;
    const title = btn.reply?.title ?? '';
    const id = btn.reply?.id ?? '';

    if (title.trim().length === 0) {
      errors.push({
        field: `buttons[${idx}].title`,
        severity: 'ERROR',
        message: `${label} title cannot be empty.`,
      });
    } else if (title.length > WA_LIMITS.BUTTON_TITLE_MAX) {
      errors.push({
        field: `buttons[${idx}].title`,
        severity: 'ERROR',
        message: `${label} title exceeds ${WA_LIMITS.BUTTON_TITLE_MAX} characters (${title.length}/${WA_LIMITS.BUTTON_TITLE_MAX}).`,
      });
    }
    const normTitle = title.trim().toLowerCase();
    if (normTitle && seenTitles.has(normTitle)) {
      errors.push({
        field: `buttons[${idx}].title`,
        severity: 'ERROR',
        message: `${label} duplicates another button title ("${title}").`,
      });
    }
    seenTitles.add(normTitle);

    if (id.trim().length === 0) {
      errors.push({
        field: `buttons[${idx}].id`,
        severity: 'ERROR',
        message: `${label} callback ID cannot be empty.`,
      });
    } else if (id.length > 256) {
      errors.push({
        field: `buttons[${idx}].id`,
        severity: 'ERROR',
        message: `${label} callback ID exceeds Meta 256-char limit.`,
      });
    }
    if (id && seenIds.has(id)) {
      errors.push({
        field: `buttons[${idx}].id`,
        severity: 'ERROR',
        message: `${label} duplicates another button ID ("${id}").`,
      });
    }
    seenIds.add(id);

    if (id.trim().length > 0) {
      const parsed = parseButtonId(id);
      if (!parsed) {
        warnings.push({
          field: `buttons[${idx}].id`,
          severity: 'WARNING',
          message: `${label} ID is valid for Meta but does not match Fr8ConnectionChat webhook format (doc:<ACTION>:<docId>:<ROLE>:<version>).`,
        });
      } else {
        const safeExpected = expectedDocId
          ? expectedDocId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
          : null;
        if (safeExpected && parsed.docId !== safeExpected) {
          warnings.push({
            field: `buttons[${idx}].id`,
            severity: 'WARNING',
            message: `${label} ID targets docId "${parsed.docId}" instead of "${safeExpected}".`,
          });
        }
        if (expectedVersion !== undefined && parsed.version !== expectedVersion) {
          warnings.push({
            field: `buttons[${idx}].id`,
            severity: 'WARNING',
            message: `${label} ID targets v${parsed.version} instead of active v${expectedVersion} (webhook will reject as stale).`,
          });
        }
      }
    }
  });

  if (/\{\{[a-zA-Z0-9_]+\}\}/.test(`${headerText} ${bodyText} ${footerText}`)) {
    warnings.push({
      field: 'variables',
      severity: 'WARNING',
      message: 'Unresolved {{variable}} token detected in message copy.',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    metrics: {
      ...metrics,
      allValid: errors.length === 0,
    },
  };
}

