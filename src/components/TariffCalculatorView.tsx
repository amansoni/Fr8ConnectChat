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
import { BookmarkPlus, Check, Copy, RotateCcw } from 'lucide-react';
import type { ActionLogRecord, TripRecord } from '../../shared/types.ts';
import { appendActionLog } from '../lib/fleetStore.ts';
import {
  CARGO_CATEGORIES,
  DEFAULT_TARIFF_INPUTS,
  RIG_CLASS_META,
  compareJurisdictionTariffs,
  formatCurrency,
  fromZar,
  loadTariffInputs,
  saveTariffInputs,
  type MovementType,
  type RigClass,
  type TariffCalculatorInputs,
  type TariffCurrency,
} from '../lib/tariffCalculator.ts';

interface TariffCalculatorViewProps {
  ownerId: string;
  trips: TripRecord[];
  onLogAppended: (log: ActionLogRecord) => void;
  canLogActions?: boolean;
}

export function TariffCalculatorView({
  ownerId,
  trips,
  onLogAppended,
  canLogActions = true,
}: TariffCalculatorViewProps) {
  const [inputs, setInputs] = useState<TariffCalculatorInputs>(() => loadTariffInputs());
  const [selectedTripId, setSelectedTripId] = useState('');
  const [copied, setCopied] = useState(false);
  const [savingLog, setSavingLog] = useState(false);
  const [logSavedMsg, setLogSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    saveTariffInputs(inputs);
  }, [inputs]);

  const result = useMemo(() => compareJurisdictionTariffs(inputs), [inputs]);

  const chartData = useMemo(
    () =>
      result.jurisdictions.map((j) => ({
        name: `${j.name} (${j.country.split(' ')[0]})`,
        duty: Math.round(fromZar(j.dutyZar + j.surtaxZar, inputs.currency, inputs)),
        vat: Math.round(fromZar(j.vatZar, inputs.currency, inputs)),
        statutory: Math.round(
          fromZar(j.ediFilingZar + j.statutoryRoadZar, inputs.currency, inputs)
        ),
        agent: Math.round(fromZar(j.agentFeeZar, inputs.currency, inputs)),
      })),
    [result, inputs]
  );

  const sym = inputs.currency === 'ZAR' ? 'R' : inputs.currency === 'USD' ? '$' : 'P';

  const handlePrefillFromTrip = (tripId: string) => {
    setSelectedTripId(tripId);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) return;
    const summaryLower = trip.cargoSummary.toLowerCase();
    let matchedCargoId = inputs.cargoId;
    if (summaryLower.includes('steel') || summaryLower.includes('building')) matchedCargoId = 'steel';
    else if (summaryLower.includes('agri') || summaryLower.includes('fertilizer') || summaryLower.includes('food')) matchedCargoId = 'agri';
    else if (summaryLower.includes('fmcg') || summaryLower.includes('beverage')) matchedCargoId = 'fmcg';
    else if (summaryLower.includes('fuel') || summaryLower.includes('diesel')) matchedCargoId = 'fuel';
    else if (summaryLower.includes('machin')) matchedCargoId = 'machinery';

    setInputs((prev) => ({
      ...prev,
      cargoId: matchedCargoId,
      hasSadcOriginCert: Boolean(trip.sadcOriginCertRef.trim()),
    }));
  };

  const handleReset = () => {
    setInputs(DEFAULT_TARIFF_INPUTS);
    setSelectedTripId('');
    setLogSavedMsg(null);
  };

  const handleCopyQuote = async () => {
    const lines = [
      'FR8CONNECTIONCHAT — TARIFF & CLEARING FEE COMPARISON',
      `Cargo: ${result.cargo.label} (${result.cargo.hsHint})`,
      `Mode: ${inputs.movement === 'IMPORT' ? 'Commercial Import' : 'Bonded Transit / Export'} | SADC CoO: ${inputs.hasSadcOriginCert ? 'YES (0% pref. duty)' : 'NO (MFN)'} | VAT Reg: ${inputs.hasVatRegistration ? 'YES (deferred)' : 'NO (cash at border)'}`,
      `CIF Value: ${formatCurrency(inputs.invoiceValue, inputs.currency)} | Rig: ${RIG_CLASS_META[inputs.rigClass].label}`,
      `FX: 1 USD = R${inputs.zarPerUsd.toFixed(2)} | 1 BWP = R${inputs.zarPerBwp.toFixed(2)}`,
      '',
      ...result.jurisdictions.map(
        (j) =>
          `${j.name} (${j.country}): ${formatCurrency(j.totalDisplay, inputs.currency)} (${formatCurrency(j.totalLocal, j.localCurrency)} local) · Duty ${j.effectiveDutyPct}% · ${j.effectiveRatePctOfCif.toFixed(1)}% of CIF`
      ),
      '',
      `Lowest total: ${result.lowest.name} (${formatCurrency(result.lowest.totalDisplay, inputs.currency)})`,
      'Note: Indicative planning estimates only; verify live HS tariffs with your licensed clearing agent.',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSaveToLog = async () => {
    setSavingLog(true);
    setLogSavedMsg(null);
    try {
      const trip = trips.find((t) => t.id === selectedTripId);
      const entry: ActionLogRecord = {
        id: `log-trf-${Date.now()}`,
        ownerId,
        actionType: 'TARIFF_QUOTE_SAVED',
        sourceEntityId: trip?.id ?? `tariff-${result.cargo.id}`,
        summary: `Tariff quote saved (${result.cargo.label}, ${inputs.movement}, CoO=${inputs.hasSadcOriginCert ? 'Yes' : 'No'}): BURS ${formatCurrency(result.jurisdictions[0].totalDisplay, inputs.currency)} · SARS ${formatCurrency(result.jurisdictions[1].totalDisplay, inputs.currency)} · ZIMRA ${formatCurrency(result.jurisdictions[2].totalDisplay, inputs.currency)}`,
        payload: {
          cargoId: result.cargo.id,
          cargoLabel: result.cargo.label,
          movement: inputs.movement,
          hasSadcOriginCert: inputs.hasSadcOriginCert,
          currency: inputs.currency,
          invoiceValue: inputs.invoiceValue,
          rigClass: inputs.rigClass,
          zarPerUsd: inputs.zarPerUsd,
          zarPerBwp: inputs.zarPerBwp,
          totals: Object.fromEntries(
            result.jurisdictions.map((j) => [j.code, Math.round(j.totalDisplay)])
          ),
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(entry);
      onLogAppended(entry);
      setLogSavedMsg('Saved tariff comparison quote to JSON Action Log.');
    } finally {
      setSavingLog(false);
    }
  };

  const maxSadcSavings = Math.max(
    result.sadcSavingsByCode.BURS,
    result.sadcSavingsByCode.SARS,
    result.sadcSavingsByCode.ZIMRA
  );

  return (
    <div className="space-y-6">
      {/* Input Card */}
      <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-border-hairline flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Tariff &amp; Clearing Fee Calculator
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Side-by-side indicative customs duty, VAT, EDI filing, road/bridge levies, and brokerage comparison across BURS, SARS, and ZIMRA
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
              onClick={handleCopyQuote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink border border-border-hairline hover:bg-surface-muted rounded-md transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-nominal" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Quote Copied' : 'Copy Quote'}</span>
            </button>

            {canLogActions && (
              <button
                type="button"
                disabled={savingLog}
                onClick={handleSaveToLog}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>{savingLog ? 'Saving…' : 'Save Quote to Log'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {trips.length > 0 && (
            <label className="block sm:col-span-2 lg:col-span-1">
              <span className="block text-xs font-medium text-ink-muted mb-1">Prefill from Trip</span>
              <select
                value={selectedTripId}
                onChange={(e) => handlePrefillFromTrip(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-surface border border-border-hairline rounded-md text-ink"
              >
                <option value="">Custom shipment</option>
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.tripRef} · {t.cargoSummary}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className={`block ${trips.length > 0 ? 'sm:col-span-2 lg:col-span-2' : 'sm:col-span-2 lg:col-span-2'}`}>
            <span className="block text-xs font-medium text-ink-muted mb-1">Cargo Category (HS Tariff Group)</span>
            <select
              value={inputs.cargoId}
              onChange={(e) => setInputs((p) => ({ ...p, cargoId: e.target.value }))}
              className="w-full px-3 py-2 text-xs bg-surface border border-border-hairline rounded-md text-ink"
            >
              {CARGO_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.hsHint})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-ink-muted mb-1">Movement Type</span>
            <select
              value={inputs.movement}
              onChange={(e) => setInputs((p) => ({ ...p, movement: e.target.value as MovementType }))}
              className="w-full px-3 py-2 text-xs bg-surface border border-border-hairline rounded-md text-ink"
            >
              <option value="IMPORT">Commercial Import (Duty + VAT)</option>
              <option value="TRANSIT">Bonded Transit / Export (Fees Only)</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-ink-muted mb-1">Display Currency</span>
            <select
              value={inputs.currency}
              onChange={(e) => setInputs((p) => ({ ...p, currency: e.target.value as TariffCurrency }))}
              className="w-full px-3 py-2 text-xs bg-surface border border-border-hairline rounded-md text-ink"
            >
              <option value="ZAR">ZAR (South African Rand)</option>
              <option value="USD">USD (US Dollar)</option>
              <option value="BWP">BWP (Botswana Pula)</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-ink-muted mb-1">
              Commercial Invoice Value (CIF, {inputs.currency})
            </span>
            <input
              type="number"
              min={0}
              step={1000}
              value={inputs.invoiceValue}
              onChange={(e) =>
                setInputs((p) => ({ ...p, invoiceValue: Math.max(0, Number(e.target.value) || 0) }))
              }
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded-md text-ink"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-ink-muted mb-1">Rig / Axle Class</span>
            <select
              value={inputs.rigClass}
              onChange={(e) => setInputs((p) => ({ ...p, rigClass: e.target.value as RigClass }))}
              className="w-full px-3 py-2 text-xs bg-surface border border-border-hairline rounded-md text-ink"
            >
              {(Object.keys(RIG_CLASS_META) as RigClass[]).map((k) => (
                <option key={k} value={k}>
                  {RIG_CLASS_META[k].label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-ink-muted mb-1">
              Clearing Agent Fee (ZAR / crossing)
            </span>
            <input
              type="number"
              min={0}
              step={100}
              value={inputs.agentFeeZar}
              onChange={(e) =>
                setInputs((p) => ({ ...p, agentFeeZar: Math.max(0, Number(e.target.value) || 0) }))
              }
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface border border-border-hairline rounded-md text-ink"
            />
          </label>
        </div>

        {/* Toggles & FX Strip */}
        <div className="px-5 py-3.5 border-t border-border-hairline bg-canvas flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2 cursor-pointer text-ink font-medium">
              <input
                type="checkbox"
                checked={inputs.hasSadcOriginCert}
                onChange={(e) => setInputs((p) => ({ ...p, hasSadcOriginCert: e.target.checked }))}
                className="rounded border-border-hairline accent-brand"
              />
              <span>Valid SADC Certificate of Origin (0% preferential duty)</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer text-ink font-medium">
              <input
                type="checkbox"
                checked={inputs.hasVatRegistration}
                onChange={(e) => setInputs((p) => ({ ...p, hasVatRegistration: e.target.checked }))}
                className="rounded border-border-hairline accent-brand"
              />
              <span>VAT Deferred / Registered Importer (exclude border VAT cash)</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-ink-muted">
            <label className="inline-flex items-center gap-1.5">
              <span>1 USD =</span>
              <input
                type="number"
                min={1}
                step={0.1}
                value={inputs.zarPerUsd}
                onChange={(e) =>
                  setInputs((p) => ({ ...p, zarPerUsd: Math.max(1, Number(e.target.value) || 18.2) }))
                }
                className="w-16 px-1.5 py-0.5 bg-surface border border-border-hairline rounded text-right text-ink"
              />
              <span>ZAR</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span>1 BWP =</span>
              <input
                type="number"
                min={0.1}
                step={0.05}
                value={inputs.zarPerBwp}
                onChange={(e) =>
                  setInputs((p) => ({ ...p, zarPerBwp: Math.max(0.1, Number(e.target.value) || 1.35) }))
                }
                className="w-16 px-1.5 py-0.5 bg-surface border border-border-hairline rounded text-right text-ink"
              />
              <span>ZAR</span>
            </label>
          </div>
        </div>

        {logSavedMsg && (
          <div className="px-5 py-2.5 border-t border-border-hairline bg-green-50 text-xs text-nominal font-medium">
            {logSavedMsg}
          </div>
        )}
      </section>

      {/* Side-by-Side KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 bg-surface border border-border-hairline rounded-lg divide-y md:divide-y-0 md:divide-x divide-border-hairline">
        {result.jurisdictions.map((j) => {
          const isLowest = j.code === result.lowest.code;
          const isHighest = j.code === result.highest.code && result.lowest.code !== result.highest.code;
          return (
            <div key={j.code} className="p-5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-semibold text-ink">{j.name}</span>
                  <span className="ml-2 text-xs text-ink-muted">{j.country}</span>
                </div>
                {isLowest ? (
                  <span className="text-[11px] font-mono font-semibold text-nominal">
                    Lowest
                  </span>
                ) : isHighest ? (
                  <span className="text-[11px] font-mono font-semibold text-critical">
                    Highest
                  </span>
                ) : null}
              </div>

              <div className="text-2xl font-semibold font-mono tabular-nums text-ink">
                {formatCurrency(j.totalDisplay, inputs.currency)}
              </div>

              <div className="flex items-center justify-between text-xs text-ink-muted font-mono tabular-nums">
                <span>Local: {formatCurrency(j.totalLocal, j.localCurrency)}</span>
                <span>{j.effectiveRatePctOfCif.toFixed(1)}% of CIF</span>
              </div>

              <p className="mt-1 text-[11px] text-ink-subtle leading-snug">{j.notes}</p>
            </div>
          );
        })}
      </div>

      {/* SADC Certificate of Origin Savings Callout */}
      {inputs.movement === 'IMPORT' && inputs.hasSadcOriginCert && maxSadcSavings > 0 && (
        <div className="px-5 py-3.5 bg-green-50 border border-green-200 rounded-lg text-xs text-nominal flex flex-wrap items-center justify-between gap-3">
          <span>
            <strong>SADC Certificate of Origin active:</strong> Saving up to{' '}
            <strong className="font-mono">{formatCurrency(maxSadcSavings, inputs.currency)}</strong>{' '}
            compared to MFN tariff rates (includes lower duty base for VAT &amp; ZIMRA surtax).
          </span>
          <span className="font-mono text-[11px]">
            BURS -{formatCurrency(result.sadcSavingsByCode.BURS, inputs.currency)} · SARS -
            {formatCurrency(result.sadcSavingsByCode.SARS, inputs.currency)} · ZIMRA -
            {formatCurrency(result.sadcSavingsByCode.ZIMRA, inputs.currency)}
          </span>
        </div>
      )}

      {/* Comparison Chart */}
      <section className="bg-surface border border-border-hairline rounded-lg p-5">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-ink">
            Cost Composition Comparison ({inputs.currency})
          </h3>
          <p className="text-xs text-ink-muted mt-0.5">
            Stacked breakdown of duty &amp; surtax, VAT, statutory/bridge/road levies, and clearing brokerage
          </p>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }} barCategoryGap="32%">
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: '#475569', fontSize: 12 }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(val: number) => `${sym}${val >= 1000 ? `${Math.round(val / 1000)}k` : val}`}
                width={64}
              />
              <Tooltip
                cursor={{ fill: '#F1F5F9' }}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                }}
                formatter={(val: unknown, name: unknown) => [
                  formatCurrency(Number(val), inputs.currency),
                  String(name),
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
              <Bar dataKey="duty" name="Duty & Surtax" stackId="cost" fill="#DC2626" maxBarSize={68} />
              <Bar dataKey="vat" name="Import VAT" stackId="cost" fill="#D97706" maxBarSize={68} />
              <Bar dataKey="statutory" name="EDI, Bridge & Road Levies" stackId="cost" fill="#1E3A5F" maxBarSize={68} />
              <Bar dataKey="agent" name="Clearing Agent Fee" stackId="cost" fill="#64748B" radius={[4, 4, 0, 0]} maxBarSize={68} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Detailed Line-Item Comparison Table */}
      <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border-hairline">
          <h3 className="text-sm font-semibold text-ink">Line-Item Fee Breakdown</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-hairline bg-canvas text-xs text-ink-muted font-medium">
                <th className="py-2.5 px-4">Fee Component</th>
                {result.jurisdictions.map((j) => (
                  <th key={j.code} className="py-2.5 px-4 text-right whitespace-nowrap">
                    {j.name} ({inputs.currency})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline text-[13px] font-mono tabular-nums">
              <tr>
                <td className="py-2.5 px-4 font-sans text-ink">
                  Customs Duty
                  <span className="ml-1.5 text-[11px] font-mono text-ink-subtle">
                    ({inputs.movement === 'TRANSIT' ? 'transit 0%' : inputs.hasSadcOriginCert ? 'SADC 0%' : 'MFN'})
                  </span>
                </td>
                {result.jurisdictions.map((j) => (
                  <td key={j.code} className="py-2.5 px-4 text-right text-ink">
                    {formatCurrency(fromZar(j.dutyZar, inputs.currency, inputs), inputs.currency)}
                    <div className="text-[10px] text-ink-subtle">{j.effectiveDutyPct}%</div>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-sans text-ink">Surtax (ZIMRA non-SADC)</td>
                {result.jurisdictions.map((j) => (
                  <td key={j.code} className="py-2.5 px-4 text-right text-ink-muted">
                    {formatCurrency(fromZar(j.surtaxZar, inputs.currency, inputs), inputs.currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-sans text-ink">
                  Import VAT
                  <span className="ml-1.5 text-[11px] font-mono text-ink-subtle">
                    ({inputs.movement === 'TRANSIT' ? '0% transit' : inputs.hasVatRegistration ? 'deferred' : 'border cash'})
                  </span>
                </td>
                {result.jurisdictions.map((j) => (
                  <td key={j.code} className="py-2.5 px-4 text-right text-ink">
                    {formatCurrency(fromZar(j.vatZar, inputs.currency, inputs), inputs.currency)}
                    <div className="text-[10px] text-ink-subtle">{j.vatRatePct}% std</div>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-sans text-ink">EDI / Declaration Filing (Form CE / SAD500 / Asycuda)</td>
                {result.jurisdictions.map((j) => (
                  <td key={j.code} className="py-2.5 px-4 text-right text-ink-muted">
                    {formatCurrency(fromZar(j.ediFilingZar, inputs.currency, inputs), inputs.currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-sans text-ink">Road User Permits, Bridge &amp; Corridor Tolls</td>
                {result.jurisdictions.map((j) => (
                  <td key={j.code} className="py-2.5 px-4 text-right text-ink-muted">
                    {formatCurrency(fromZar(j.statutoryRoadZar, inputs.currency, inputs), inputs.currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-sans text-ink">Clearing Agent / Brokerage Fee</td>
                {result.jurisdictions.map((j) => (
                  <td key={j.code} className="py-2.5 px-4 text-right text-ink-muted">
                    {formatCurrency(fromZar(j.agentFeeZar, inputs.currency, inputs), inputs.currency)}
                  </td>
                ))}
              </tr>
              <tr className="bg-canvas font-semibold">
                <td className="py-3 px-4 font-sans text-ink">Total Estimated Clearing Cost</td>
                {result.jurisdictions.map((j) => (
                  <td
                    key={j.code}
                    className={`py-3 px-4 text-right ${
                      j.code === result.lowest.code ? 'text-nominal' : 'text-ink'
                    }`}
                  >
                    {formatCurrency(j.totalDisplay, inputs.currency)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 border-t border-border-hairline bg-canvas/50 text-[11px] text-ink-subtle">
          Rates are indicative SADC planning benchmarks for heavy commercial freight (not binding customs assessments). Confirm final HS subheadings, rules of origin, and statutory levies with a licensed BURS, SARS, or ZIMRA clearing agent prior to border dispatch.
        </div>
      </section>
    </div>
  );
}
