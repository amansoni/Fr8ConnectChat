import type { ActionLogRecord, TripRecord } from '../../shared/types.ts';

export type CorridorId = 'beitbridge' | 'groblersbrug' | 'lebombo';

export interface CorridorTrafficSnapshot {
  corridorId: CorridorId;
  distanceMeters: number;
  staticDurationMillis: number;
  liveDurationMillis: number;
  approachDelayMins: number;
  fetchedAt: string;
}

export interface TrafficCacheEnvelope {
  snapshots: Partial<Record<CorridorId, CorridorTrafficSnapshot>>;
  cachedAt: number;
}

export interface CorridorDwellSummary {
  completedCount: number;
  avgDwellHrs: number | null;
  latestDwellHrs: number | null;
  inQueueCount: number;
  latestEventAt: string | null;
}

export interface CorridorApproachSegment {
  id: CorridorId;
  name: string;
  route: string;
  originAddress: string;
  destinationAddress: string;
  matchTrip: (trip: TripRecord) => boolean;
}

export const CORRIDOR_APPROACH_SEGMENTS: CorridorApproachSegment[] = [
  {
    id: 'beitbridge',
    name: 'Beitbridge',
    route: 'N1 · ZA–ZW',
    originAddress: 'Musina, South Africa',
    destinationAddress: 'Beitbridge Border Post, South Africa',
    matchTrip: (t) => t.borderPost === 'Beitbridge',
  },
  {
    id: 'groblersbrug',
    name: 'Groblersbrug',
    route: 'R572 · ZA–BW',
    originAddress: 'Lephalale, South Africa',
    destinationAddress: 'Groblersbrug Border Post, South Africa',
    matchTrip: (t) => t.borderPost === "Groblersbrug/Martin's Drift",
  },
  {
    id: 'lebombo',
    name: 'Lebombo',
    route: 'N4 · ZA–MZ',
    originAddress: 'Komatipoort, South Africa',
    destinationAddress: 'Lebombo Border Post, South Africa',
    matchTrip: (t) => t.borderPost.toLowerCase().includes('lebombo'),
  },
];

const TRAFFIC_CACHE_KEY = 'kd_corridor_traffic_v1';
const TRAFFIC_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

