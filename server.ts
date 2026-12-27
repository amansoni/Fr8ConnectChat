import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  buildComplianceExpiryCard,
  buildConfirmationCard,
  buildPreClearanceAlertCard,
  parseButtonId,
  resolveButtonTransition,
  runDocumentAnomalyChecks,
  validateMetaWhatsAppPayload,
} from './shared/whatsappCardEngine.ts';
import type {
  DocumentType,
  ExtractedField,
  BillingStage,
  ComplianceRequirement,
} from './shared/types.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '15mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const extractRequestSchema = z.object({
  docId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  docType: z.enum(['POD', 'WEIGHBRIDGE_SLIP', 'DIESEL_DOCKET']),
  tripId: z.string().min(1).max(128),
  tripRef: z.string().min(1).max(64),
  vehicleReg: z.string().min(1).max(32),
  driverName: z.string().min(1).max(120),
  driverPhone: z.string().min(4).max(32),
  imageBase64: z.string().min(10),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
});

const cardBuildRequestSchema = z.object({
  docId: z.string().min(1).max(128),
  tripRef: z.string().min(1).max(64),
  vehicleReg: z.string().min(1).max(32),
  driverName: z.string().min(1).max(120),
  driverPhone: z.string().min(4).max(32),
  docType: z.enum(['POD', 'WEIGHBRIDGE_SLIP', 'DIESEL_DOCKET']),
  qualityFlags: z.array(z.string().max(64)).max(10),
  version: z.number().int().min(1),
  driverConfirmedAt: z.string().max(64).optional(),
  extractedFields: z
    .array(
      z.object({
        key: z.string().min(1).max(64),
        label: z.string().min(1).max(80),
        value: z.string().max(160),
        confidence: z.number().min(0).max(1),
        unit: z.string().max(24).optional(),
        critical: z.boolean().optional(),
        needsReview: z.boolean().optional(),
      })
    )
    .min(1)
    .max(20),
});

const callbackRequestSchema = z.object({
  buttonId: z.string().min(5).max(120),
  currentStage: z.enum([
    'EXTRACTED',
    'DRIVER_CONFIRMED',
    'DISPATCHER_APPROVED_BILLING',
    'DISPUTED',
    'REUPLOAD_REQUESTED',
    'HOLD_QUERY',
  ]),
  currentVersion: z.number().int().min(1),
  note: z.string().max(240).optional(),
  document: cardBuildRequestSchema,
});

const complianceGateSchema = z.object({
  tripId: z.string().min(1).max(128),
  tripRef: z.string().min(1).max(64),
  vehicleReg: z.string().min(1).max(32),
  borderPost: z.string().min(1).max(64),
  recipientPhone: z.string().min(4).max(32),
  bursStatus: z.enum(['PENDING', 'PROCEED_TO_BORDER', 'HOLD']),
  bursReference: z.string().max(64),
  sad500Ref: z.string().max(64),
  rfmRef: z.string().max(64),
  sadcOriginCertRef: z.string().max(64),
  cofExpiryDate: z.string().max(16),
  cbrtaExpiryDate: z.string().max(16),
  yellowCardExpiryDate: z.string().max(16),
  pdpExpiryDate: z.string().max(16),
  passportExpiryDate: z.string().max(16),
});

const complianceAlertCardSchema = z.object({
  alertId: z.string().min(1).max(128),
  entityLabel: z.string().min(1).max(120),
  requirement: z.enum([
    'COF',
    'PDP',
    'CBRTA_PERMIT',
    'PASSPORT',
    'YELLOW_CARD',
    'BURS_PRE_CLEARANCE',
  ]),
  daysRemaining: z.number(),
  expiryDate: z.string().max(16),
  recipientPhone: z.string().min(4).max(32),
});

