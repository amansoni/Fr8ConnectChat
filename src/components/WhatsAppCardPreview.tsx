import { useState } from 'react';
import { Check, Copy, AlertTriangle, CheckCircle2, Terminal } from 'lucide-react';
import type {
  BillingStage,
  CardAudience,
  ExtractedDocumentRecord,
  GeneratedWhatsAppCard,
} from '../../shared/types.ts';
import { WhatsAppTemplateCustomizer } from './WhatsAppTemplateCustomizer.tsx';

type PreviewMode = 'PREVIEW' | 'CUSTOMIZE' | 'JSON';

interface WhatsAppCardPreviewProps {
  driverCard: GeneratedWhatsAppCard;
  dispatcherCard: GeneratedWhatsAppCard;
  billingStage: BillingStage;
  doc?: ExtractedDocumentRecord;
  onButtonTap?: (buttonId: string, audience: CardAudience, title: string) => void;
  tapping?: boolean;
  savingTemplate?: boolean;
  onSaveTemplate?: (audience: CardAudience, nextCard: GeneratedWhatsAppCard) => Promise<void>;
  onResetAuto?: () => void;
  lastActionNotice?: string | null;
}

const STAGE_LABEL: Record<BillingStage, string> = {
  EXTRACTED: 'Awaiting Driver 1-Tap',
  DRIVER_CONFIRMED: 'Awaiting Dispatcher Approval',
  DISPATCHER_APPROVED_BILLING: 'Approved & Locked for Billing',
  DISPUTED: 'Flagged for Field Correction',
  REUPLOAD_REQUESTED: 'Clear Photo Requested',
  HOLD_QUERY: 'On Billing Hold / Query',
};

