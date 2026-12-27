import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloudRain, Clock, Activity } from 'lucide-react';
import {
  getRiskLevelMeta,
  type CorridorRiskAssessment,
} from '../lib/corridorRisk.ts';

interface CorridorRiskBadgeProps {
  risk: CorridorRiskAssessment;
  compact?: boolean;
  labelPrefix?: string;
}

export function CorridorRiskBadge({
  risk,
  compact = false,
  labelPrefix,
}: CorridorRiskBadgeProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const meta = getRiskLevelMeta(risk.level);

  const updatePosition = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 288;
    const popH = 265;
    const openUp = rect.bottom + popH + 12 > window.innerHeight && rect.top > popH;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.right - popW));
    const top = openUp ? rect.top - 8 : rect.bottom + 8;
    setCoords({ top, left, openUp });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleScrollOrResize = () => setOpen(false);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const handleEnter = () => {
    updatePosition();
    setOpen(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onMouseEnter={handleEnter}
        onMouseLeave={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          updatePosition();
          setOpen((prev) => !prev);
        }}
        onBlur={() => setOpen(false)}
        aria-label={`Predictive risk score ${risk.score} out of 100 (${meta.label})`}
        className={`inline-flex items-center gap-1.5 border rounded font-mono tabular-nums font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        } ${meta.badgeClass}`}
      >
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: meta.dotColor }}
        />
        <span>
          {labelPrefix ? `${labelPrefix} ` : compact ? '' : 'RISK '}
          {risk.score}
        </span>
        <span className="opacity-85">{meta.shortLabel}</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            onMouseEnter={() => setOpen(true)}
            onMouseLeave={() => setOpen(false)}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 288,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="bg-surface border border-border-hairline rounded-md shadow-xl p-3 text-left text-xs text-ink"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border-hairline">
              <span className="font-semibold text-ink">
                Predictive Risk · {risk.monthLabel}
              </span>
              <span
                className="font-mono tabular-nums font-semibold"
                style={{ color: meta.dotColor }}
              >
                {risk.score} / 100 ({meta.shortLabel})
              </span>
            </div>

            <div className="mt-2.5 space-y-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-ink-muted font-medium">
                    <CloudRain className="w-3 h-3" />
                    Seasonal Weather
                  </span>
                  <span className="font-mono tabular-nums font-medium text-ink">
                    {risk.weatherScore}/100
                  </span>
                </div>
                <div className="mt-1 h-1.5 bg-surface-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 rounded-full"
                    style={{ width: `${risk.weatherScore}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-ink-subtle leading-snug">
                  {risk.weatherSummary}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-ink-muted font-medium">
                    <Clock className="w-3 h-3" />
                    Border Congestion
                  </span>
                  <span className="font-mono tabular-nums font-medium text-ink">
                    {risk.congestionScore}/100
                  </span>
                </div>
                <div className="mt-1 h-1.5 bg-surface-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-600 rounded-full"
                    style={{ width: `${risk.congestionScore}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-ink-subtle leading-snug">
                  {risk.congestionSummary}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-ink-muted font-medium">
                    <Activity className="w-3 h-3" />
                    Live Signals
                  </span>
                  <span className="font-mono tabular-nums font-medium text-ink">
                    {risk.hasLiveSignal ? `${risk.liveSignalScore}/100` : 'N/A'}
                  </span>
                </div>
                {risk.hasLiveSignal && (
                  <div className="mt-1 h-1.5 bg-surface-muted rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${risk.liveSignalScore}%`,
                        backgroundColor: meta.dotColor,
                      }}
                    />
                  </div>
                )}
                <p className="mt-1 text-[11px] text-ink-subtle leading-snug">
                  {risk.liveSummary}
                </p>
              </div>
            </div>

            <div className="mt-2.5 pt-2 border-t border-border-hairline text-[11px] text-ink-muted leading-snug">
              <strong className="text-ink">Dispatch note:</strong> {risk.recommendedAction}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
