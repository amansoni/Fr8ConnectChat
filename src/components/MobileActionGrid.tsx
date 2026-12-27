import {
  Clock,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';

interface MobileActionGridProps {
  pendingDocs: number;
  expiringSoon: number;
  clearedTrips: number;
  totalTrips: number;
  activeRigs: number;
  canUploadDocs: boolean;
  onUploadSlip: () => void;
  onOpenIntake: () => void;
  onOpenCompliance: () => void;
  onRefreshTraffic: () => void;
  onLogCheckIn: () => void;
}

export function MobileActionGrid({
  pendingDocs,
  expiringSoon,
  clearedTrips,
  totalTrips,
  activeRigs,
  canUploadDocs,
  onUploadSlip,
  onOpenIntake,
  onOpenCompliance,
  onRefreshTraffic,
  onLogCheckIn,
}: MobileActionGridProps) {
  return (
    <div className="md:hidden space-y-3">
      {/* Concise mobile status strip */}
      <div className="grid grid-cols-4 bg-surface border border-border-hairline rounded-lg divide-x divide-border-hairline text-center">
        <div className="py-2.5 px-1.5">
          <div className="text-base font-semibold font-mono tabular-nums text-ink leading-tight">
            {pendingDocs}
          </div>
          <div className="text-[10px] text-ink-muted leading-tight mt-0.5 truncate">
            Pending
          </div>
        </div>
        <div className="py-2.5 px-1.5">
          <div
            className={`text-base font-semibold font-mono tabular-nums leading-tight ${
              expiringSoon > 0 ? 'text-critical' : 'text-nominal'
            }`}
          >
            {expiringSoon}
          </div>
          <div className="text-[10px] text-ink-muted leading-tight mt-0.5 truncate">
            ≤14d Exp
          </div>
        </div>
        <div className="py-2.5 px-1.5">
          <div className="text-base font-semibold font-mono tabular-nums text-nominal leading-tight">
            {clearedTrips}/{totalTrips}
          </div>
          <div className="text-[10px] text-ink-muted leading-tight mt-0.5 truncate">
            Cleared
          </div>
        </div>
        <div className="py-2.5 px-1.5">
          <div className="text-base font-semibold font-mono tabular-nums text-ink leading-tight">
            {activeRigs}
          </div>
          <div className="text-[10px] text-ink-muted leading-tight mt-0.5 truncate">
            Active Rigs
          </div>
        </div>
      </div>

      {/* Primary full-width action button */}
      {canUploadDocs && (
        <button
          type="button"
          onClick={onUploadSlip}
          className="w-full min-h-[60px] px-4 py-3 bg-brand hover:bg-brand-hover active:opacity-95 text-white rounded-lg flex items-center justify-between gap-3 transition-colors shadow-xs"
        >
          <span className="inline-flex items-center gap-3">
            <Upload className="w-5 h-5 shrink-0" />
            <span className="text-base font-semibold">Upload Slip</span>
          </span>
          <span className="text-xs font-mono opacity-85">POD / Weigh / Fuel</span>
        </button>
      )}

      {/* 2-column grid of large high-contrast core action buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onOpenIntake}
          className="min-h-[64px] px-3.5 py-3 bg-surface hover:bg-canvas border border-border-hairline rounded-lg flex flex-col items-start justify-between gap-1.5 text-left transition-colors"
        >
          <div className="w-full flex items-center justify-between gap-2">
            <MessageSquareText className="w-5 h-5 text-brand shrink-0" />
            {pendingDocs > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-amber-100 text-amber-900 rounded tabular-nums">
                {pendingDocs}
              </span>
            )}
          </div>
          <span className="text-[13px] font-semibold text-ink leading-tight">
            WhatsApp Intake
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenCompliance}
          className="min-h-[64px] px-3.5 py-3 bg-surface hover:bg-canvas border border-border-hairline rounded-lg flex flex-col items-start justify-between gap-1.5 text-left transition-colors"
        >
          <div className="w-full flex items-center justify-between gap-2">
            <ShieldCheck className="w-5 h-5 text-brand shrink-0" />
            {expiringSoon > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-red-100 text-red-800 rounded tabular-nums">
                {expiringSoon}
              </span>
            )}
          </div>
          <span className="text-[13px] font-semibold text-ink leading-tight">
            Compliance Gate
          </span>
        </button>

        <button
          type="button"
          onClick={onRefreshTraffic}
          className="min-h-[64px] px-3.5 py-3 bg-surface hover:bg-canvas border border-border-hairline rounded-lg flex flex-col items-start justify-between gap-1.5 text-left transition-colors"
        >
          <RefreshCw className="w-5 h-5 text-brand shrink-0" />
          <span className="text-[13px] font-semibold text-ink leading-tight">
            Refresh Live Traffic
          </span>
        </button>

        <button
          type="button"
          onClick={onLogCheckIn}
          className="min-h-[64px] px-3.5 py-3 bg-surface hover:bg-canvas border border-border-hairline rounded-lg flex flex-col items-start justify-between gap-1.5 text-left transition-colors"
        >
          <Clock className="w-5 h-5 text-brand shrink-0" />
          <span className="text-[13px] font-semibold text-ink leading-tight">
            Log Check-In
          </span>
        </button>
      </div>
    </div>
  );
}