function docFieldGuidance(docType: DocumentType): string {
  if (docType === 'POD') {
    return 'Extract keys: consignment_no, delivery_date, receiver_name, receiver_signature (Signed/Missing/Unclear), packages_qty, condition_notes, stamp_present (Yes/No).';
  }
  if (docType === 'WEIGHBRIDGE_SLIP') {
    return 'Extract keys: ticket_no, weigh_date, gross_mass (kg), tare_mass (kg), net_mass (kg), vehicle_reg, station_name.';
  }
  return 'Extract keys: receipt_no, receipt_date, station_name, litres (L), unit_price (ZAR/L or BWP/L), total_amount, currency (ZAR/BWP/USD), odometer_km.';
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'fr8connectionchat-api' });
});

app.post('/api/documents/extract', async (req, res) => {
  const parsed = extractRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid extraction request payload', details: parsed.error.flatten() });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server. Check Settings > Secrets.',
    });
    return;
  }

  const input = parsed.data;
  const cleanBase64 = input.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a SADC cross-border freight OCR engine specialized in extracting structured fields from driver-uploaded photos, including rain-stained, crumpled, skewed, or faded thermal-printed slips. Never hallucinate unreadable digits: output empty string and a low confidence score (< 0.55) when illegible. Always evaluate image quality flags (e.g. rain_stained, thermal_fade, low_light, skewed, glare, cropped, stamped).',
      input: [
        {
          type: 'image',
          mime_type: input.mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: `Document type: ${input.docType}. Trip: ${input.tripRef}. Vehicle: ${input.vehicleReg}. ${docFieldGuidance(input.docType)} Return JSON matching the requested schema.`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            qualityFlags: {
              type: 'array',
              items: { type: 'string' },
            },
            extractedFields: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  key: { type: 'string' },
                  label: { type: 'string' },
                  value: { type: 'string' },
                  confidence: { type: 'number' },
                  unit: { type: 'string' },
                  critical: { type: 'boolean' },
                },
                required: ['key', 'label', 'value', 'confidence'],
              },
            },
          },
          required: ['qualityFlags', 'extractedFields'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty extraction response.' });
      return;
    }

    const ocrResult = JSON.parse(rawText) as {
      qualityFlags?: string[];
      extractedFields?: ExtractedField[];
    };

    const qualityFlags = (ocrResult.qualityFlags ?? []).slice(0, 10);
    const extractedFields: ExtractedField[] = (ocrResult.extractedFields ?? [])
      .slice(0, 20)
      .map((f) => {
        const clamped = Math.max(0, Math.min(1, Number(f.confidence) || 0));
        return {
          key: String(f.key || 'field').slice(0, 64),
          label: String(f.label || f.key || 'Field').slice(0, 80),
          value: String(f.value ?? '').slice(0, 160),
          confidence: Number(clamped.toFixed(2)),
          ...(f.unit ? { unit: String(f.unit).slice(0, 24) } : {}),
          critical: Boolean(f.critical),
          needsReview: clamped < 0.85,
        };
      });

    if (extractedFields.length === 0) {
      res.status(422).json({ error: 'No structured fields could be extracted from the image.' });
      return;
    }

    const overallConfidence = Number(
      (extractedFields.reduce((sum, f) => sum + f.confidence, 0) / extractedFields.length).toFixed(2)
    );
    const lowestConfidence = Number(
      Math.min(...extractedFields.map((f) => f.confidence)).toFixed(2)
    );

    const anomalies = runDocumentAnomalyChecks(input.docType, extractedFields, qualityFlags);

    const baseCardInput = {
      docId: input.docId,
      tripRef: input.tripRef,
      vehicleReg: input.vehicleReg,
      driverName: input.driverName,
      recipientPhone: input.driverPhone,
      docType: input.docType,
      fields: extractedFields,
      anomalies,
      qualityFlags,
      overallConfidence,
      lowestConfidence,
      version: 1,
    };

    const driverCard = buildConfirmationCard(baseCardInput, 'DRIVER');
    const dispatcherCard = buildConfirmationCard(baseCardInput, 'DISPATCHER');

    const nowIso = new Date().toISOString();

    res.json({
      action_type: 'DOCUMENT_EXTRACTED',
      docId: input.docId,
      tripId: input.tripId,
      tripRef: input.tripRef,
      vehicleReg: input.vehicleReg,
      driverName: input.driverName,
      driverPhone: input.driverPhone,
      docType: input.docType,
      qualityFlags,
      extractedFields,
      anomalies,
      overallConfidence,
      lowestConfidence,
      billingStage: 'EXTRACTED' satisfies BillingStage,
      version: 1,
      driverCard,
      dispatcherCard,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Extraction failed.';
    console.error('Gemini OCR error:', msg);
    const status = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
      ? 429
      : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
        ? 403
        : 500;
    res.status(status).json({ error: msg });
  }
});

