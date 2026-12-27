import type { BorderPost } from '../../shared/types.ts';
import {
  BASELINE_BY_RANGE,
  type CorridorDwellSummary,
  type CorridorId,
  type CorridorTrafficSnapshot,
} from './borderCheckins.ts';

export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE';

export interface CorridorRiskAssessment {
  corridorId: CorridorId;
  score: number; // 0..100
  level: RiskLevel;
  label: string;
  shortLabel: string;
  weatherScore: number; // 0..100
  congestionScore: number; // 0..100
  liveSignalScore: number; // 0..100
  hasLiveSignal: boolean;
  monthIndex: number;
  monthLabel: string;
  weatherSummary: string;
  congestionSummary: string;
  liveSummary: string;
  recommendedAction: string;
}

export const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export function borderPostToCorridorId(borderPost: BorderPost): CorridorId {
  switch (borderPost) {
    case 'Beitbridge':
      return 'beitbridge';
    case "Groblersbrug/Martin's Drift":
      return 'groblersbrug';
    case 'Lebombo/Ressano Garcia':
      return 'lebombo';
    case 'Chirundu One-Stop':
      return 'chirundu';
    case 'Trans-Kalahari':
      return 'trans_kalahari';
    case 'Kasumbalesa':
      return 'kasumbalesa';
    case 'Forbes/Machipanda':
      return 'forbes';
    case 'Kazungula':
      // Kazungula shares Zambezi basin seasonal patterns with Chirundu
      return 'chirundu';
  }
}

// Monthly historical weather hazard index (0..100) by corridor (Jan = 0 .. Dec = 11)
// Grounded in Southern African summer convective rains, Indian Ocean cyclones,
// Zambezi/Limpopo basin flooding, and Copperbelt wet season patterns.
const SEASONAL_WEATHER_INDEX: Record<CorridorId, number[]> = {
  // Limpopo valley summer thunderstorms & river-level surges (Nov-Mar)
  beitbridge:     [72, 76, 62, 34, 18, 12, 10, 14, 22, 38, 56, 70],
  // Limpopo crossing swells & heavy northern summer rains (Dec-Mar)
  groblersbrug:   [68, 72, 55, 28, 16, 10, 8,  12, 18, 34, 52, 66],
  // N4 Mozambique cyclone belt & coastal convective storms (Jan-Mar severe)
  lebombo:        [84, 88, 74, 42, 22, 16, 14, 18, 26, 40, 58, 76],
  // Zambezi escarpment heavy rains & visibility drops (Dec-Mar), Oct heat haze
  chirundu:       [78, 82, 68, 36, 18, 12, 12, 16, 28, 46, 62, 78],
  // Arid Kalahari route: low flood risk, minor cloudbursts & winter night frost
  trans_kalahari: [38, 42, 32, 20, 16, 22, 24, 20, 18, 24, 30, 36],
  // Tropical Copperbelt wet season severely slows approaches & staging yards
  kasumbalesa:    [90, 92, 86, 62, 28, 14, 10, 12, 24, 48, 74, 88],
  // Eastern Highlands cyclone spillover, mountain fog & landslide risk
  forbes:         [86, 90, 76, 48, 26, 20, 18, 22, 28, 42, 62, 80],
};

// Monthly border congestion seasonality multiplier (relative to 30d baseline)
// Reflects SADC festive peaks (Dec), post-holiday restocking (Jan), Easter (Apr),
// and regional agro/mineral export surges (Aug-Oct).
const SEASONAL_CONGESTION_MULT: Record<CorridorId, number[]> = {
  beitbridge:     [1.16, 0.94, 1.00, 1.18, 0.96, 0.92, 0.98, 1.05, 1.04, 1.08, 1.14, 1.32],
  groblersbrug:   [1.06, 0.92, 0.98, 1.08, 0.94, 0.90, 0.95, 1.02, 1.02, 1.06, 1.10, 1.24],
  lebombo:        [1.14, 1.02, 1.04, 1.12, 0.98, 0.95, 1.02, 1.12, 1.15, 1.18, 1.16, 1.28],
  chirundu:       [1.12, 0.96, 1.00, 1.08, 0.95, 0.94, 1.00, 1.10, 1.12, 1.14, 1.16, 1.26],
  trans_kalahari: [1.04, 0.92, 0.96, 1.04, 0.92, 0.90, 0.96, 1.00, 1.02, 1.04, 1.06, 1.14],
  kasumbalesa:    [1.15, 1.08, 1.10, 1.14, 1.02, 1.00, 1.06, 1.16, 1.20, 1.22, 1.20, 1.30],
  forbes:         [1.10, 0.98, 1.02, 1.10, 0.96, 0.92, 0.98, 1.08, 1.10, 1.14, 1.12, 1.24],
};

