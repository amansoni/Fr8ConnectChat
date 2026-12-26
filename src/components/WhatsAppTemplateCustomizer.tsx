import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  BillingStage,
  CardAudience,
  ExtractedDocumentRecord,
  GeneratedWhatsAppCard,
  WhatsAppButtonAction,
  WhatsAppInteractiveMessagePayload,
  WhatsAppReplyButton,
} from '../../shared/types.ts';
import {
  WA_LIMITS,
  WHATSAPP_BUTTON_ACTIONS,
  docTypeLabel,
  encodeButtonId,
  parseButtonId,
  validateMetaWhatsAppPayload,
} from '../../shared/whatsappCardEngine.ts';

interface WhatsAppTemplateCustomizerProps {
  doc: ExtractedDocumentRecord;
  audience: CardAudience;
  activeCard: GeneratedWhatsAppCard;
  billingStage: BillingStage;
  locked: boolean;
  saving?: boolean;
  onSaveTemplate: (audience: CardAudience, nextCard: GeneratedWhatsAppCard) => Promise<void>;
  onResetAuto: () => void;
}

interface TestPayloadResult {
  validation: ReturnType<typeof validateMetaWhatsAppPayload>;
  metaSimulatedResponse: Record<string, unknown>;
  callbackSimulation: {
    buttonId: string;
    accepted: boolean;
    reason: string;
    nextStage?: string;
    nextActionType?: string;
    webhookSample?: Record<string, unknown>;
  } | null;
  testedAt: string;
}

type PresetId = 'AUTO' | 'LOW_LITERACY' | 'BILINGUAL' | 'ESCALATION';

function buildPresetMessage(
  preset: PresetId,
  doc: ExtractedDocumentRecord,
  audience: CardAudience,
  autoCard: GeneratedWhatsAppCard
): WhatsAppInteractiveMessagePayload {
  const label = docTypeLabel(doc.docType);
  const firstName = doc.driverName.split(' ')[0];
  const avgPct = Math.round(doc.overallConfidence * 100);
  const keySummary = doc.extractedFields
    .slice(0, 4)
    .map((f) => `${f.label}: ${f.value || '?'}${f.unit ? ` ${f.unit}` : ''}`)
    .join('\n');

  if (preset === 'AUTO') {
    return JSON.parse(JSON.stringify(autoCard.message)) as WhatsAppInteractiveMessagePayload;
  }

  if (preset === 'LOW_LITERACY') {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: audience === 'DRIVER' ? doc.driverPhone : '+27110004800',
      type: 'interactive',
      interactive: {
        type: 'button',
        header: { type: 'text', text: `${label} · ${doc.vehicleReg}`.slice(0, 60) },
        body: {
          text: `${firstName}, check your slip:\n\n${keySummary}\n\nIs this right? Tap below.`.slice(
            0,
            1024
          ),
        },
        footer: { text: `${doc.tripRef} · Tap 1 button` },
        action: {
          buttons: [
            {
              type: 'reply',
              reply: {
                id: encodeButtonId(
                  audience === 'DRIVER' ? 'CONFIRM_SLIP' : 'APPROVE_BILLING',
                  doc.id,
                  audience,
                  doc.version
                ),
                title: audience === 'DRIVER' ? 'Yes, Correct' : 'Approve',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('RETAKE_PHOTO', doc.id, audience, doc.version),
                title: 'Retake Photo',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('CALL_DISPATCH', doc.id, 'DRIVER', doc.version),
                title: 'Call Help',
              },
            },
          ],
        },
      },
    };
  }

  if (preset === 'BILINGUAL') {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: audience === 'DRIVER' ? doc.driverPhone : '+27110004800',
      type: 'interactive',
      interactive: {
        type: 'button',
        header: { type: 'text', text: `${label} Check / Netefatsa · ${doc.tripRef}`.slice(0, 60) },
        body: {
          text: [
            `EN: Confirm ${label} for ${doc.vehicleReg} (${avgPct}% OCR).`,
            `TN/ST: Netefatsa tlaleletso ya ${doc.vehicleReg}.`,
            '',
            keySummary,
            '',
            'Tap Confirm / Tobetsa Dumela.',
          ]
            .join('\n')
            .slice(0, 1024),
        },
        footer: { text: `Kalahari Dispatch · v${doc.version}` },
        action: {
          buttons: [
            {
              type: 'reply',
              reply: {
                id: encodeButtonId(
                  audience === 'DRIVER' ? 'CONFIRM_SLIP' : 'APPROVE_BILLING',
                  doc.id,
                  audience,
                  doc.version
                ),
                title: audience === 'DRIVER' ? 'Confirm / Dumela' : 'Approve Billing',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('DISPUTE', doc.id, audience, doc.version),
                title: 'Wrong / Phoso',
              },
            },
            {
              type: 'reply',
              reply: {
                id: encodeButtonId('RETAKE_PHOTO', doc.id, audience, doc.version),
                title: 'Retake / Senepe',
              },
            },
          ],
        },
      },
    };
  }

  // ESCALATION
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '+27110004800',
    type: 'interactive',
    interactive: {
      type: 'button',
      header: { type: 'text', text: `HOLD · ${label} Audit · ${doc.tripRef}`.slice(0, 60) },
      body: {
        text: [
          `Billing hold triggered for ${doc.vehicleReg} (${doc.driverName}).`,
          `OCR Confidence: ${avgPct}% (lowest ${Math.round(doc.lowestConfidence * 100)}%).`,
          '',
          keySummary,
          '',
          'Manual verification required before invoice release.',
        ]
          .join('\n')
          .slice(0, 1024),
      },
      footer: { text: `Escalation Desk · v${doc.version}` },
      action: {
        buttons: [
          {
            type: 'reply',
            reply: {
              id: encodeButtonId('HOLD_QUERY', doc.id, 'DISPATCHER', doc.version),
              title: 'Hold & Query',
            },
          },
          {
            type: 'reply',
            reply: {
              id: encodeButtonId('EDIT_FIELDS', doc.id, 'DISPATCHER', doc.version),
              title: 'Edit Fields',
            },
          },
          {
            type: 'reply',
            reply: {
              id: encodeButtonId('RETAKE_PHOTO', doc.id, 'DISPATCHER', doc.version),
              title: 'Request Retake',
            },
          },
        ],
      },
    },
  };
}

