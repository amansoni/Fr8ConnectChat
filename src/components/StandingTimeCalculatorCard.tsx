import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import type { ActionLogRecord, TripRecord } from '../../shared/types.ts';
import {
  BASELINE_BY_RANGE,
  CORRIDOR_APPROACH_SEGMENTS,
  computeBorderDwellByCorridor,
  readTrafficCache,
  type CorridorId,
  type CorridorTrafficSnapshot,
} from '../lib/borderCheckins.ts';

type CurrencyCode = 'ZAR' | 'USD' | 'BWP';

interface StandingTimePrefs {
  currency: CurrencyCode;
  dailyRate: number;
  freeTimeHrs: number;
  rigOverrides: Partial<Record<CorridorId, number>>;
}

interface StandingTimeCalculatorCardProps {
  trips: TripRecord[];
  actionLogs: ActionLogRecord[];
  trafficSnapshots?: Partial<Record<CorridorId, CorridorTrafficSnapshot>>;
}

const PREFS_KEY = 'kd_demurrage_prefs_v1';

const CURRENCY_META: Record<CurrencyCode, { symbol: string; defaultDailyRate: number; label: string }> = {
  ZAR: { symbol: 'R', defaultDailyRate: 4800, label: 'ZAR (Rand)' },
  USD: { symbol: '$', defaultDailyRate: 260, label: 'USD (Dollar)' },
  BWP: { symbol: 'P', defaultDailyRate: 3500, label: 'BWP (Pula)' },
};

function loadPrefs(): StandingTimePrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) {
      return {
        currency: 'ZAR',
        dailyRate: CURRENCY_META.ZAR.defaultDailyRate,
        freeTimeHrs: 4,
        rigOverrides: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<StandingTimePrefs>;
    const currency: CurrencyCode =
      parsed.currency === 'USD' || parsed.currency === 'BWP' || parsed.currency === 'ZAR'
        ? parsed.currency
        : 'ZAR';
    return {
      currency,
      dailyRate:
        typeof parsed.dailyRate === 'number' && parsed.dailyRate >= 0
          ? parsed.dailyRate
          : CURRENCY_META[currency].defaultDailyRate,
      freeTimeHrs:
        typeof parsed.freeTimeHrs === 'number' && parsed.freeTimeHrs >= 0 && parsed.freeTimeHrs <= 72
          ? parsed.freeTimeHrs
          : 4,
      rigOverrides: parsed.rigOverrides && typeof parsed.rigOverrides === 'object'
        ? parsed.rigOverrides
        : {},
    };
  } catch {
    return {
      currency: 'ZAR',
      dailyRate: CURRENCY_META.ZAR.defaultDailyRate,
      freeTimeHrs: 4,
      rigOverrides: {},
    };
  }
}

function formatMoney(amount: number, currency: CurrencyCode): string {
  const { symbol } = CURRENCY_META[currency];
  return `${symbol} ${Math.round(amount).toLocaleString('en-ZA')}`;
}