function weatherHazardNote(corridorId: CorridorId, monthIdx: number): string {
  const isWetPeak = monthIdx === 11 || monthIdx <= 2; // Dec-Mar
  const isShoulder = monthIdx === 3 || monthIdx === 9 || monthIdx === 10; // Apr, Oct, Nov
  if (corridorId === 'trans_kalahari') {
    if (monthIdx >= 5 && monthIdx <= 7) return 'Dry corridor · winter night frost & crosswinds';
    if (isWetPeak) return 'Isolated Kalahari cloudbursts, good visibility';
    return 'Arid corridor · low weather disruption risk';
  }
  if (corridorId === 'lebombo') {
    if (isWetPeak) return 'Indian Ocean cyclone & heavy N4 storm window';
    if (isShoulder) return 'Transitional coastal showers & morning fog';
    return 'Dry coastal winter · minimal weather impact';
  }
  if (corridorId === 'forbes') {
    if (isWetPeak) return 'Highland cyclone rains, fog & pass slowdowns';
    if (isShoulder) return 'Intermittent Eastern Highlands showers';
    return 'Dry season across Mutare–Machipanda pass';
  }
  if (corridorId === 'kasumbalesa') {
    if (isWetPeak || monthIdx === 10 || monthIdx === 3) {
      return 'Copperbelt wet season slows yard & approach lanes';
    }
    return 'Dry Copperbelt season · stable road surface';
  }
  if (corridorId === 'chirundu') {
    if (isWetPeak) return 'Zambezi escarpment heavy rains & slick gradients';
    if (monthIdx === 9) return 'Peak October heat haze on escarpment climb';
    if (isShoulder) return 'Scattered valley storms near Kariba basin';
    return 'Clear dry winter conditions across valley';
  }
  // Beitbridge & Groblersbrug (Limpopo basin)
  if (isWetPeak) return 'Limpopo basin summer storms & river-level surges';
  if (isShoulder) return 'Seasonal thunderstorms across Limpopo flats';
  return 'Dry winter window · optimal road conditions';
}

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function getRiskLevel(score: number): RiskLevel {
  if (score >= 75) return 'SEVERE';
  if (score >= 55) return 'HIGH';
  if (score >= 30) return 'MODERATE';
  return 'LOW';
}

export function getRiskLevelMeta(level: RiskLevel): {
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotColor: string;
  polylineColor: string;
} {
  switch (level) {
    case 'SEVERE':
      return {
        label: 'Severe Risk',
        shortLabel: 'SEVERE',
        badgeClass: 'bg-red-50 border-red-200 text-red-800',
        dotColor: '#DC2626',
        polylineColor: '#DC2626',
      };
    case 'HIGH':
      return {
        label: 'High Risk',
        shortLabel: 'HIGH',
        badgeClass: 'bg-amber-50 border-amber-300 text-amber-900',
        dotColor: '#D97706',
        polylineColor: '#D97706',
      };
    case 'MODERATE':
      return {
        label: 'Moderate Risk',
        shortLabel: 'MOD',
        badgeClass: 'bg-sky-50 border-sky-200 text-sky-900',
        dotColor: '#0284C7',
        polylineColor: '#1E3A5F',
      };
    case 'LOW':
      return {
        label: 'Low Risk',
        shortLabel: 'LOW',
        badgeClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
        dotColor: '#059669',
        polylineColor: '#0F766E',
      };
  }
}

