import type { ActionLogRecord } from '../../shared/types.ts';
import type { CorridorId } from './borderCheckins.ts';

export type BorderCameraId =
  | 'bb_n1_approach'
  | 'bb_zimborders_gate'
  | 'ch_zw_escarpment'
  | 'ch_zm_osbp_yard';

export type QueueLaneStatus =
  | 'CLEAR'
  | 'MOVING_SLOW'
  | 'CONGESTED'
  | 'GRIDLOCK'
  | 'OBSCURED';

export type QueueReadingSource = 'SERVER_FEED' | 'UPLOADED_SNAPSHOT' | 'SPOTTER_REPORT';

export interface BorderCameraFeedDef {
  id: BorderCameraId;
  corridorId: CorridorId;
  borderName: 'Beitbridge' | 'Chirundu One-Stop';
  label: string;
  direction: string;
  authority: string;
  envVarName: string;
}

export const BORDER_CAMERA_FEEDS: BorderCameraFeedDef[] = [
  {
    id: 'bb_n1_approach',
    corridorId: 'beitbridge',
    borderName: 'Beitbridge',
    label: 'N1 Northbound Freight Approach',
    direction: 'Musina → Limpopo Bridge (ZA–ZW)',
    authority: 'BMA / SARS',
    envVarName: 'BEITBRIDGE_NORTH_CAM_URL',
  },
  {
    id: 'bb_zimborders_gate',
    corridorId: 'beitbridge',
    borderName: 'Beitbridge',
    label: 'Zimborders Commercial Terminal Gate',
    direction: 'Automated Freight Lanes (ZW)',
    authority: 'Zimborders / ZIMRA',
    envVarName: 'BEITBRIDGE_TERMINAL_CAM_URL',
  },
  {
    id: 'ch_zw_escarpment',
    corridorId: 'chirundu',
    borderName: 'Chirundu One-Stop',
    label: 'Makuti Escarpment Freight Lane',
    direction: 'Southbound / Northbound Approach (ZW)',
    authority: 'ZIMRA',
    envVarName: 'CHIRUNDU_ZW_CAM_URL',
  },
  {
    id: 'ch_zm_osbp_yard',
    corridorId: 'chirundu',
    borderName: 'Chirundu One-Stop',
    label: 'Zambia OSBP Freight Staging Yard',
    direction: 'Clearance Bay Exit (ZM)',
    authority: 'ZRA',
    envVarName: 'CHIRUNDU_ZM_CAM_URL',
  },
];

export interface CameraFeedStatusItem {
  cameraId: BorderCameraId;
  configured: boolean;
}

export interface QueueCameraReading {
  cameraId: BorderCameraId;
  corridorId: CorridorId;
  source: QueueReadingSource;
  estimatedTruckCount: number;
  estimatedQueueKm: number;
  estimatedWaitHrs: number;
  laneStatus: QueueLaneStatus;
  confidence: number; // 0..1
  visibilityNote: string;
  summary: string;
  recordedAt: string;
}

const VALID_CAMERA_IDS = new Set<string>(BORDER_CAMERA_FEEDS.map((c) => c.id));
const VALID_STATUSES = new Set<string>([
  'CLEAR',
  'MOVING_SLOW',
  'CONGESTED',
  'GRIDLOCK',
  'OBSCURED',
]);
const VALID_SOURCES = new Set<string>([
  'SERVER_FEED',
  'UPLOADED_SNAPSHOT',
  'SPOTTER_REPORT',
]);

export function laneStatusMeta(status: QueueLaneStatus): {
  label: string;
  className: string;
  dotColor: string;
} {
  switch (status) {
    case 'CLEAR':
      return {
        label: 'Clear',
        className: 'bg-emerald-50 border-emerald-200 text-emerald-800',
        dotColor: '#059669',
      };
    case 'MOVING_SLOW':
      return {
        label: 'Slow',
        className: 'bg-sky-50 border-sky-200 text-sky-900',
        dotColor: '#0284C7',
      };
    case 'CONGESTED':
      return {
        label: 'Congested',
        className: 'bg-amber-50 border-amber-300 text-amber-900',
        dotColor: '#D97706',
      };
    case 'GRIDLOCK':
      return {
        label: 'Gridlock',
        className: 'bg-red-50 border-red-200 text-red-800',
        dotColor: '#DC2626',
      };
    case 'OBSCURED':
      return {
        label: 'Obscured',
        className: 'bg-slate-100 border-slate-300 text-slate-700',
        dotColor: '#64748B',
      };
  }
}