function buildMetaCurlSnippet(message: GeneratedWhatsAppCard['message']): string {
  const escaped = JSON.stringify(message).replace(/'/g, "'\\''");
  return [
    'curl -X POST "https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages" \\',
    '  -H "Authorization: Bearer ${WA_ACCESS_TOKEN}" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '${escaped}'`,
  ].join('\n');
}

export function WhatsAppCardPreview({
  driverCard,
  dispatcherCard,
  billingStage,
  doc,
  onButtonTap,
  tapping = false,
  savingTemplate = false,
  onSaveTemplate,
  onResetAuto,
  lastActionNotice,
}: WhatsAppCardPreviewProps) {
  const [audience, setAudience] = useState<CardAudience>(
    billingStage === 'DRIVER_CONFIRMED' || billingStage === 'DISPATCHER_APPROVED_BILLING'
      ? 'DISPATCHER'
      : 'DRIVER'
  );
  const [mode, setMode] = useState<PreviewMode>('PREVIEW');
  const [copiedTarget, setCopiedTarget] = useState<'json' | 'curl' | null>(null);

  const canCustomize = Boolean(doc && onSaveTemplate && onResetAuto);
  const activeMode: PreviewMode = mode === 'CUSTOMIZE' && !canCustomize ? 'PREVIEW' : mode;
  const activeCard = audience === 'DRIVER' ? driverCard : dispatcherCard;
  const { header, body, footer, action } = activeCard.message.interactive;
  const m = activeCard.metrics;
  const isLocked = billingStage === 'DISPATCHER_APPROVED_BILLING';

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(activeCard.message, null, 2));
      setCopiedTarget('json');
      window.setTimeout(() => setCopiedTarget(null), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(buildMetaCurlSnippet(activeCard.message));
      setCopiedTarget('curl');
      window.setTimeout(() => setCopiedTarget(null), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="bg-surface border border-border-hairline rounded-lg flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-border-hairline flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md">
          <button
            type="button"
            onClick={() => setAudience('DRIVER')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              audience === 'DRIVER'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Driver Card
          </button>
          <button
            type="button"
            onClick={() => setAudience('DISPATCHER')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              audience === 'DISPATCHER'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Dispatcher Card
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md">
          <button
            type="button"
            onClick={() => setMode('PREVIEW')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              activeMode === 'PREVIEW'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Preview
          </button>
          {canCustomize && (
            <button
              type="button"
              onClick={() => setMode('CUSTOMIZE')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeMode === 'CUSTOMIZE'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Customize
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode('JSON')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              activeMode === 'JSON'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            JSON
          </button>
        </div>
      </div>

      <div className="px-4 py-2 border-b border-border-hairline bg-canvas text-xs text-ink-muted flex flex-wrap items-center justify-between gap-2">
        <span>
          Stage: <strong className="font-medium text-ink">{STAGE_LABEL[billingStage]}</strong>
        </span>
        <span className="font-mono tabular-nums">
          {activeCard.confidenceBand} · {activeCard.routingDecision}
        </span>
      </div>

      {activeMode === 'CUSTOMIZE' && doc && onSaveTemplate && onResetAuto ? (
        <WhatsAppTemplateCustomizer
          key={`${doc.id}-${audience}-${activeCard.generatedAt}`}
          doc={doc}
          audience={audience}
          activeCard={activeCard}
          billingStage={billingStage}
          locked={isLocked}
          saving={savingTemplate}
          onSaveTemplate={onSaveTemplate}
          onResetAuto={onResetAuto}
        />
      ) : activeMode === 'JSON' ? (
        <div className="bg-slate-950 text-slate-100">
          <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-400">
              Meta Cloud API · v21.0
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCurl}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white border border-slate-700 hover:border-slate-500 rounded transition-colors whitespace-nowrap shrink-0"
              >
                {copiedTarget === 'curl' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Terminal className="w-3 h-3" />
                )}
                <span>{copiedTarget === 'curl' ? 'Copied cURL' : 'Copy cURL'}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white border border-slate-700 hover:border-slate-500 rounded transition-colors whitespace-nowrap shrink-0"
              >
                {copiedTarget === 'json' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedTarget === 'json' ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>
          </div>
          <div className="p-4 overflow-x-auto max-h-[460px]">
            <pre className="text-[12px] leading-relaxed font-mono">
              {JSON.stringify(activeCard.message, null, 2)}
            </pre>
          </div>
        </div>
      ) : (
        <div className="p-4 wa-chat-pattern">
          <div className="max-w-sm mx-auto">
            <div className="text-[11px] text-ink-muted mb-2 flex items-center justify-between px-1">
              <span>To: {activeCard.message.to}</span>
              <span className="font-mono">WhatsApp Cloud API</span>
            </div>

            <div className="bg-white rounded-lg shadow-xs overflow-hidden border border-black/10">
              <div className="px-3.5 pt-3 pb-2.5">
                <p className="text-[13px] font-semibold text-ink leading-snug">{header.text}</p>
                <p className="mt-2 text-[12.5px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words font-sans">
                  {body.text}
                </p>
                <p className="mt-2 text-[11px] text-ink-subtle">{footer.text}</p>
              </div>

              <div className="border-t border-slate-200 divide-y divide-slate-200">
                {action.buttons.map((btn) => (
                  <button
                    key={btn.reply.id}
                    type="button"
                    disabled={tapping || isLocked || !onButtonTap}
                    onClick={() => onButtonTap?.(btn.reply.id, audience, btn.reply.title)}
                    className="w-full py-2.5 px-3 text-[13px] font-medium text-[#027EB5] hover:bg-slate-50 disabled:text-slate-400 disabled:hover:bg-white transition-colors text-center"
                  >
                    {tapping ? 'Processing…' : btn.reply.title}
                  </button>
                ))}
              </div>
            </div>

            {isLocked && (
              <div className="mt-3 px-3 py-2 bg-white/95 border border-nominal/30 rounded-md flex items-center gap-2 text-xs text-ink">
                <CheckCircle2 className="w-4 h-4 text-nominal shrink-0" />
                <span>Billing approval is locked in the audit log. No further taps allowed.</span>
              </div>
            )}

            {lastActionNotice && !isLocked && (
              <div className="mt-3 px-3 py-2 bg-white/95 border border-border-hairline rounded-md text-xs text-ink">
                {lastActionNotice}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-border-hairline bg-canvas text-[11px] font-mono tabular-nums text-ink-muted flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>Hdr {m.headerLen}/{m.headerMax}</span>
        <span aria-hidden="true">·</span>
        <span>Body {m.bodyLen}/{m.bodyMax}</span>
        <span aria-hidden="true">·</span>
        <span>Ftr {m.footerLen}/{m.footerMax}</span>
        <span aria-hidden="true">·</span>
        <span>Btns {m.buttonCount}/3</span>
        <span aria-hidden="true">·</span>
        <span>Title max {m.maxButtonTitleLen}/{m.buttonTitleMax}</span>
        <span className="ml-auto inline-flex items-center gap-1 font-sans">
          {m.allValid ? (
            <span className="text-nominal font-medium">API limits valid</span>
          ) : (
            <span className="text-critical font-medium inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> Limit exceeded
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