app.post('/api/whatsapp/card', (req, res) => {
  const parsed = cardBuildRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid card payload', details: parsed.error.flatten() });
    return;
  }

  const d = parsed.data;
  const fields: ExtractedField[] = d.extractedFields.map((f) => ({
    ...f,
    needsReview: f.confidence < 0.85,
  }));
  const overallConfidence = Number(
    (fields.reduce((s, f) => s + f.confidence, 0) / fields.length).toFixed(2)
  );
  const lowestConfidence = Number(Math.min(...fields.map((f) => f.confidence)).toFixed(2));
  const anomalies = runDocumentAnomalyChecks(d.docType, fields, d.qualityFlags);

  const cardInput = {
    docId: d.docId,
    tripRef: d.tripRef,
    vehicleReg: d.vehicleReg,
    driverName: d.driverName,
    recipientPhone: d.driverPhone,
    docType: d.docType,
    fields,
    anomalies,
    qualityFlags: d.qualityFlags,
    overallConfidence,
    lowestConfidence,
    version: d.version,
    driverConfirmedAt: d.driverConfirmedAt,
  };

  const driverCard = buildConfirmationCard(cardInput, 'DRIVER');
  const dispatcherCard = buildConfirmationCard(cardInput, 'DISPATCHER');

  res.json({
    action_type: 'WHATSAPP_CARD_GENERATED',
    overallConfidence,
    lowestConfidence,
    anomalies,
    driverCard,
    dispatcherCard,
  });
});

app.post('/api/whatsapp/callback', (req, res) => {
  const parsed = callbackRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid callback payload', details: parsed.error.flatten() });
    return;
  }

  const { buttonId, currentStage, currentVersion, note, document: d } = parsed.data;
  const decoded = parseButtonId(buttonId);
  if (!decoded) {
    res.status(400).json({ error: 'Malformed WhatsApp reply button ID.' });
    return;
  }

  if (decoded.docId !== d.docId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)) {
    res.status(409).json({ error: 'Button callback docId does not match active document.' });
    return;
  }

  if (decoded.version !== currentVersion) {
    res.status(409).json({
      error: `Stale card tap ignored (expected v${currentVersion}, got v${decoded.version}).`,
    });
    return;
  }

  const transition = resolveButtonTransition(currentStage, decoded.action, decoded.role);
  if (!transition.allowed) {
    res.status(409).json({ error: transition.reason, billingStage: currentStage });
    return;
  }

  const nowIso = new Date().toISOString();
  const nextVersion = currentVersion + 1;
  const driverConfirmedAt =
    transition.nextStage === 'DRIVER_CONFIRMED'
      ? nowIso.slice(0, 16).replace('T', ' ') + ' UTC'
      : d.driverConfirmedAt;
  const dispatcherApprovedAt =
    transition.nextStage === 'DISPATCHER_APPROVED_BILLING'
      ? nowIso.slice(0, 16).replace('T', ' ') + ' UTC'
      : undefined;

  const fields: ExtractedField[] = d.extractedFields.map((f) => ({
    ...f,
    needsReview: f.confidence < 0.85,
  }));
  const overallConfidence = Number(
    (fields.reduce((s, f) => s + f.confidence, 0) / fields.length).toFixed(2)
  );
  const lowestConfidence = Number(Math.min(...fields.map((f) => f.confidence)).toFixed(2));
  const anomalies = runDocumentAnomalyChecks(d.docType, fields, d.qualityFlags);

  const cardInput = {
    docId: d.docId,
    tripRef: d.tripRef,
    vehicleReg: d.vehicleReg,
    driverName: d.driverName,
    recipientPhone: d.driverPhone,
    docType: d.docType,
    fields,
    anomalies,
    qualityFlags: d.qualityFlags,
    overallConfidence,
    lowestConfidence,
    version: nextVersion,
    driverConfirmedAt,
  };

  const driverCard = buildConfirmationCard(cardInput, 'DRIVER');
  const dispatcherCard = buildConfirmationCard(cardInput, 'DISPATCHER');

  res.json({
    action_type: transition.nextActionType,
    callback: decoded,
    reason: transition.reason,
    billingStage: transition.nextStage,
    version: nextVersion,
    driverConfirmedAt,
    dispatcherApprovedAt,
    lastCallbackNote: note || transition.reason,
    overallConfidence,
    lowestConfidence,
    anomalies,
    driverCard,
    dispatcherCard,
    updatedAt: nowIso,
  });
});