export function readingSourceLabel(source: QueueReadingSource): string {
  if (source === 'SERVER_FEED') return 'Partner Camera Feed';
  if (source === 'UPLOADED_SNAPSHOT') return 'Snapshot Analysis';
  return 'Spotter Report';
}

export function extractLatestReadingsByCamera(
  logs: ActionLogRecord[]
): Partial<Record<BorderCameraId, QueueCameraReading>> {
  const out: Partial<Record<BorderCameraId, QueueCameraReading>> = {};

  const sorted = [...logs]
    .filter((l) => l.actionType === 'QUEUE_CAMERA_ANALYZED')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  for (const log of sorted) {
    const p = log.payload ?? {};
    const cameraIdRaw = typeof p.cameraId === 'string' ? p.cameraId : '';
    if (!VALID_CAMERA_IDS.has(cameraIdRaw)) continue;
    const cameraId = cameraIdRaw as BorderCameraId;
    if (out[cameraId]) continue;

    const feed = BORDER_CAMERA_FEEDS.find((c) => c.id === cameraId);
    if (!feed) continue;

    const laneStatusRaw = typeof p.laneStatus === 'string' ? p.laneStatus : 'OBSCURED';
    const sourceRaw = typeof p.source === 'string' ? p.source : 'SPOTTER_REPORT';

    out[cameraId] = {
      cameraId,
      corridorId: feed.corridorId,
      source: (VALID_SOURCES.has(sourceRaw) ? sourceRaw : 'SPOTTER_REPORT') as QueueReadingSource,
      estimatedTruckCount: Math.max(0, Math.round(Number(p.estimatedTruckCount) || 0)),
      estimatedQueueKm: Math.max(0, Number((Number(p.estimatedQueueKm) || 0).toFixed(1))),
      estimatedWaitHrs: Math.max(0, Number((Number(p.estimatedWaitHrs) || 0).toFixed(1))),
      laneStatus: (VALID_STATUSES.has(laneStatusRaw) ? laneStatusRaw : 'OBSCURED') as QueueLaneStatus,
      confidence: Math.max(0, Math.min(1, Number(p.confidence) || 0)),
      visibilityNote: typeof p.visibilityNote === 'string' ? p.visibilityNote : '',
      summary: typeof p.summary === 'string' ? p.summary : log.summary,
      recordedAt: typeof p.recordedAt === 'string' ? p.recordedAt : log.createdAt,
    };
  }

  return out;
}

export function getWorstCorridorQueueReading(
  corridorId: CorridorId,
  readings: Partial<Record<BorderCameraId, QueueCameraReading>>
): QueueCameraReading | null {
  const matches = Object.values(readings).filter(
    (r): r is QueueCameraReading => Boolean(r && r.corridorId === corridorId)
  );
  if (matches.length === 0) return null;
  return matches.sort((a, b) => b.estimatedQueueKm - a.estimatedQueueKm)[0];
}

// Convert real Google Maps approach-segment slowdown (mins) into an indicative
// highway approach queue estimate (22 m average interlink rig spacing).
export function estimateQueueFromMapsDelay(approachDelayMins: number): {
  estimatedQueueKm: number;
  estimatedTrucks: number;
  laneStatus: QueueLaneStatus;
} {
  if (approachDelayMins <= 2) {
    return { estimatedQueueKm: 0.2, estimatedTrucks: 8, laneStatus: 'CLEAR' };
  }
  if (approachDelayMins <= 10) {
    const km = Number((approachDelayMins * 0.14).toFixed(1));
    return { estimatedQueueKm: km, estimatedTrucks: Math.round((km * 1000) / 24), laneStatus: 'MOVING_SLOW' };
  }
  if (approachDelayMins <= 25) {
    const km = Number((approachDelayMins * 0.19).toFixed(1));
    return { estimatedQueueKm: km, estimatedTrucks: Math.round((km * 1000) / 22), laneStatus: 'CONGESTED' };
  }
  const km = Number(Math.min(18, approachDelayMins * 0.23).toFixed(1));
  return { estimatedQueueKm: km, estimatedTrucks: Math.round((km * 1000) / 22), laneStatus: 'GRIDLOCK' };
}