export function StandingTimeCalculatorCard({
  trips,
  actionLogs,
  trafficSnapshots: trafficProp,
}: StandingTimeCalculatorCardProps) {
  const [prefs, setPrefs] = useState<StandingTimePrefs>(() => loadPrefs());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Storage unavailable
    }
  }, [prefs]);

  const hourlyRate = prefs.dailyRate / 24;
  const cachedTraffic = useMemo(() => readTrafficCache(), []);
  const trafficSnapshots = trafficProp ?? cachedTraffic;
  const dwellByCorridor = useMemo(
    () => computeBorderDwellByCorridor(actionLogs, 7 * 24 * 60 * 60 * 1000),
    [actionLogs]
  );

  const rows = useMemo(() => {
    return CORRIDOR_APPROACH_SEGMENTS.map((seg) => {
      const matched = trips.filter(seg.matchTrip);
      const heldCount = matched.filter((t) => t.bursStatus !== 'PROCEED_TO_BORDER').length;
      const base = BASELINE_BY_RANGE[seg.id]['7d'];
      const dwell = dwellByCorridor[seg.id];
      const traffic = trafficSnapshots[seg.id];

      let delayHrs: number;
      let sourceLabel: 'Driver Dwell' | 'Maps Traffic' | 'Baseline';

      if (dwell.avgDwellHrs !== null) {
        delayHrs = dwell.avgDwellHrs;
        sourceLabel = 'Driver Dwell';
      } else if (traffic) {
        delayHrs = Number(
          (base.borderDelayHrs + traffic.approachDelayMins / 60 + (heldCount > 0 ? 1.4 : 0)).toFixed(1)
        );
        sourceLabel = 'Maps Traffic';
      } else {
        delayHrs = Number((base.borderDelayHrs + (heldCount > 0 ? 1.4 : 0)).toFixed(1));
        sourceLabel = 'Baseline';
      }

      const defaultRigs = matched.length > 0 ? matched.length : 1;
      const rigs =
        typeof prefs.rigOverrides[seg.id] === 'number'
          ? Math.max(0, prefs.rigOverrides[seg.id]!)
          : defaultRigs;
      const isLiveRigs = prefs.rigOverrides[seg.id] === undefined && matched.length > 0;

      const billableHrsPerRig = Math.max(0, Number((delayHrs - prefs.freeTimeHrs).toFixed(1)));
      const costPerRig = billableHrsPerRig * hourlyRate;
      const totalBillableHrs = Number((billableHrsPerRig * rigs).toFixed(1));
      const totalCost = costPerRig * rigs;

      return {
        id: seg.id,
        name: seg.name,
        route: seg.route,
        sourceLabel,
        rigs,
        isLiveRigs,
        delayHrs,
        billableHrsPerRig,
        totalBillableHrs,
        costPerRig,
        totalCost,
      };
    });
  }, [trips, dwellByCorridor, trafficSnapshots, prefs, hourlyRate]);

  const totals = useMemo(() => {
    const totalRigs = rows.reduce((sum, r) => sum + r.rigs, 0);
    const totalBillableHrs = Number(
      rows.reduce((sum, r) => sum + r.totalBillableHrs, 0).toFixed(1)
    );
    const totalCost = rows.reduce((sum, r) => sum + r.totalCost, 0);
    const worst = [...rows].sort((a, b) => b.totalCost - a.totalCost)[0] ?? null;
    return { totalRigs, totalBillableHrs, totalCost, worst };
  }, [rows]);

  const handleCurrencyChange = (next: CurrencyCode) => {
    setPrefs((prev) => ({
      ...prev,
      currency: next,
      dailyRate: CURRENCY_META[next].defaultDailyRate,
    }));
  };

  const handleRigChange = (corridorId: CorridorId, val: number) => {
    const clamped = Math.max(0, Math.min(999, Number.isFinite(val) ? Math.floor(val) : 0));
    setPrefs((prev) => ({
      ...prev,
      rigOverrides: { ...prev.rigOverrides, [corridorId]: clamped },
    }));
  };

  const handleReset = () => {
    setPrefs({
      currency: 'ZAR',
      dailyRate: CURRENCY_META.ZAR.defaultDailyRate,
      freeTimeHrs: 4,
      rigOverrides: {},
    });
  };

  const handleCopyClaimSummary = async () => {
    const lines = [
      'FR8CONNECTIONCHAT — STANDING-TIME / DEMURRAGE ESTIMATE',
      `Rate: ${formatMoney(prefs.dailyRate, prefs.currency)}/day (${formatMoney(hourlyRate, prefs.currency)}/hr) | Free-time SLA: ${prefs.freeTimeHrs}h`,
      '',
      ...rows.map(
        (r) =>
          `${r.name} (${r.route}): ${r.rigs} rig(s) · ${r.delayHrs.toFixed(1)}h wait · ${r.billableHrsPerRig.toFixed(1)}h billable/rig · ${formatMoney(r.totalCost, prefs.currency)} [${r.sourceLabel}]`
      ),
      '',
      `TOTAL: ${totals.totalBillableHrs.toFixed(1)} billable hrs · ${formatMoney(totals.totalCost, prefs.currency)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
      {/* Header + Controls */}
      <div className="px-5 py-4 border-b border-border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Standing-Time / Demurrage Cost Calculator
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Converts over-SLA border delays into estimated demurrage exposure using live check-in dwell times and corridor baselines
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleCopyClaimSummary}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Claim Copied' : 'Copy Claim Summary'}</span>
          </button>
        </div>
      </div>

      {/* Parameter Bar */}
      <div className="px-5 py-3.5 border-b border-border-hairline bg-canvas grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
        <label className="block">
          <span className="block text-[11px] font-medium text-ink-muted mb-1">Currency</span>
          <select
            value={prefs.currency}
            onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
            className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink"
          >
            {(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => (
              <option key={code} value={code}>
                {CURRENCY_META[code].label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-medium text-ink-muted">Standing Rate / Day</span>
            <span className="text-[10px] font-mono tabular-nums text-ink-subtle">
              {formatMoney(hourlyRate, prefs.currency)}/h
            </span>
          </div>
          <input
            type="number"
            min={0}
            step={100}
            value={prefs.dailyRate}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                dailyRate: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
          />
        </label>

        <label className="block">
          <span className="block text-[11px] font-medium text-ink-muted mb-1">
            Free-Time SLA (hrs)
          </span>
          <input
            type="number"
            min={0}
            max={72}
            step={0.5}
            value={prefs.freeTimeHrs}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                freeTimeHrs: Math.max(0, Math.min(72, Number(e.target.value) || 0)),
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
          />
        </label>

        <div className="sm:col-span-3 lg:col-span-1 flex lg:flex-col items-baseline lg:items-end justify-between lg:justify-center gap-1 pt-1 lg:pt-0">
          <span className="text-[11px] text-ink-muted">Total Estimated Exposure</span>
          <span
            className={`text-xl font-semibold font-mono tabular-nums ${
              totals.totalCost > 0 ? 'text-critical' : 'text-nominal'
            }`}
          >
            {formatMoney(totals.totalCost, prefs.currency)}
          </span>
        </div>
      </div>

      {/* Breakdown Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border-hairline bg-surface text-[11px] text-ink-muted font-medium">
              <th className="py-2.5 px-4">Corridor</th>
              <th className="py-2.5 px-4">Data Source</th>
              <th className="py-2.5 px-4 text-right">Rigs</th>
              <th className="py-2.5 px-4 text-right">Avg Wait</th>
              <th className="py-2.5 px-4 text-right">Billable / Rig</th>
              <th className="py-2.5 px-4 text-right">Cost / Rig</th>
              <th className="py-2.5 px-4 text-right">Total Exposure</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-hairline text-[13px]">
            {rows.map((r) => {
              const sharePct =
                totals.totalCost > 0 ? Math.round((r.totalCost / totals.totalCost) * 100) : 0;

              return (
                <tr key={r.id} className="hover:bg-canvas/60 transition-colors">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-medium text-ink">{r.name}</div>
                    <div className="text-[11px] font-mono text-ink-subtle">{r.route}</div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="text-xs font-mono text-ink-muted">{r.sourceLabel}</span>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={r.rigs}
                      onChange={(e) => handleRigChange(r.id, Number(e.target.value))}
                      aria-label={`${r.name} rig count`}
                      className="w-16 px-2 py-1 text-right text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
                    />
                    <div className="text-[10px] text-ink-subtle mt-0.5">
                      {r.isLiveRigs ? 'live trips' : 'modeled'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                    {r.delayHrs.toFixed(1)}h
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                      r.billableHrsPerRig > 0 ? 'text-warning font-medium' : 'text-nominal'
                    }`}
                  >
                    {r.billableHrsPerRig > 0 ? `+${r.billableHrsPerRig.toFixed(1)}h` : '0.0h'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                    {formatMoney(r.costPerRig, prefs.currency)}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap min-w-[140px]">
                    <div
                      className={`font-mono tabular-nums font-semibold ${
                        r.totalCost > 0 ? 'text-ink' : 'text-nominal'
                      }`}
                    >
                      {formatMoney(r.totalCost, prefs.currency)}
                    </div>
                    <div className="mt-1 flex items-center justify-end gap-2">
                      <div className="w-16 h-1.5 bg-surface-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            sharePct >= 50 ? 'bg-critical' : 'bg-warning'
                          }`}
                          style={{ width: `${sharePct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-ink-subtle w-7 text-right">
                        {sharePct}%
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer summary strip */}
      <div className="px-5 py-3 border-t border-border-hairline bg-canvas/50 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="font-mono tabular-nums">
          {totals.totalRigs} rig(s) · {totals.totalBillableHrs.toFixed(1)} total billable hrs over{' '}
          {prefs.freeTimeHrs}h SLA
        </span>
        {totals.worst && totals.worst.totalCost > 0 ? (
          <span>
            Highest exposure:{' '}
            <strong className="font-medium text-ink">{totals.worst.name}</strong> (
            <span className="font-mono tabular-nums">
              {formatMoney(totals.worst.totalCost, prefs.currency)}
            </span>
            )
          </span>
        ) : (
          <span className="text-nominal font-medium">All corridors within free-time SLA</span>
        )}
      </div>
    </section>
  );
}