export function readTrafficCache(): Partial<Record<CorridorId, CorridorTrafficSnapshot>> {
  try {
    const raw = window.sessionStorage.getItem(TRAFFIC_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TrafficCacheEnvelope;
    if (!parsed?.cachedAt || Date.now() - parsed.cachedAt > TRAFFIC_CACHE_TTL_MS) {
      window.sessionStorage.removeItem(TRAFFIC_CACHE_KEY);
      return {};
    }
    return parsed.snapshots ?? {};
  } catch {
    return {};
  }
}

export function writeTrafficCache(
  snapshots: Partial<Record<CorridorId, CorridorTrafficSnapshot>>
): void {
  try {
    const env: TrafficCacheEnvelope = {
      snapshots,
      cachedAt: Date.now(),
    };
    window.sessionStorage.setItem(TRAFFIC_CACHE_KEY, JSON.stringify(env));
  } catch {
    // Storage unavailable in restricted browser context
  }
}

function isCorridorId(val: unknown): val is CorridorId {
  return val === 'beitbridge' || val === 'groblersbrug' || val === 'lebombo';
}

export function computeBorderDwellByCorridor(
  logs: ActionLogRecord[],
  rangeMs: number
): Record<CorridorId, CorridorDwellSummary> {
  const empty = (): CorridorDwellSummary => ({
    completedCount: 0,
    avgDwellHrs: null,
    latestDwellHrs: null,
    inQueueCount: 0,
    latestEventAt: null,
  });

  const result: Record<CorridorId, CorridorDwellSummary> = {
    beitbridge: empty(),
    groblersbrug: empty(),
    lebombo: empty(),
  };

  const cutoff = Date.now() - rangeMs;

  const events = logs
    .filter((l) => l.actionType === 'BORDER_ARRIVED' || l.actionType === 'BORDER_CLEARED')
    .map((l) => {
      const corridorRaw = l.payload?.corridorId;
      const recordedRaw = l.payload?.recordedAt;
      const tripIdRaw = l.payload?.tripId;
      const recordedAt = typeof recordedRaw === 'string' ? recordedRaw : l.createdAt;
      const ts = new Date(recordedAt).getTime();
      return {
        id: l.id,
        type: l.actionType,
        corridorId: isCorridorId(corridorRaw) ? corridorRaw : null,
        tripKey: typeof tripIdRaw === 'string' && tripIdRaw ? tripIdRaw : 'standalone',
        recordedAt,
        ts,
      };
    })
    .filter((e) => e.corridorId !== null && Number.isFinite(e.ts))
    .sort((a, b) => a.ts - b.ts);

  // Pair ARRIVED -> CLEARED chronologically per corridor + tripKey
  const openArrivals = new Map<string, number[]>();
  const dwellHrsByCorridor: Record<CorridorId, Array<{ hrs: number; clearedAt: number }>> = {
    beitbridge: [],
    groblersbrug: [],
    lebombo: [],
  };

  for (const ev of events) {
    const cid = ev.corridorId!;
    const bucketKey = `${cid}:${ev.tripKey}`;
    const currentLatest = result[cid].latestEventAt
      ? new Date(result[cid].latestEventAt!).getTime()
      : 0;
    if (ev.ts >= currentLatest) {
      result[cid].latestEventAt = ev.recordedAt;
    }

    if (ev.type === 'BORDER_ARRIVED') {
      const list = openArrivals.get(bucketKey) ?? [];
      list.push(ev.ts);
      openArrivals.set(bucketKey, list);
    } else {
      const list = openArrivals.get(bucketKey);
      if (list && list.length > 0) {
        const arrivedTs = list.shift()!;
        const hrs = (ev.ts - arrivedTs) / 3600000;
        if (hrs >= 0 && hrs <= 168) {
          dwellHrsByCorridor[cid].push({ hrs, clearedAt: ev.ts });
        }
      }
    }
  }

  // Count open arrivals still waiting in queue
  for (const [bucketKey, list] of openArrivals.entries()) {
    const cid = bucketKey.split(':')[0] as CorridorId;
    result[cid].inQueueCount += list.length;
  }

  // Summarize completed dwell durations within selected range
  (['beitbridge', 'groblersbrug', 'lebombo'] as CorridorId[]).forEach((cid) => {
    const all = dwellHrsByCorridor[cid];
    const inRange = all.filter((item) => item.clearedAt >= cutoff);
    const chosen = inRange.length > 0 ? inRange : all;
    if (chosen.length > 0) {
      const avg = chosen.reduce((sum, x) => sum + x.hrs, 0) / chosen.length;
      result[cid].completedCount = chosen.length;
      result[cid].avgDwellHrs = Number(avg.toFixed(1));
      result[cid].latestDwellHrs = Number(chosen[chosen.length - 1].hrs.toFixed(1));
    }
  });

  return result;
}

export type CorridorTimeRange = '24h' | '7d' | '30d';

export const BASELINE_BY_RANGE: Record<
  CorridorId,
  Record<CorridorTimeRange, { transitHrs: number; borderDelayHrs: number }>
> = {
  beitbridge: {
    '24h': { transitHrs: 14.8, borderDelayHrs: 9.4 },
    '7d': { transitHrs: 14.5, borderDelayHrs: 8.2 },
    '30d': { transitHrs: 14.6, borderDelayHrs: 7.6 },
  },
  groblersbrug: {
    '24h': { transitHrs: 8.4, borderDelayHrs: 3.1 },
    '7d': { transitHrs: 8.1, borderDelayHrs: 2.8 },
    '30d': { transitHrs: 8.2, borderDelayHrs: 3.0 },
  },
  lebombo: {
    '24h': { transitHrs: 7.2, borderDelayHrs: 6.3 },
    '7d': { transitHrs: 7.0, borderDelayHrs: 5.4 },
    '30d': { transitHrs: 7.1, borderDelayHrs: 5.1 },
  },
};