export function WhatsAppTemplateCustomizer({
  doc,
  audience,
  activeCard,
  billingStage,
  locked,
  saving = false,
  onSaveTemplate,
  onResetAuto,
}: WhatsAppTemplateCustomizerProps) {
  const [draft, setDraft] = useState<WhatsAppInteractiveMessagePayload>(() =>
    JSON.parse(JSON.stringify(activeCard.message)) as WhatsAppInteractiveMessagePayload
  );
  const [rawIdMode, setRawIdMode] = useState<Record<number, boolean>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestPayloadResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const validation = useMemo(
    () => validateMetaWhatsAppPayload(draft, doc.id, doc.version),
    [draft, doc.id, doc.version]
  );

  const updateInteractive = (
    updater: (prev: WhatsAppInteractiveMessagePayload['interactive']) => WhatsAppInteractiveMessagePayload['interactive']
  ) => {
    setDraft((prev) => ({
      ...prev,
      interactive: updater(prev.interactive),
    }));
    setSaveNotice(null);
  };

  const applyPreset = (preset: PresetId) => {
    setDraft(buildPresetMessage(preset, doc, audience, activeCard));
    setTestResult(null);
    setTestError(null);
    setSaveNotice(null);
  };

  const insertVariable = (token: string) => {
    const resolvedMap: Record<string, string> = {
      '{{tripRef}}': doc.tripRef,
      '{{vehicleReg}}': doc.vehicleReg,
      '{{driverName}}': doc.driverName.split(' ')[0],
      '{{docType}}': docTypeLabel(doc.docType),
      '{{confidence}}': `${Math.round(doc.overallConfidence * 100)}%`,
    };
    const replacement = resolvedMap[token] ?? token;
    updateInteractive((prev) => ({
      ...prev,
      body: { text: `${prev.body.text}${prev.body.text.endsWith('\n') || !prev.body.text ? '' : ' '}${replacement}` },
    }));
  };

  const updateButton = (idx: number, patch: Partial<WhatsAppReplyButton['reply']>) => {
    updateInteractive((prev) => ({
      ...prev,
      action: {
        buttons: prev.action.buttons.map((btn, i) =>
          i === idx ? { ...btn, reply: { ...btn.reply, ...patch } } : btn
        ),
      },
    }));
  };

  const moveButton = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    updateInteractive((prev) => {
      const next = [...prev.action.buttons];
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, action: { buttons: next } };
    });
  };

  const addButton = () => {
    if (draft.interactive.action.buttons.length >= WA_LIMITS.BUTTON_COUNT_MAX) return;
    const defaultAction: WhatsAppButtonAction =
      audience === 'DRIVER' ? 'SEND_NOTE' : 'HOLD_QUERY';
    updateInteractive((prev) => ({
      ...prev,
      action: {
        buttons: [
          ...prev.action.buttons,
          {
            type: 'reply',
            reply: {
              id: encodeButtonId(defaultAction, doc.id, audience, doc.version),
              title: audience === 'DRIVER' ? 'Send Note' : 'Hold & Query',
            },
          },
        ],
      },
    }));
  };

  const removeButton = (idx: number) => {
    if (draft.interactive.action.buttons.length <= 1) return;
    updateInteractive((prev) => ({
      ...prev,
      action: { buttons: prev.action.buttons.filter((_, i) => i !== idx) },
    }));
  };

  const handleTestPayload = async (simulateButtonId?: string) => {
    setTesting(true);
    setTestError(null);
    try {
      const res = await fetch('/api/whatsapp/test-payload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docId: doc.id,
          currentStage: billingStage,
          currentVersion: doc.version,
          ...(simulateButtonId ? { simulateButtonId } : {}),
          payload: draft,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Payload dry-run failed.');
      }
      setTestResult(data as TestPayloadResult);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Unable to test payload.');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!validation.valid) return;
    const updatedCard: GeneratedWhatsAppCard = {
      ...activeCard,
      message: draft,
      metrics: validation.metrics,
      generatedAt: new Date().toISOString(),
    };
    await onSaveTemplate(audience, updatedCard);
    setSaveNotice(`Saved customized ${audience.toLowerCase()} template to card.`);
  };

  const headerLen = draft.interactive.header.text.length;
  const bodyLen = draft.interactive.body.text.length;
  const footerLen = draft.interactive.footer.text.length;

  return (
    <div className="p-4 space-y-4 bg-surface">
      {/* Presets & Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-hairline">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-ink-muted mr-1">Preset:</span>
          {(
            [
              ['AUTO', 'Auto'],
              ['LOW_LITERACY', 'Short / Simple'],
              ['BILINGUAL', 'EN / ST'],
              ['ESCALATION', 'Escalation'],
            ] as Array<[PresetId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={locked}
              onClick={() => applyPreset(id)}
              className="px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-ink border border-border-hairline hover:bg-surface-muted disabled:opacity-50 rounded transition-colors whitespace-nowrap"
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={locked}
          onClick={() => {
            onResetAuto();
            applyPreset('AUTO');
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-ink disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Recipient & Header */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-[11px] font-medium text-ink-muted mb-1">
            Recipient Phone (E.164)
          </span>
          <input
            type="text"
            value={draft.to}
            disabled={locked}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, to: e.target.value }));
              setSaveNotice(null);
            }}
            placeholder="+27824419012"
            className="w-full px-2.5 py-1.5 text-xs font-mono bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas"
          />
        </label>

        <label className="block">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-medium text-ink-muted">Header</span>
            <span
              className={`text-[10px] font-mono tabular-nums ${
                headerLen === 0 || headerLen > WA_LIMITS.HEADER_MAX ? 'text-critical' : 'text-ink-subtle'
              }`}
            >
              {headerLen}/{WA_LIMITS.HEADER_MAX}
            </span>
          </div>
          <input
            type="text"
            value={draft.interactive.header.text}
            disabled={locked}
            onChange={(e) =>
              updateInteractive((prev) => ({
                ...prev,
                header: { type: 'text', text: e.target.value },
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas"
          />
        </label>
      </div>

      {/* Body + variable inserters */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <span className="text-[11px] font-medium text-ink-muted">Message Body</span>
          <span
            className={`text-[10px] font-mono tabular-nums ${
              bodyLen === 0 || bodyLen > WA_LIMITS.BODY_MAX ? 'text-critical' : 'text-ink-subtle'
            }`}
          >
            {bodyLen}/{WA_LIMITS.BODY_MAX}
          </span>
        </div>
        <textarea
          rows={5}
          value={draft.interactive.body.text}
          disabled={locked}
          onChange={(e) =>
            updateInteractive((prev) => ({
              ...prev,
              body: { text: e.target.value },
            }))
          }
          className="w-full px-2.5 py-2 text-xs leading-relaxed bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas font-sans resize-y"
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-ink-subtle">Insert:</span>
          {['{{tripRef}}', '{{vehicleReg}}', '{{driverName}}', '{{docType}}', '{{confidence}}'].map(
            (token) => (
              <button
                key={token}
                type="button"
                disabled={locked}
                onClick={() => insertVariable(token)}
                className="px-1.5 py-0.5 text-[10px] font-mono text-brand hover:bg-brand-soft border border-border-hairline rounded disabled:opacity-50"
              >
                {token}
              </button>
            )
          )}
        </div>
      </div>

      {/* Footer */}
      <label className="block">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-medium text-ink-muted">Footer</span>
          <span
            className={`text-[10px] font-mono tabular-nums ${
              footerLen > WA_LIMITS.FOOTER_MAX ? 'text-critical' : 'text-ink-subtle'
            }`}
          >
            {footerLen}/{WA_LIMITS.FOOTER_MAX}
          </span>
        </div>
        <input
          type="text"
          value={draft.interactive.footer.text}
          disabled={locked}
          onChange={(e) =>
            updateInteractive((prev) => ({
              ...prev,
              footer: { text: e.target.value },
            }))
          }
          className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas"
        />
      </label>

      {/* Interactive Reply Buttons Editor */}
      <div className="space-y-2.5 pt-2 border-t border-border-hairline">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-ink">
            Reply Buttons ({draft.interactive.action.buttons.length}/{WA_LIMITS.BUTTON_COUNT_MAX})
          </span>
          <button
            type="button"
            disabled={locked || draft.interactive.action.buttons.length >= WA_LIMITS.BUTTON_COUNT_MAX}
            onClick={addButton}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-brand border border-border-hairline hover:bg-brand-soft disabled:opacity-40 rounded transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Add Button</span>
          </button>
        </div>

        <div className="divide-y divide-border-hairline border border-border-hairline rounded-md">
          {draft.interactive.action.buttons.map((btn, idx) => {
            const parsedId = parseButtonId(btn.reply.id);
            const titleLen = btn.reply.title.length;
            const isRaw = Boolean(rawIdMode[idx]);

            return (
              <div key={idx} className="p-3 space-y-2 bg-canvas/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-ink-muted">Button {idx + 1}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        setRawIdMode((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="px-1.5 py-0.5 text-[10px] font-mono text-ink-muted hover:text-ink border border-border-hairline rounded"
                    >
                      {isRaw ? 'Guided ID' : 'Raw ID'}
                    </button>
                    <button
                      type="button"
                      disabled={locked || idx === 0}
                      onClick={() => moveButton(idx, -1)}
                      aria-label="Move button up"
                      className="p-1 text-ink-muted hover:text-ink disabled:opacity-30"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={locked || idx === draft.interactive.action.buttons.length - 1}
                      onClick={() => moveButton(idx, 1)}
                      aria-label="Move button down"
                      className="p-1 text-ink-muted hover:text-ink disabled:opacity-30"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={locked || draft.interactive.action.buttons.length <= 1}
                      onClick={() => removeButton(idx)}
                      aria-label="Remove button"
                      className="p-1 text-ink-muted hover:text-critical disabled:opacity-30"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] text-ink-subtle">Label</span>
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          titleLen === 0 || titleLen > WA_LIMITS.BUTTON_TITLE_MAX
                            ? 'text-critical'
                            : 'text-ink-subtle'
                        }`}
                      >
                        {titleLen}/{WA_LIMITS.BUTTON_TITLE_MAX}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={btn.reply.title}
                      disabled={locked}
                      onChange={(e) => updateButton(idx, { title: e.target.value })}
                      className="w-full px-2 py-1 text-xs bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas"
                    />
                  </label>

                  {isRaw ? (
                    <label className="block">
                      <span className="block text-[10px] text-ink-subtle mb-0.5">
                        Raw Callback ID
                      </span>
                      <input
                        type="text"
                        value={btn.reply.id}
                        disabled={locked}
                        onChange={(e) => updateButton(idx, { id: e.target.value })}
                        className="w-full px-2 py-1 text-[11px] font-mono bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas"
                      />
                    </label>
                  ) : (
                    <label className="block">
                      <span className="block text-[10px] text-ink-subtle mb-0.5">
                        Mapped Action
                      </span>
                      <select
                        value={parsedId?.action ?? 'DISPUTE'}
                        disabled={locked}
                        onChange={(e) =>
                          updateButton(idx, {
                            id: encodeButtonId(
                              e.target.value as WhatsAppButtonAction,
                              doc.id,
                              audience,
                              doc.version
                            ),
                          })
                        }
                        className="w-full px-2 py-1 text-xs bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas"
                      >
                        {WHATSAPP_BUTTON_ACTIONS.map((opt) => (
                          <option key={opt.action} value={opt.action}>
                            {opt.action}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-mono text-ink-subtle truncate" title={btn.reply.id}>
                    ID: {btn.reply.id}
                  </span>
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => handleTestPayload(btn.reply.id)}
                    className="inline-flex items-center gap-1 text-brand hover:underline font-medium whitespace-nowrap shrink-0"
                  >
                    <Play className="w-2.5 h-2.5" />
                    <span>Dry-Run Tap</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Validation Issues */}
      {(validation.errors.length > 0 || validation.warnings.length > 0) && (
        <div className="space-y-1.5 pt-1">
          {validation.errors.map((err, i) => (
            <div
              key={`e-${i}`}
              className="px-3 py-1.5 bg-red-50 border border-red-200 rounded text-[11px] text-critical flex items-start gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{err.message}</span>
            </div>
          ))}
          {validation.warnings.map((warn, i) => (
            <div
              key={`w-${i}`}
              className="px-3 py-1.5 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900 flex items-start gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-warning" />
              <span>{warn.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border-hairline">
        <button
          type="button"
          disabled={testing}
          onClick={() => handleTestPayload()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink border border-border-hairline hover:bg-surface-muted rounded-md transition-colors whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{testing ? 'Validating…' : 'Test Meta Payload'}</span>
        </button>

        <button
          type="button"
          disabled={locked || saving || !validation.valid}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-md transition-colors whitespace-nowrap ml-auto"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving…' : 'Save Template'}</span>
        </button>
      </div>

      {saveNotice && (
        <div className="px-3 py-2 bg-green-50 border border-green-200 rounded text-xs text-nominal flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{saveNotice}</span>
        </div>
      )}

      {testError && (
        <div className="px-3 py-2 bg-red-50 border border-red-200 rounded text-xs text-critical">
          {testError}
        </div>
      )}

      {/* Dry-run Response Inspector */}
      {testResult && (
        <div className="bg-slate-950 text-slate-100 rounded-md overflow-hidden border border-slate-800">
          <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-[11px] font-mono">
            <span className={testResult.validation.valid ? 'text-emerald-400' : 'text-red-400'}>
              {testResult.validation.valid
                ? 'DRY RUN · META SCHEMA OK'
                : `DRY RUN · ${testResult.validation.errors.length} ERROR(S)`}
            </span>
            <span className="text-slate-400">
              {testResult.testedAt.slice(11, 19)} UTC
            </span>
          </div>

          {testResult.callbackSimulation && (
            <div className="px-3 py-2 border-b border-slate-800 text-[11px] bg-slate-900/70">
              <div
                className={`font-medium ${
                  testResult.callbackSimulation.accepted ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                Callback {testResult.callbackSimulation.accepted ? 'ACCEPTED' : 'REJECTED'}
                {testResult.callbackSimulation.nextStage
                  ? ` → ${testResult.callbackSimulation.nextStage}`
                  : ''}
              </div>
              <div className="text-slate-300 mt-0.5">{testResult.callbackSimulation.reason}</div>
            </div>
          )}

          <pre className="p-3 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-52">
            {JSON.stringify(
              testResult.callbackSimulation?.webhookSample ?? testResult.metaSimulatedResponse,
              null,
              2
            )}
          </pre>
        </div>
      )}
    </div>
  );
}
