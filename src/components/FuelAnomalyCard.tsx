import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Calculator,
  Check,
  Copy,
  Flag,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type {
  ActionLogRecord,
  ExtractedDocumentRecord,
  TripRecord,
} from '../../shared/types.ts';
import { appendActionLog } from '../lib/fleetStore.ts';
import {
  DEFAULT_FUEL_PREFS,
  analyzeFuelDockets,
  evaluateSpotFuelCheck,
  loadFuelPrefs,
  saveFuelPrefs,
  type FuelCheckPrefs,
  type FuelDocketAnalysis,
} from '../lib/fuelAnomalies.ts';

interface FuelAnomalyCardProps {
  ownerId: string;
  documents: ExtractedDocumentRecord[];
  trips: TripRecord[];
  onNavigate: (tab: 'intake' | 'compliance' | 'map' | 'logs', entityId?: string) => void;
  onLogAppended: (log: ActionLogRecord) => void;
  canFlag?: boolean;
}

function formatZar(amount: number): string {
  return `R ${Math.round(amount).toLocaleString('en-ZA')}`;
}

export function FuelAnomalyCard({
  ownerId,
  documents,
  trips,
  onNavigate,
  onLogAppended,
  canFlag = true,
}: FuelAnomalyCardProps) {
  const [prefs, setPrefs] = useState<FuelCheckPrefs>(() => loadFuelPrefs());
  const [copied, setCopied] = useState(false);
  const [flagBusyId, setFlagBusyId] = useState<string | null>(null);
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  // Spot check calculator
  const [showSpotCheck, setShowSpotCheck] = useState(false);
  const [spotLitres, setSpotLitres] = useState('460');
  const [spotDistKm, setSpotDistKm] = useState('560');
  const [spotPrice, setSpotPrice] = useState('22.10');
  const [spotTotal, setSpotTotal] = useState('10166');

  useEffect(() => {
    saveFuelPrefs(prefs);
  }, [prefs]);

  const { rows, summary } = useMemo(
    () => analyzeFuelDockets(documents, trips, prefs),
    [documents, trips, prefs]
  );

  const chartData = useMemo(
    () =>
      rows
        .filter((r) => r.litres !== null && r.expectedLitres !== null)
        .map((r) => ({
          name: `${r.tripRef} (${r.vehicleReg})`,
          actual: Math.round(r.litres!),
          expected: Math.round(r.expectedLitres!),
        })),
    [rows]
  );

  const spotResult = useMemo(
    () =>
      evaluateSpotFuelCheck(
        {
          litres: Math.max(0, Number(spotLitres) || 0),
          distanceKm: Math.max(0, Number(spotDistKm) || 0),
          unitPrice: Math.max(0, Number(spotPrice) || 0),
          slipTotal: Math.max(0, Number(spotTotal) || 0),
        },
        prefs
      ),
    [spotLitres, spotDistKm, spotPrice, spotTotal, prefs]
  );

  const kmPerLitre = (100 / Math.max(1, prefs.benchmarkLPer100Km)).toFixed(2);

  const handleReset = () => {
    setPrefs(DEFAULT_FUEL_PREFS);
  };

  const handleCopyReport = async () => {
    const lines = [
      'KALAHARI DISPATCH — FUEL BURN & DIESEL ANOMALY AUDIT',
      `Benchmark: ${prefs.benchmarkLPer100Km} L/100km (${kmPerLitre} km/L) | Variance Alert: +${prefs.varianceAlertPct}% | Tank Cap: ${prefs.maxTankCapacityL} L | Ref Price: R${prefs.referencePricePerL.toFixed(2)}/L`,
      '',
      ...rows.map((r) => {
        const burn = r.burnRateLPer100Km !== null ? `${r.burnRateLPer100Km.toFixed(1)} L/100km` : 'n/a';
        const varTxt = r.variancePct !== null ? `${r.variancePct >= 0 ? '+' : ''}${r.variancePct}%` : 'n/a';
        return `[${r.riskLevel}] ${r.tripRef} · ${r.vehicleReg} · ${r.receiptNo} (${r.stationName}) · ${r.litres ?? 0} L · ${burn} (${varTxt}) · Excess ${formatZar(r.estimatedExcessZar)}`;
      }),
      '',
      `TOTAL: ${summary.docketCount} docket(s) · ${summary.totalLitres.toFixed(1)} L · ${formatZar(summary.totalSpendZar)} · ${summary.flaggedCount} flagged (${summary.criticalCount} critical) · Est. Excess ${formatZar(summary.estimatedExcessZar)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleFlagToAuditLog = async (row: FuelDocketAnalysis) => {
    setFlagBusyId(row.docId);
    try {
      const logEntry: ActionLogRecord = {
        id: `log-fuel-${Date.now()}`,
        ownerId,
        actionType: 'FUEL_ANOMALY_FLAGGED',
        sourceEntityId: row.docId,
        summary: `Diesel anomaly flagged on ${row.tripRef} (${row.vehicleReg}): ${row.flags.map((f) => f.code).join(', ')} · Est. excess ${formatZar(row.estimatedExcessZar)}`,
        payload: {
          docId: row.docId,
          tripRef: row.tripRef,
          vehicleReg: row.vehicleReg,
          receiptNo: row.receiptNo,
          stationName: row.stationName,
          litres: row.litres,
          expectedLitres: row.expectedLitres,
          burnRateLPer100Km: row.burnRateLPer100Km,
          variancePct: row.variancePct,
          estimatedExcessZar: row.estimatedExcessZar,
          riskLevel: row.riskLevel,
          flags: row.flags,
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setFlaggedIds((prev) => ({ ...prev, [row.docId]: true }));
    } finally {
      setFlagBusyId(null);
    }
  };

  return (
    <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Fuel Burn &amp; Diesel Theft Anomaly Check
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Audits extracted diesel dockets against rig burn-rate benchmarks, tank capacity, corridor pump pricing, odometer deltas, and duplicate receipts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSpotCheck((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap ${
              showSpotCheck
                ? 'bg-brand-soft border-brand/30 text-brand'
                : 'border-border-hairline text-ink-muted hover:text-ink'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Spot Check</span>
          </button>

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
            disabled={rows.length === 0}
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Audit Copied' : 'Copy Audit Report'}</span>
          </button>
        </div>
      </div>

      {/* Benchmark Thresholds Bar */}
      <div className="px-5 py-3.5 border-b border-border-hairline bg-canvas grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <label className="block">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-medium text-ink-muted">Benchmark (L/100km)</span>
            <span className="text-[10px] font-mono tabular-nums text-ink-subtle">
              {kmPerLitre} km/L
            </span>
          </div>
          <input
            type="number"
            min={15}
            max={150}
            step={1}
            value={prefs.benchmarkLPer100Km}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                benchmarkLPer100Km: Math.max(15, Math.min(150, Number(e.target.value) || 50)),
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
          />
        </label>

        <label className="block">
          <span className="block text-[11px] font-medium text-ink-muted mb-1">
            Variance Alert (+%)
          </span>
          <input
            type="number"
            min={5}
            max={100}
            step={5}
            value={prefs.varianceAlertPct}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                varianceAlertPct: Math.max(5, Math.min(100, Number(e.target.value) || 20)),
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
          />
        </label>

        <label className="block">
          <span className="block text-[11px] font-medium text-ink-muted mb-1">
            Max Tank Cap (L)
          </span>
          <input
            type="number"
            min={100}
            max={3000}
            step={50}
            value={prefs.maxTankCapacityL}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                maxTankCapacityL: Math.max(100, Math.min(3000, Number(e.target.value) || 1200)),
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
          />
        </label>

        <label className="block">
          <span className="block text-[11px] font-medium text-ink-muted mb-1">
            Ref Price (ZAR/L)
          </span>
          <input
            type="number"
            min={5}
            max={100}
            step={0.25}
            value={prefs.referencePricePerL}
            onChange={(e) =>
              setPrefs((prev) => ({
                ...prev,
                referencePricePerL: Math.max(5, Math.min(100, Number(e.target.value) || 21.5)),
              }))
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
          />
        </label>

        <div className="col-span-2 lg:col-span-1 flex lg:flex-col items-baseline lg:items-end justify-between lg:justify-center gap-1 pt-1 lg:pt-0">
          <span className="text-[11px] text-ink-muted">Est. Excess / At-Risk</span>
          <span
            className={`text-xl font-semibold font-mono tabular-nums ${
              summary.estimatedExcessZar > 0 ? 'text-critical' : 'text-nominal'
            }`}
          >
            {formatZar(summary.estimatedExcessZar)}
          </span>
        </div>
      </div>

      {/* Optional Quick Spot Check */}
      {showSpotCheck && (
        <div className="px-5 py-4 border-b border-border-hairline bg-surface-muted/40 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              Quick Slip Spot Check
            </span>
            <span
              className={`text-xs font-mono font-semibold ${
                spotResult.riskLevel === 'CRITICAL'
                  ? 'text-critical'
                  : spotResult.riskLevel === 'WARNING'
                    ? 'text-warning'
                    : 'text-nominal'
              }`}
            >
              {spotResult.riskLevel} · {spotResult.burnRateLPer100Km.toFixed(1)} L/100km (
              {spotResult.variancePct >= 0 ? '+' : ''}
              {spotResult.variancePct}%)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="block text-[11px] text-ink-muted mb-1">Fill Litres</span>
              <input
                type="number"
                min={0}
                step="any"
                value={spotLitres}
                onChange={(e) => setSpotLitres(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-surface border border-border-hairline rounded text-ink"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-ink-muted mb-1">Distance (km)</span>
              <input
                type="number"
                min={0}
                step="any"
                value={spotDistKm}
                onChange={(e) => setSpotDistKm(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-surface border border-border-hairline rounded text-ink"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-ink-muted mb-1">Unit Price (R/L)</span>
              <input
                type="number"
                min={0}
                step="any"
                value={spotPrice}
                onChange={(e) => setSpotPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-surface border border-border-hairline rounded text-ink"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-ink-muted mb-1">Slip Total (ZAR)</span>
              <input
                type="number"
                min={0}
                step="any"
                value={spotTotal}
                onChange={(e) => setSpotTotal(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-surface border border-border-hairline rounded text-ink"
              />
            </label>
          </div>

          <div className="text-xs text-ink-muted flex flex-wrap items-center justify-between gap-2">
            <span>
              Expected: <strong className="font-mono text-ink">{spotResult.expectedLitres.toFixed(1)} L</strong>
              {spotResult.estimatedExcessZar > 0 && (
                <>
                  {' · '}Potential excess:{' '}
                  <strong className="font-mono text-critical">
                    {formatZar(spotResult.estimatedExcessZar)}
                  </strong>
                </>
              )}
            </span>
            {spotResult.findings.length === 0 ? (
              <span className="text-nominal font-medium">Within expected burn and pricing</span>
            ) : (
              <span className="text-ink">{spotResult.findings.join(' · ')}</span>
            )}
          </div>
        </div>
      )}

      {/* Body: Empty vs Chart + Table */}
      {rows.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="text-sm font-medium text-ink">No diesel dockets uploaded yet</p>
          <p className="mt-1 text-xs text-ink-muted max-w-md mx-auto">
            Upload a diesel slip in WhatsApp Intake to run automatic burn-rate, receipt math, tank-capacity, and duplicate checks.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('intake')}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Diesel Docket</span>
          </button>
        </div>
      ) : (
        <>
          {chartData.length > 0 && (
            <div className="px-5 pt-4 pb-2 border-b border-border-hairline">
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      unit=" L"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown, name: unknown) => [
                        `${Number(val).toLocaleString('en-ZA')} L`,
                        name === 'actual' ? 'Actual Fill' : 'Expected Burn',
                      ]}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }}
                      formatter={(value: string) =>
                        value === 'actual' ? 'Actual Fill (L)' : 'Expected Burn (L)'
                      }
                    />
                    <Bar dataKey="expected" fill="#94a3b8" radius={[3, 3, 0, 0]} maxBarSize={44} />
                    <Bar dataKey="actual" fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-hairline bg-surface text-[11px] text-ink-muted font-medium">
                  <th className="py-2.5 px-4">Trip / Rig</th>
                  <th className="py-2.5 px-4">Station &amp; Receipt</th>
                  <th className="py-2.5 px-4 text-right">Fill / Price</th>
                  <th className="py-2.5 px-4 text-right">Burn Rate</th>
                  <th className="py-2.5 px-4 text-right">Variance</th>
                  <th className="py-2.5 px-4">Risk &amp; Findings</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline text-[13px]">
                {rows.map((r) => {
                  const isExpanded = expandedDocId === r.docId;
                  const alreadyFlagged = flaggedIds[r.docId];
                  return (
                    <tr
                      key={r.docId}
                      className="hover:bg-canvas/60 transition-colors align-top"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-medium text-ink">{r.tripRef}</div>
                        <div className="text-xs text-ink-muted">
                          {r.vehicleReg} · {r.driverName}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-ink font-medium">{r.stationName}</div>
                        <div className="text-[11px] font-mono text-ink-subtle">
                          {r.receiptNo} · {r.receiptDate}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-ink font-medium">
                          {r.litres !== null ? `${r.litres.toFixed(1)} L` : '—'}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {r.unitPrice !== null ? `R${r.unitPrice.toFixed(2)}/L` : '—'}
                          {r.totalAmount !== null ? ` · ${formatZar(r.totalAmount)}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-ink">
                          {r.burnRateLPer100Km !== null
                            ? `${r.burnRateLPer100Km.toFixed(1)} L/100km`
                            : '—'}
                        </div>
                        <div className="text-[10px] text-ink-subtle">
                          {r.distanceKm !== null
                            ? `${r.distanceKm} km (${r.distanceSource === 'ODOMETER_DELTA' ? 'odo' : 'leg'})`
                            : 'no distance'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {r.varianceLitres !== null && r.variancePct !== null ? (
                          <>
                            <div
                              className={
                                r.variancePct > prefs.varianceAlertPct
                                  ? 'text-critical font-semibold'
                                  : r.variancePct > 0
                                    ? 'text-warning'
                                    : 'text-nominal'
                              }
                            >
                              {r.varianceLitres >= 0 ? '+' : ''}
                              {r.varianceLitres.toFixed(0)} L ({r.variancePct >= 0 ? '+' : ''}
                              {r.variancePct}%)
                            </div>
                            <div className="text-[10px] text-ink-subtle">
                              exp {r.expectedLitres?.toFixed(0)} L
                            </div>
                          </>
                        ) : (
                          <span className="text-ink-subtle">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-[300px]">
                        <button
                          type="button"
                          onClick={() => setExpandedDocId(isExpanded ? null : r.docId)}
                          className="text-left w-full"
                        >
                          <div
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${
                              r.riskLevel === 'CRITICAL'
                                ? 'text-critical'
                                : r.riskLevel === 'WARNING'
                                  ? 'text-warning'
                                  : 'text-nominal'
                            }`}
                          >
                            {r.riskLevel !== 'NOMINAL' && (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {r.riskLevel}
                              {r.flags.length > 0 ? ` · ${r.flags.length} flag(s)` : ''}
                            </span>
                          </div>
                        </button>
                        {r.flags.length > 0 && (
                          <ul className="mt-1 space-y-1 text-[11px] text-ink-muted leading-snug">
                            {(isExpanded ? r.flags : r.flags.slice(0, 1)).map((f, idx) => (
                              <li key={`${f.code}-${idx}`}>
                                <span className="font-mono text-ink-subtle mr-1">
                                  [{f.code}]
                                </span>
                                {f.message}
                              </li>
                            ))}
                            {!isExpanded && r.flags.length > 1 && (
                              <li>
                                <button
                                  type="button"
                                  onClick={() => setExpandedDocId(r.docId)}
                                  className="text-brand hover:underline font-medium"
                                >
                                  Show +{r.flags.length - 1} more
                                </button>
                              </li>
                            )}
                          </ul>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1.5 text-xs font-medium">
                          <button
                            type="button"
                            onClick={() => onNavigate('intake', r.docId)}
                            className="text-brand hover:underline"
                          >
                            Review Slip
                          </button>
                          {canFlag && r.flags.length > 0 && (
                            <button
                              type="button"
                              disabled={flagBusyId === r.docId || alreadyFlagged}
                              onClick={() => handleFlagToAuditLog(r)}
                              className="inline-flex items-center gap-1 text-ink-muted hover:text-critical disabled:text-nominal disabled:cursor-default"
                            >
                              <Flag className="w-3 h-3" />
                              <span>
                                {alreadyFlagged
                                  ? 'Flagged'
                                  : flagBusyId === r.docId
                                    ? 'Logging…'
                                    : 'Flag to Log'}
                              </span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Footer summary strip */}
      <div className="px-5 py-3 border-t border-border-hairline bg-canvas/50 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="font-mono tabular-nums">
          {summary.docketCount} diesel docket(s) · {summary.totalLitres.toFixed(1)} L ·{' '}
          {formatZar(summary.totalSpendZar)} total spend
        </span>
        {summary.flaggedCount > 0 ? (
          <span>
            <strong className="font-medium text-critical">
              {summary.flaggedCount} flagged
            </strong>{' '}
            ({summary.criticalCount} critical) ·{' '}
            <span className="font-mono tabular-nums">
              {summary.estimatedExcessLitres.toFixed(0)} L excess vs benchmark
            </span>
          </span>
        ) : summary.docketCount > 0 ? (
          <span className="text-nominal font-medium">All diesel dockets within benchmark</span>
        ) : (
          <span>Awaiting first diesel slip upload</span>
        )}
      </div>
    </section>
  );
}
