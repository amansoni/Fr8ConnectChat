import { useState } from 'react';
import { Check, Copy, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type {
  BillingStage,
  CardAudience,
  GeneratedWhatsAppCard,
} from '../../shared/types.ts';

interface WhatsAppCardPreviewProps {
  driverCard: GeneratedWhatsAppCard;
  dispatcherCard: GeneratedWhatsAppCard;
  billingStage: BillingStage;
  onButtonTap?: (buttonId: string, audience: CardAudience, title: string) => void;
  tapping?: boolean;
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

export function WhatsAppCardPreview({
  driverCard,
  dispatcherCard,
  billingStage,
  onButtonTap,
  tapping = false,
  lastActionNotice,
}: WhatsAppCardPreviewProps) {
  const [audience, setAudience] = useState<CardAudience>(
    billingStage === 'DRIVER_CONFIRMED' || billingStage === 'DISPATCHER_APPROVED_BILLING'
      ? 'DISPATCHER'
      : 'DRIVER'
  );
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const activeCard = audience === 'DRIVER' ? driverCard : dispatcherCard;
  const { header, body, footer, action } = activeCard.message.interactive;
  const m = activeCard.metrics;
  const isLocked = billingStage === 'DISPATCHER_APPROVED_BILLING';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(activeCard.message, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="bg-surface border border-border-hairline rounded-lg flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-border-hairline flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md">
          <button
            type="button"
            onClick={() => setAudience('DRIVER')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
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
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              audience === 'DISPATCHER'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Dispatcher Card
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowJson((prev) => !prev)}
            className="px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {showJson ? 'Preview Card' : 'Inspect JSON'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-nominal" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy JSON'}</span>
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

      {showJson ? (
        <div className="p-4 bg-slate-950 text-slate-100 overflow-x-auto max-h-[460px]">
          <pre className="text-[12px] leading-relaxed font-mono">
            {JSON.stringify(activeCard.message, null, 2)}
          </pre>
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