const testPayloadRequestSchema = z.object({
  docId: z.string().min(1).max(128),
  currentStage: z.enum([
    'EXTRACTED',
    'DRIVER_CONFIRMED',
    'DISPATCHER_APPROVED_BILLING',
    'DISPUTED',
    'REUPLOAD_REQUESTED',
    'HOLD_QUERY',
  ]),
  currentVersion: z.number().int().min(1),
  simulateButtonId: z.string().max(256).optional(),
  payload: z.object({
    messaging_product: z.string(),
    recipient_type: z.literal('individual'),
    to: z.string(),
    type: z.string(),
    interactive: z.object({
      type: z.string(),
      header: z.object({ type: z.literal('text'), text: z.string() }),
      body: z.object({ text: z.string() }),
      footer: z.object({ text: z.string() }),
      action: z.object({
        buttons: z.array(
          z.object({
            type: z.literal('reply'),
            reply: z.object({
              id: z.string(),
              title: z.string(),
            }),
          })
        ),
      }),
    }),
  }),
});

app.post('/api/whatsapp/test-payload', (req, res) => {
  const parsed = testPayloadRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      valid: false,
      error: 'Payload structure does not match Meta Cloud API interactive button schema.',
      details: parsed.error.flatten(),
    });
    return;
  }

  const { docId, currentStage, currentVersion, simulateButtonId, payload } = parsed.data;
  const validation = validateMetaWhatsAppPayload(
    payload as Parameters<typeof validateMetaWhatsAppPayload>[0],
    docId,
    currentVersion
  );

  let callbackSimulation: {
    buttonId: string;
    parsed: ReturnType<typeof parseButtonId>;
    accepted: boolean;
    reason: string;
    nextStage?: BillingStage;
    nextActionType?: string;
    webhookSample?: Record<string, unknown>;
  } | null = null;

  if (simulateButtonId) {
    const decoded = parseButtonId(simulateButtonId);
    const matchedButton = payload.interactive.action.buttons.find(
      (b) => b.reply.id === simulateButtonId
    );
    const safeDocId = docId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);

    if (!decoded) {
      callbackSimulation = {
        buttonId: simulateButtonId,
        parsed: null,
        accepted: false,
        reason: 'Malformed button ID — expected doc:<ACTION>:<docId>:<ROLE>:<version>.',
      };
    } else if (decoded.docId !== safeDocId) {
      callbackSimulation = {
        buttonId: simulateButtonId,
        parsed: decoded,
        accepted: false,
        reason: `Document mismatch (ID targets "${decoded.docId}", active doc is "${safeDocId}").`,
      };
    } else if (decoded.version !== currentVersion) {
      callbackSimulation = {
        buttonId: simulateButtonId,
        parsed: decoded,
        accepted: false,
        reason: `Stale card version (ID targets v${decoded.version}, active doc is v${currentVersion}).`,
      };
    } else {
      const transition = resolveButtonTransition(currentStage, decoded.action, decoded.role);
      callbackSimulation = {
        buttonId: simulateButtonId,
        parsed: decoded,
        accepted: transition.allowed,
        reason: transition.reason,
        nextStage: transition.nextStage,
        nextActionType: transition.nextActionType,
        webhookSample: {
          object: 'whatsapp_business_account',
          entry: [
            {
              changes: [
                {
                  field: 'messages',
                  value: {
                    messages: [
                      {
                        from: payload.to,
                        type: 'interactive',
                        interactive: {
                          type: 'button_reply',
                          button_reply: {
                            id: simulateButtonId,
                            title: matchedButton?.reply.title ?? decoded.action,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      };
    }
  }

  res.json({
    action_type: 'WHATSAPP_PAYLOAD_TESTED',
    dryRun: true,
    validation,
    metaSimulatedResponse: validation.valid
      ? {
          messaging_product: 'whatsapp',
          contacts: [{ input: payload.to, wa_id: payload.to.replace(/^\+/, '') }],
          messages: [{ id: `wamid.DRYRUN.${Date.now()}` }],
        }
      : {
          error: {
            message: validation.errors[0]?.message ?? 'Invalid message payload',
            type: 'OAuthException',
            code: 100,
          },
        },
    callbackSimulation,
    testedAt: new Date().toISOString(),
  });
});

app.post('/api/compliance/gate', (req, res) => {
  const parsed = complianceGateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid pre-clearance gate payload', details: parsed.error.flatten() });
    return;
  }

  const g = parsed.data;
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const checkExpiry = (label: string, dateStr: string, missing: string[]) => {
    if (!dateStr) {
      missing.push(`${label} expiry missing`);
      return;
    }
    const d = new Date(dateStr + 'T00:00:00');
    if (Number.isNaN(d.getTime()) || d.getTime() < now.getTime()) {
      missing.push(`${label} expired (${dateStr})`);
    }
  };

  const missingItems: string[] = [];
  if (g.bursStatus !== 'PROCEED_TO_BORDER' || !g.bursReference.trim()) {
    missingItems.push('BURS PROCEED TO BORDER reference not granted');
  }
  if (!g.sad500Ref.trim()) missingItems.push('SARS SAD500 export declaration missing');
  if (!g.rfmRef.trim()) missingItems.push('Road Freight Manifest (RFM) missing');
  if (!g.sadcOriginCertRef.trim()) missingItems.push('SADC Certificate of Origin missing');

  checkExpiry('Vehicle COF', g.cofExpiryDate, missingItems);
  checkExpiry('C-BRTA Goods Permit', g.cbrtaExpiryDate, missingItems);
  checkExpiry('SADC Yellow Card', g.yellowCardExpiryDate, missingItems);
  checkExpiry('Driver PrDP / PDP', g.pdpExpiryDate, missingItems);
  checkExpiry('Driver Passport', g.passportExpiryDate, missingItems);

  const cleared = missingItems.length === 0;
  const whatsappCard = cleared
    ? null
    : buildPreClearanceAlertCard({
        tripId: g.tripId,
        tripRef: g.tripRef,
        vehicleReg: g.vehicleReg,
        borderPost: g.borderPost,
        recipientPhone: g.recipientPhone,
        missingItems,
        bursStatus: g.bursStatus,
      });

  res.json({
    action_type: cleared ? 'PRE_CLEARANCE_GRANTED' : 'HOLD_PRE_CLEARANCE',
    cleared,
    missingItems,
    bursStatus: g.bursStatus,
    whatsappCard,
    checkedAt: new Date().toISOString(),
  });
});

app.post('/api/compliance/alert-card', (req, res) => {
  const parsed = complianceAlertCardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid compliance alert payload' });
    return;
  }
  const d = parsed.data;
  const card = buildComplianceExpiryCard({
    alertId: d.alertId,
    entityLabel: d.entityLabel,
    requirement: d.requirement as ComplianceRequirement,
    daysRemaining: d.daysRemaining,
    expiryDate: d.expiryDate,
    recipientPhone: d.recipientPhone,
  });
  res.json({ action_type: 'COMPLIANCE_ALERT_GENERATED', whatsappCard: card });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fr8ConnectionChat listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
