import { useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { CheckCircle2, ChevronDown, ChevronUp, Clock, RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ActionLogRecord, TripRecord } from '../../shared/types.ts';
import { appendActionLog } from '../lib/fleetStore.ts';
import {
  BASELINE_BY_RANGE,
  CORRIDOR_APPROACH_SEGMENTS,
  computeBorderDwellByCorridor,
  readTrafficCache,
  writeTrafficCache,
  type CorridorId,
  type CorridorTimeRange,
  type CorridorTrafficSnapshot,
} from '../lib/borderCheckins.ts';
import {
  MONTH_LABELS,
  computeCorridorRisk,
} from '../lib/corridorRisk.ts';
import { CorridorRiskBadge } from './CorridorRiskBadge.tsx';

type ChartView = 'breakdown' | 'trend';

interface CorridorAnalyticsCardProps {
  ownerId: string;
  trips: TripRecord[];
  actionLogs: ActionLogRecord[];
  onLogAppended: (log: ActionLogRecord) => void;
  onTrafficUpdated?: (snapshots: Partial<Record<CorridorId, CorridorTrafficSnapshot>>) => void;
  externalRefreshNonce?: number;
  externalCheckInNonce?: number;
}

const CORRIDOR_COLORS: Record<CorridorId, string> = {
  beitbridge: '#DC2626',
  groblersbrug: '#1E3A5F',
  lebombo: '#D97706',
  chirundu: '#0D9488',
  trans_kalahari: '#2563EB',
  kasumbalesa: '#7C3AED',
  forbes: '#059669',
};

const SLA_DELAY_HRS = 4;

type TrendRow = { label: string } & Record<CorridorId, number>;

const DELAY_TREND_SERIES: Record<CorridorTimeRange, TrendRow[]> = {
  '24h': [
    { label: '00:00', beitbridge: 6.2, groblersbrug: 1.9, lebombo: 4.1, chirundu: 3.1, trans_kalahari: 1.8, kasumbalesa: 15.2, forbes: 4.2 },
    { label: '04:00', beitbridge: 7.4, groblersbrug: 2.4, lebombo: 5.2, chirundu: 3.8, trans_kalahari: 2.0, kasumbalesa: 17.6, forbes: 4.8 },
    { label: '08:00', beitbridge: 10.6, groblersbrug: 3.8, lebombo: 7.6, chirundu: 5.1, trans_kalahari: 2.8, kasumbalesa: 21.4, forbes: 6.6 },
    { label: '12:00', beitbridge: 11.8, groblersbrug: 4.1, lebombo: 8.0, chirundu: 5.4, trans_kalahari: 3.0, kasumbalesa: 22.8, forbes: 7.1 },
    { label: '16:00', beitbridge: 10.1, groblersbrug: 3.4, lebombo: 6.7, chirundu: 4.6, trans_kalahari: 2.5, kasumbalesa: 20.5, forbes: 5.9 },
    { label: '20:00', beitbridge: 8.9, groblersbrug: 2.8, lebombo: 5.8, chirundu: 3.9, trans_kalahari: 2.1, kasumbalesa: 18.4, forbes: 5.1 },
  ],
  '7d': [
    { label: 'Mon', beitbridge: 7.1, groblersbrug: 2.3, lebombo: 4.6, chirundu: 3.4, trans_kalahari: 1.9, kasumbalesa: 14.8, forbes: 4.5 },
    { label: 'Tue', beitbridge: 8.4, groblersbrug: 2.7, lebombo: 5.1, chirundu: 3.9, trans_kalahari: 2.1, kasumbalesa: 16.5, forbes: 4.9 },
    { label: 'Wed', beitbridge: 9.6, groblersbrug: 3.2, lebombo: 6.4, chirundu: 4.4, trans_kalahari: 2.4, kasumbalesa: 18.9, forbes: 5.7 },
    { label: 'Thu', beitbridge: 10.2, groblersbrug: 3.4, lebombo: 6.8, chirundu: 4.7, trans_kalahari: 2.6, kasumbalesa: 19.6, forbes: 6.1 },
    { label: 'Fri', beitbridge: 9.1, groblersbrug: 3.1, lebombo: 5.9, chirundu: 4.2, trans_kalahari: 2.3, kasumbalesa: 18.2, forbes: 5.6 },
    { label: 'Sat', beitbridge: 6.8, groblersbrug: 2.5, lebombo: 4.7, chirundu: 3.6, trans_kalahari: 1.9, kasumbalesa: 16.1, forbes: 4.7 },
    { label: 'Sun', beitbridge: 6.2, groblersbrug: 2.2, lebombo: 4.3, chirundu: 3.2, trans_kalahari: 1.7, kasumbalesa: 15.0, forbes: 4.2 },
  ],
  '30d': [
    { label: 'Wk 1', beitbridge: 7.9, groblersbrug: 3.2, lebombo: 4.8, chirundu: 4.0, trans_kalahari: 2.2, kasumbalesa: 15.6, forbes: 4.7 },
    { label: 'Wk 2', beitbridge: 8.6, groblersbrug: 3.1, lebombo: 5.3, chirundu: 4.3, trans_kalahari: 2.4, kasumbalesa: 17.8, forbes: 5.1 },
    { label: 'Wk 3', beitbridge: 7.1, groblersbrug: 2.9, lebombo: 4.9, chirundu: 3.8, trans_kalahari: 2.1, kasumbalesa: 16.2, forbes: 4.8 },
    { label: 'Wk 4', beitbridge: 6.8, groblersbrug: 2.7, lebombo: 5.4, chirundu: 4.1, trans_kalahari: 2.3, kasumbalesa: 16.9, forbes: 5.0 },
  ],
};

const RANGE_MS: Record<CorridorTimeRange, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

interface ComputedRouteLike {
  distanceMeters?: number;
  durationMillis?: number;
}

type ComputeRoutesFn = (req: Record<string, unknown>) => Promise<{ routes?: ComputedRouteLike[] }>;

function LiveTrafficProbe({
  nonce,
  onComplete,
  onError,
}: {
  nonce: number;
  onComplete: (snapshots: Partial<Record<CorridorId, CorridorTrafficSnapshot>>) => void;
  onError: (msg: string) => void;
}) {
  const routesLib = useMapsLibrary('routes') as unknown as {
    Route?: { computeRoutes?: ComputeRoutesFn };
  } | null;
  const completedNonceRef = useRef<number>(0);

  useEffect(() => {
    if (!routesLib?.Route?.computeRoutes || nonce === 0 || completedNonceRef.current === nonce) {
      return;
    }

    let cancelled = false;
    const computeRoutes = routesLib.Route.computeRoutes;

    (async () => {
      try {
        const next: Partial<Record<CorridorId, CorridorTrafficSnapshot>> = {};
        const fetchedAt = new Date().toISOString();

        for (const seg of CORRIDOR_APPROACH_SEGMENTS) {
          const [liveRes, staticRes] = await Promise.all([
            computeRoutes({
              origin: seg.originAddress,
              destination: seg.destinationAddress,
              travelMode: 'DRIVING',
              routingPreference: 'TRAFFIC_AWARE',
              fields: ['distanceMeters', 'durationMillis'],
            }),
            computeRoutes({
              origin: seg.originAddress,
              destination: seg.destinationAddress,
              travelMode: 'DRIVING',
              routingPreference: 'TRAFFIC_UNAWARE',
              fields: ['distanceMeters', 'durationMillis'],
            }),
          ]);

          if (cancelled) return;
          const liveRoute = liveRes.routes?.[0];
          const staticRoute = staticRes.routes?.[0];
          if (liveRoute && staticRoute) {
            const liveMs = liveRoute.durationMillis ?? 0;
            const staticMs = staticRoute.durationMillis ?? liveMs;
            const approachDelayMins = Math.max(0, Math.round((liveMs - staticMs) / 60000));
            next[seg.id] = {
              corridorId: seg.id,
              distanceMeters: liveRoute.distanceMeters ?? 0,
              staticDurationMillis: staticMs,
              liveDurationMillis: liveMs,
              approachDelayMins,
              fetchedAt,
            };
          }
        }

        if (cancelled) return;
        completedNonceRef.current = nonce;
        if (Object.keys(next).length === 0) {
          onError('No approach-segment traffic data returned by Google Maps.');
          return;
        }
        onComplete(next);
      } catch (err) {
        if (cancelled) return;
        completedNonceRef.current = nonce;
        const message =
          err instanceof Error ? err.message : 'Unable to fetch live border traffic.';
        if (
          message.includes('429') ||
          message.includes('RESOURCE_EXHAUSTED') ||
          message.includes('OVER_QUERY_LIMIT')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onError(message);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [routesLib, nonce, onComplete, onError]);

  return null;
}

interface TooltipEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  mode,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  mode: ChartView;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const total =
    mode === 'breakdown'
      ? payload.reduce((sum, item) => sum + (Number(item.value) || 0), 0)
      : null;

  return (
    <div className="bg-surface border border-border-hairline rounded-md px-3 py-2 shadow-sm text-xs">
      <div className="font-semibold text-ink mb-1.5">{label}</div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={String(entry.dataKey ?? entry.name)}
            className="flex items-center justify-between gap-5"
          >
            <span className="inline-flex items-center gap-1.5 text-ink-muted">
              <span
                className="w-2 h-2 rounded-sm shrink-0"
                style={{ backgroundColor: entry.color || '#1E3A5F' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono tabular-nums font-medium text-ink">
              {Number(entry.value ?? 0).toFixed(1)}h
            </span>
          </div>
        ))}
      </div>
      {total !== null && (
        <div className="mt-1.5 pt-1.5 border-t border-border-hairline flex items-center justify-between gap-5">
          <span className="text-ink-muted font-medium">Total door-to-door</span>
          <span className="font-mono tabular-nums font-semibold text-ink">
            {total.toFixed(1)}h
          </span>
        </div>
      )}
    </div>
  );
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function CorridorAnalyticsCard({
  ownerId,
  trips,
  actionLogs,
  onLogAppended,
  onTrafficUpdated,
  externalRefreshNonce = 0,
  externalCheckInNonce = 0,
}: CorridorAnalyticsCardProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [range, setRange] = useState<CorridorTimeRange>('7d');
  const [view, setView] = useState<ChartView>('breakdown');
  const [forecastMonth, setForecastMonth] = useState<number>(() => new Date().getMonth());
  const [expanded, setExpanded] = useState(true);

  // Live Google Maps traffic state (cached 15 min in sessionStorage, fetched on demand)
  const [trafficSnapshots, setTrafficSnapshots] = useState<
    Partial<Record<CorridorId, CorridorTrafficSnapshot>>
  >(() => readTrafficCache());
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [fetchingTraffic, setFetchingTraffic] = useState(false);
  const [trafficError, setTrafficError] = useState<string | null>(null);

  // Border check-in form state
  const [showCheckInForm, setShowCheckInForm] = useState(false);
  const [checkInCorridor, setCheckInCorridor] = useState<CorridorId>('beitbridge');
  const [checkInEvent, setCheckInEvent] = useState<'ARRIVED' | 'CLEARED'>('ARRIVED');
  const [checkInTripId, setCheckInTripId] = useState<string>('');
  const [checkInTime, setCheckInTime] = useState<string>(() => toLocalDateTimeInput(new Date()));
  const [checkInNote, setCheckInNote] = useState('');
  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [checkInNotice, setCheckInNotice] = useState<string | null>(null);

  const dwellByCorridor = useMemo(
    () => computeBorderDwellByCorridor(actionLogs, RANGE_MS[range]),
    [actionLogs, range]
  );

  const corridorStats = useMemo(() => {
    return CORRIDOR_APPROACH_SEGMENTS.map((seg) => {
      const matched = trips.filter(seg.matchTrip);
      const heldCount = matched.filter((t) => t.bursStatus !== 'PROCEED_TO_BORDER').length;
      const base = BASELINE_BY_RANGE[seg.id][range];
      const dwell = dwellByCorridor[seg.id];
      const traffic = trafficSnapshots[seg.id];

      const liveTransitAvg =
        matched.length > 0
          ? matched.reduce((acc, t) => acc + t.routeDurationMin / 60, 0) / matched.length
          : null;

      const transitHrs = Number((liveTransitAvg ?? base.transitHrs).toFixed(1));
      const mapsExtraHrs = traffic ? Number((traffic.approachDelayMins / 60).toFixed(2)) : 0;

      let borderDelayHrs: number;
      let delaySource: 'Driver Dwell' | 'Maps Traffic' | 'Baseline';

      if (dwell.avgDwellHrs !== null) {
        borderDelayHrs = dwell.avgDwellHrs;
        delaySource = 'Driver Dwell';
      } else if (traffic) {
        // Show baseline customs queue adjusted by real-time Maps highway approach delay
        borderDelayHrs = Number(
          (base.borderDelayHrs + mapsExtraHrs + (heldCount > 0 ? 1.4 : 0)).toFixed(1)
        );
        delaySource = 'Maps Traffic';
      } else {
        borderDelayHrs = Number((base.borderDelayHrs + (heldCount > 0 ? 1.4 : 0)).toFixed(1));
        delaySource = 'Baseline';
      }

      const risk = computeCorridorRisk(seg.id, {
        monthIndex: forecastMonth,
        trafficSnapshot: traffic ?? null,
        dwell,
      });

      return {
        ...seg,
        color: CORRIDOR_COLORS[seg.id],
        liveTripCount: matched.length,
        heldCount,
        transitHrs,
        borderDelayHrs,
        delaySource,
        approachDelayMins: traffic?.approachDelayMins ?? null,
        trafficFetchedAt: traffic?.fetchedAt ?? null,
        dwell,
        risk,
        overSla: borderDelayHrs > SLA_DELAY_HRS,
      };
    });
  }, [trips, range, dwellByCorridor, trafficSnapshots, forecastMonth]);

  const breakdownData = useMemo(
    () =>
      corridorStats.map((s) => ({
        corridor: s.name,
        transitHrs: s.transitHrs,
        borderDelayHrs: s.borderDelayHrs,
      })),
    [corridorStats]
  );

  const lastTrafficSync = useMemo(() => {
    const times = Object.values(trafficSnapshots)
      .map((s) => s?.fetchedAt)
      .filter((t): t is string => Boolean(t))
      .sort();
    return times.length > 0 ? times[times.length - 1] : null;
  }, [trafficSnapshots]);

  const handleRefreshTraffic = () => {
    if (!apiKey) {
      setTrafficError('Google Maps API key unavailable in this environment.');
      return;
    }
    setTrafficError(null);
    setFetchingTraffic(true);
    setRefreshNonce((prev) => prev + 1);
  };

  useEffect(() => {
    if (externalRefreshNonce > 0) {
      setExpanded(true);
      handleRefreshTraffic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalRefreshNonce]);

  useEffect(() => {
    if (externalCheckInNonce > 0) {
      setExpanded(true);
      setShowCheckInForm(true);
      setCheckInNotice(null);
    }
  }, [externalCheckInNonce]);

  const handleTrafficComplete = (
    next: Partial<Record<CorridorId, CorridorTrafficSnapshot>>
  ) => {
    setTrafficSnapshots(next);
    writeTrafficCache(next);
    onTrafficUpdated?.(next);
    setFetchingTraffic(false);
    setTrafficError(null);
  };

  const handleTrafficError = (msg: string) => {
    setFetchingTraffic(false);
    setTrafficError(msg);
  };

  const handleSaveCheckIn = async () => {
    setSavingCheckIn(true);
    setCheckInNotice(null);
    setTrafficError(null);
    try {
      const parsedDate = checkInTime ? new Date(checkInTime) : new Date();
      const recordedAt = Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString();
      const trip = trips.find((t) => t.id === checkInTripId);
      const seg = CORRIDOR_APPROACH_SEGMENTS.find((s) => s.id === checkInCorridor)!;
      const actionType =
        checkInEvent === 'ARRIVED' ? 'BORDER_ARRIVED' : 'BORDER_CLEARED';

      const entry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType,
        sourceEntityId: trip?.id ?? `corridor-${checkInCorridor}`,
        summary: `${seg.name} ${checkInEvent === 'ARRIVED' ? 'arrival' : 'clearance'} logged${
          trip ? ` for ${trip.tripRef}` : ''
        }${checkInNote.trim() ? ` · ${checkInNote.trim()}` : ''}`.slice(0, 300),
        payload: {
          corridorId: checkInCorridor,
          corridorName: seg.name,
          event: checkInEvent,
          recordedAt,
          ...(trip ? { tripId: trip.id, tripRef: trip.tripRef } : {}),
          ...(checkInNote.trim() ? { note: checkInNote.trim() } : {}),
          source: 'DISPATCHER',
        },
        createdAt: new Date().toISOString(),
      };

      await appendActionLog(entry);
      onLogAppended(entry);
      setCheckInNote('');
      setCheckInTime(toLocalDateTimeInput(new Date()));
      setCheckInNotice(
        `Saved ${seg.name} ${checkInEvent === 'ARRIVED' ? 'arrival' : 'clearance'} timestamp to Firestore.`
      );
    } catch (err) {
      setTrafficError(
        err instanceof Error ? err.message : 'Unable to save border check-in.'
      );
    } finally {
      setSavingCheckIn(false);
    }
  };

  return (
    <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
      {/* Headless Maps Routes API fetcher — mounts only after user clicks Refresh Live Traffic */}
      {apiKey && refreshNonce > 0 && (
        <APIProvider apiKey={apiKey} language="en" region="ZA" libraries={['routes']}>
          <LiveTrafficProbe
            nonce={refreshNonce}
            onComplete={handleTrafficComplete}
            onError={handleTrafficError}
          />
        </APIProvider>
      )}

      <div className="px-5 py-3.5 border-b border-border-hairline flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="min-w-0 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">Corridor Transit &amp; Border Delays</h2>
            <p className="text-xs text-ink-muted mt-0.5 truncate">
              Maps traffic congestion, dwell logs &amp; risk across 7 SADC corridors
            </p>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse corridor delays' : 'Expand corridor delays'}
            className="hidden md:inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded transition-colors shrink-0 xl:hidden"
          >
            <span>{expanded ? 'Hide' : 'Show'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={fetchingTraffic || !apiKey}
            onClick={handleRefreshTraffic}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink border border-border-hairline hover:bg-surface-muted disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetchingTraffic ? 'animate-spin' : ''}`} />
            <span>{fetchingTraffic ? 'Checking Traffic…' : 'Refresh Live Traffic'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowCheckInForm((prev) => !prev);
              setCheckInNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
              showCheckInForm
                ? 'bg-brand text-white border-brand'
                : 'text-brand border-border-hairline hover:bg-brand-soft'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Log Check-In</span>
          </button>

          <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md">
            {(
              [
                ['breakdown', 'Breakdown'],
                ['trend', 'Trend'],
              ] as Array<[ChartView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  view === id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-md">
            {(['24h', '7d', '30d'] as CorridorTimeRange[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={`px-2 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  range === id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {id}
              </button>
            ))}
          </div>

          <select
            value={forecastMonth}
            onChange={(e) => setForecastMonth(Number(e.target.value))}
            aria-label="Risk forecast month"
            className="px-2.5 py-1.5 text-xs font-mono font-medium bg-surface border border-border-hairline rounded-md text-ink shrink-0"
          >
            {MONTH_LABELS.map((label, idx) => (
              <option key={label} value={idx}>
                Risk: {label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse corridor delays' : 'Expand corridor delays'}
            className="hidden xl:inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md transition-colors shrink-0"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Inline Border Check-In Logger */}
      {showCheckInForm && (
        <div className="px-5 py-3.5 border-b border-border-hairline bg-canvas space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
            <label className="block">
              <span className="block text-[11px] font-medium text-ink-muted mb-1">Corridor</span>
              <select
                value={checkInCorridor}
                onChange={(e) => setCheckInCorridor(e.target.value as CorridorId)}
                className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink"
              >
                {CORRIDOR_APPROACH_SEGMENTS.map((seg) => (
                  <option key={seg.id} value={seg.id}>
                    {seg.name} ({seg.route})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-ink-muted mb-1">Event</span>
              <select
                value={checkInEvent}
                onChange={(e) => setCheckInEvent(e.target.value as 'ARRIVED' | 'CLEARED')}
                className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink"
              >
                <option value="ARRIVED">Arrived at Border</option>
                <option value="CLEARED">Cleared Border</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-ink-muted mb-1">Trip (Optional)</span>
              <select
                value={checkInTripId}
                onChange={(e) => setCheckInTripId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink"
              >
                <option value="">Standalone gate check-in</option>
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.tripRef} · {t.borderPost}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-ink-muted mb-1">Timestamp</span>
              <input
                type="datetime-local"
                value={checkInTime}
                onChange={(e) => setCheckInTime(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-surface border border-border-hairline rounded text-ink"
              />
            </label>

            <button
              type="button"
              disabled={savingCheckIn}
              onClick={handleSaveCheckIn}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded transition-colors whitespace-nowrap"
            >
              {savingCheckIn ? 'Saving…' : 'Save Timestamp'}
            </button>
          </div>

          <input
            type="text"
            value={checkInNote}
            onChange={(e) => setCheckInNote(e.target.value)}
            placeholder="Optional note (e.g. 4 km truck queue on N4 approach, BURS released)"
            maxLength={140}
            className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink"
          />

          {checkInNotice && (
            <div className="flex items-center gap-1.5 text-xs text-nominal">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{checkInNotice}</span>
            </div>
          )}
        </div>
      )}

      {trafficError && (
        <div className="px-5 py-2 border-b border-border-hairline bg-red-50 text-xs text-critical break-words">
          {trafficError}
        </div>
      )}

      {/* Legend strip */}
      {expanded && (
      <>
      <div className="px-5 pt-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        {view === 'breakdown' ? (
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-brand shrink-0" />
              <span>Driving Transit (hrs)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-warning shrink-0" />
              <span>Border Clearance Delay (hrs)</span>
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            {CORRIDOR_APPROACH_SEGMENTS.map((seg) => (
              <span key={seg.id} className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-0.5 shrink-0"
                  style={{ backgroundColor: CORRIDOR_COLORS[seg.id] }}
                />
                <span>{seg.name}</span>
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 text-ink-subtle">
              <span className="w-3 border-t border-dashed border-slate-400 shrink-0" />
              <span>4h SLA target</span>
            </span>
          </div>
        )}
        <span className="text-[11px] font-mono tabular-nums text-ink-subtle">
          {lastTrafficSync
            ? `Maps traffic synced ${lastTrafficSync.slice(11, 16)} UTC`
            : 'Click Refresh Live Traffic for Maps congestion'}
        </span>
      </div>

      {/* Chart */}
      <div className="px-4 pt-3 pb-4 w-full min-w-0">
        <div className="h-[260px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            {view === 'breakdown' ? (
              <BarChart
                data={breakdownData}
                margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
                barCategoryGap="28%"
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="corridor"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
                  axisLine={false}
                  tickLine={false}
                  unit="h"
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  content={<ChartTooltip mode="breakdown" />}
                />
                <Bar
                  dataKey="transitHrs"
                  name="Driving Transit"
                  stackId="total"
                  fill="#1E3A5F"
                  radius={[0, 0, 0, 0]}
                  maxBarSize={68}
                />
                <Bar
                  dataKey="borderDelayHrs"
                  name="Border Delay"
                  stackId="total"
                  fill="#D97706"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={68}
                />
              </BarChart>
            ) : (
              <LineChart
                data={DELAY_TREND_SERIES[range]}
                margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
                  axisLine={false}
                  tickLine={false}
                  unit="h"
                  domain={[0, 'auto']}
                />
                <ReferenceLine
                  y={SLA_DELAY_HRS}
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                  label={{
                    value: '4h SLA',
                    position: 'insideTopRight',
                    fill: '#64748B',
                    fontSize: 10,
                  }}
                />
                <Tooltip content={<ChartTooltip mode="trend" />} />
                {CORRIDOR_APPROACH_SEGMENTS.map((seg) => (
                  <Line
                    key={seg.id}
                    type="monotone"
                    dataKey={seg.id}
                    name={seg.name}
                    stroke={CORRIDOR_COLORS[seg.id]}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {/* Corridor summary footer strip */}
      <div className="border-t border-border-hairline grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px bg-border-hairline">
        {corridorStats.map((s) => (
          <div key={s.id} className="px-5 py-3.5 bg-canvas/95 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 truncate">
                <span className="text-[13px] font-semibold text-ink">{s.name}</span>
                <span className="ml-1.5 text-[11px] font-mono text-ink-subtle">{s.route}</span>
              </div>
              <CorridorRiskBadge risk={s.risk} compact />
            </div>

            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="text-ink-muted">
                Transit{' '}
                <strong className="font-mono tabular-nums font-medium text-ink">
                  {s.transitHrs.toFixed(1)}h
                </strong>{' '}
                · Delay{' '}
                <strong
                  className={`font-mono tabular-nums font-medium ${
                    s.overSla ? 'text-warning' : 'text-ink'
                  }`}
                >
                  {s.borderDelayHrs.toFixed(1)}h
                </strong>
              </span>
              <span
                className={`text-[11px] font-mono tabular-nums font-medium whitespace-nowrap ${
                  s.overSla ? 'text-critical' : 'text-nominal'
                }`}
              >
                {s.overSla
                  ? `+${(s.borderDelayHrs - SLA_DELAY_HRS).toFixed(1)}h SLA`
                  : 'In SLA'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-ink-subtle font-mono tabular-nums">
              <span className="truncate">
                {s.approachDelayMins !== null
                  ? `+${s.approachDelayMins}m traffic`
                  : s.delaySource}
              </span>
              <span className="whitespace-nowrap">
                {s.dwell.inQueueCount > 0
                  ? `${s.dwell.inQueueCount} in queue`
                  : s.dwell.completedCount > 0
                    ? `${s.dwell.completedCount} cleared`
                    : s.liveTripCount > 0
                      ? `${s.liveTripCount} active`
                      : '0 check-ins'}
              </span>
            </div>
          </div>
        ))}
      </div>
      </>
      )}
    </section>
  );
}