export function computeCorridorRisk(
  corridorId: CorridorId,
  options?: {
    monthIndex?: number; // 0..11, defaults to current local month
    dayOfWeek?: number; // 0=Sun..6=Sat
    trafficSnapshot?: CorridorTrafficSnapshot | null;
    dwell?: CorridorDwellSummary | null;
  }
): CorridorRiskAssessment {
  const now = new Date();
  const monthIndex =
    options?.monthIndex !== undefined && options.monthIndex >= 0 && options.monthIndex <= 11
      ? options.monthIndex
      : now.getMonth();
  const dayOfWeek =
    options?.dayOfWeek !== undefined ? options.dayOfWeek : now.getDay();

  // 1) Seasonal Weather Score (0..100)
  const weatherScore = clamp(SEASONAL_WEATHER_INDEX[corridorId][monthIndex]);

  // 2) Historical Border Congestion Pattern Score (0..100)
  const baseDelayHrs = BASELINE_BY_RANGE[corridorId]['30d'].borderDelayHrs;
  const monthMult = SEASONAL_CONGESTION_MULT[corridorId][monthIndex];
  // Mid/late-week commercial surges (Wed-Fri) vs quieter weekend (Sun)
  const dowMult =
    dayOfWeek === 3 || dayOfWeek === 4
      ? 1.08
      : dayOfWeek === 5
        ? 1.05
        : dayOfWeek === 0
          ? 0.90
          : 1.0;

  const expectedDelayHrs = baseDelayHrs * monthMult * dowMult;
  // Normalize 0..22h into 0..100 congestion score
  const congestionScore = clamp((expectedDelayHrs / 20) * 100);

  // 3) Live Operational Signal Score (0..100)
  const traffic = options?.trafficSnapshot ?? null;
  const dwell = options?.dwell ?? null;
  const hasTraffic = traffic !== null;
  const hasDwell = dwell !== null && (dwell.completedCount > 0 || dwell.inQueueCount > 0);
  const hasLiveSignal = hasTraffic || hasDwell;

  let liveSignalScore = congestionScore; // neutral fallback when no live data is synced
  const liveParts: string[] = [];

  if (hasLiveSignal) {
    let signalAccum = 0;
    let signalWeight = 0;

    if (hasTraffic && traffic) {
      // Maps approach delay 0..45m mapped into 0..100
      const trafficNorm = Math.min(100, (traffic.approachDelayMins / 40) * 100);
      signalAccum += trafficNorm * 0.55;
      signalWeight += 0.55;
      liveParts.push(`+${traffic.approachDelayMins}m approach`);
    }

    if (hasDwell && dwell) {
      const dwellBase = dwell.latestDwellHrs ?? dwell.avgDwellHrs ?? baseDelayHrs;
      const queuePenalty = Math.min(35, dwell.inQueueCount * 18);
      const dwellNorm = Math.min(100, (dwellBase / 18) * 100 + queuePenalty);
      signalAccum += dwellNorm * 0.45;
      signalWeight += 0.45;
      if (dwell.inQueueCount > 0) liveParts.push(`${dwell.inQueueCount} in queue`);
      else if (dwell.latestDwellHrs !== null) liveParts.push(`${dwell.latestDwellHrs.toFixed(1)}h dwell`);
    }

    liveSignalScore = clamp(signalWeight > 0 ? signalAccum / signalWeight : congestionScore);
  }

  // Weighted composite score
  const composite = hasLiveSignal
    ? weatherScore * 0.35 + congestionScore * 0.4 + liveSignalScore * 0.25
    : weatherScore * 0.44 + congestionScore * 0.56;

  const score = clamp(composite);
  const level = getRiskLevel(score);
  const meta = getRiskLevelMeta(level);
  const monthLabel = MONTH_LABELS[monthIndex];

  const peakTag =
    monthMult >= 1.2
      ? 'Peak surge'
      : monthMult >= 1.1
        ? 'Elevated volume'
        : monthMult <= 0.94
          ? 'Off-peak flow'
          : 'Normal volume';

  const recommendedAction =
    level === 'SEVERE'
      ? 'Pre-clear 24h early, build +12h buffer, or evaluate alternate border.'
      : level === 'HIGH'
        ? 'Verify BURS/SAD500 before departure and target off-peak crossing.'
        : level === 'MODERATE'
          ? 'Standard buffer recommended; monitor live approach traffic.'
          : 'Favorable crossing window; proceed on standard schedule.';

  return {
    corridorId,
    score,
    level,
    label: meta.label,
    shortLabel: meta.shortLabel,
    weatherScore,
    congestionScore,
    liveSignalScore,
    hasLiveSignal,
    monthIndex,
    monthLabel,
    weatherSummary: weatherHazardNote(corridorId, monthIndex),
    congestionSummary: `${peakTag} in ${monthLabel} · ~${expectedDelayHrs.toFixed(1)}h hist. avg`,
    liveSummary: hasLiveSignal
      ? liveParts.join(' · ')
      : 'No live traffic or check-in synced yet',
    recommendedAction,
  };
}
