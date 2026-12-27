import { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Navigation, AlertTriangle, CloudRain, Clock, Activity } from 'lucide-react';
import {
  BORDER_POST_COORDS,
  type ActionLogRecord,
  type BorderPost,
  type DriverRecord,
  type TripRecord,
  type VehicleRecord,
} from '../../shared/types.ts';
import { appendActionLog, updateTripRecord } from '../lib/fleetStore.ts';
import { evaluatePreClearance } from '../lib/compliance.ts';
import {
  computeBorderDwellByCorridor,
  readTrafficCache,
} from '../lib/borderCheckins.ts';
import {
  MONTH_LABELS,
  borderPostToCorridorId,
  computeCorridorRisk,
  getRiskLevelMeta,
  type CorridorRiskAssessment,
} from '../lib/corridorRisk.ts';
import {
  extractLatestReadingsByCamera,
  getWorstCorridorQueueReading,
  laneStatusMeta,
  readingSourceLabel,
} from '../lib/borderCameras.ts';
import { CorridorRiskBadge } from './CorridorRiskBadge.tsx';

interface LiveCorridorMapViewProps {
  ownerId: string;
  trips: TripRecord[];
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  actionLogs?: ActionLogRecord[];
  initialTripId?: string | null;
  onTripsChanged: (next: TripRecord[]) => void;
  onLogAppended: (log: ActionLogRecord) => void;
}

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

interface MapPolylineLike {
  setMap: (map: unknown) => void;
  getMap: () => unknown;
  setOptions: (opts: {
    strokeColor?: string;
    strokeWeight?: number;
    strokeOpacity?: number;
  }) => void;
}

interface ComputedRouteLike {
  createPolylines: () => MapPolylineLike[];
  viewport?: unknown;
  distanceMeters?: number;
  durationMillis?: number;
}

type ComputeRoutesPromise = Promise<{ routes?: ComputedRouteLike[] }>;

function serializeEndpoint(pt: { lat: number; lng: number }): string {
  return `${pt.lat.toFixed(4)},${pt.lng.toFixed(4)}`;
}

function CorridorRouteOverlay({
  origin,
  waypoint,
  destination,
  strokeColor = '#1E3A5F',
  onSummary,
  onError,
}: {
  origin: { lat: number; lng: number };
  waypoint: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  strokeColor?: string;
  onSummary: (summary: RouteSummary) => void;
  onError: (err: string | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as unknown as {
    Route: {
      computeRoutes: (req: Record<string, unknown>) => ComputeRoutesPromise;
    };
  } | null;
  const polylinesRef = useRef<MapPolylineLike[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onSummaryRef = useRef(onSummary);
  const onErrorRef = useRef(onError);
  const originRef = useRef(origin);
  const waypointRef = useRef(waypoint);
  const destinationRef = useRef(destination);

  useEffect(() => {
    onSummaryRef.current = onSummary;
    onErrorRef.current = onError;
    originRef.current = origin;
    waypointRef.current = waypoint;
    destinationRef.current = destination;
  });

  const originKey = serializeEndpoint(origin);
  const waypointKey = serializeEndpoint(waypoint);
  const destKey = serializeEndpoint(destination);

  useEffect(() => {
    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${waypointKey}->${destKey}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      activePromise = routesLib.Route.computeRoutes({
        origin: originRef.current,
        destination: destinationRef.current,
        intermediates: [{ location: waypointRef.current }],
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);

    activePromise
      .then((res) => {
        const routes = res.routes;
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          onErrorRef.current('No driving route returned for this corridor.');
          return;
        }

        const primaryRoute = routes[0];
        const newLines = primaryRoute.createPolylines();
        newLines.forEach((polyline: MapPolylineLike) => {
          polyline.setOptions({
            strokeColor,
            strokeWeight: 5,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newLines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport as Parameters<typeof map.fitBounds>[0], 60);
        }

        onSummaryRef.current({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const message = err instanceof Error ? err.message : 'Unable to compute route.';
        if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED') || message.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onErrorRef.current(message);
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, waypointKey, destKey]);

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setOptions({ strokeColor }));
  }, [strokeColor]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function shortBorderName(bp: BorderPost): string {
  if (bp === "Groblersbrug/Martin's Drift") return 'Groblersbrug';
  if (bp === 'Lebombo/Ressano Garcia') return 'Lebombo';
  if (bp === 'Chirundu One-Stop') return 'Chirundu';
  if (bp === 'Forbes/Machipanda') return 'Forbes';
  return bp;
}

function BorderPostRiskMarker({
  borderPost,
  risk,
  isSelected,
  onSelect,
}: {
  borderPost: BorderPost;
  risk: CorridorRiskAssessment;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);
  const meta = getRiskLevelMeta(risk.level);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{
          lat: BORDER_POST_COORDS[borderPost].lat,
          lng: BORDER_POST_COORDS[borderPost].lng,
        }}
        title={`${BORDER_POST_COORDS[borderPost].label} — Risk ${risk.score}/100 (${meta.label})`}
        onClick={() => {
          onSelect();
          setOpen((prev) => !prev);
        }}
      >
        <div
          className={`flex items-center gap-1.5 px-2 py-1 bg-white rounded shadow-sm text-[10px] font-semibold text-slate-800 whitespace-nowrap border cursor-pointer ${
            isSelected ? 'border-slate-900 ring-1 ring-slate-900/20' : 'border-slate-300'
          }`}
        >
          <span>{shortBorderName(borderPost)}</span>
          <span
            className="inline-flex items-center gap-1 px-1 py-0.25 rounded font-mono tabular-nums text-[9px] text-white"
            style={{ backgroundColor: meta.dotColor }}
          >
            {risk.score} {meta.shortLabel}
          </span>
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={270}
          onCloseClick={() => setOpen(false)}
        >
          <div className="text-xs text-slate-900 space-y-1.5 p-0.5">
            <div className="font-semibold text-[13px]">{BORDER_POST_COORDS[borderPost].label}</div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Predictive Risk ({risk.monthLabel})</span>
              <span className="font-mono font-semibold" style={{ color: meta.dotColor }}>
                {risk.score}/100 · {meta.shortLabel}
              </span>
            </div>
            <div className="text-[11px] text-slate-700 pt-1 border-t border-slate-200 space-y-1">
              <div><strong>Weather ({risk.weatherScore}):</strong> {risk.weatherSummary}</div>
              <div><strong>Congestion ({risk.congestionScore}):</strong> {risk.congestionSummary}</div>
              <div><strong>Live:</strong> {risk.liveSummary}</div>
            </div>
            <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-200">
              {risk.recommendedAction}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function RigMarker({
  vehicle,
  trip,
  driver,
  selected,
  onSelect,
}: {
  vehicle: VehicleRecord;
  trip?: TripRecord;
  driver?: DriverRecord;
  selected: boolean;
  onSelect: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(selected);
  const gate = trip ? evaluatePreClearance(trip, vehicle, driver) : null;
  const isHold = vehicle.status === 'border_hold' || (gate && !gate.cleared);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: vehicle.lastGpsLat, lng: vehicle.lastGpsLng }}
        title={`${vehicle.registration} · ${driver?.fullName ?? ''}`}
        onClick={() => {
          onSelect();
          setOpen(true);
        }}
      >
        <Pin
          background={isHold ? '#DC2626' : '#1E3A5F'}
          borderColor="#FFFFFF"
          glyphColor="#FFFFFF"
          scale={selected ? 1.25 : 1.05}
        />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={260}
          onCloseClick={() => setOpen(false)}
        >
          <div className="text-xs text-slate-900 space-y-1 p-0.5">
            <div className="font-semibold text-sm">{vehicle.registration}</div>
            <div className="text-slate-600">{vehicle.makeModel}</div>
            {driver && <div>Driver: {driver.fullName}</div>}
            {trip && (
              <>
                <div className="font-mono text-[11px]">{trip.tripRef} · {trip.borderPost}</div>
                <div className={isHold ? 'text-red-700 font-medium' : 'text-green-700 font-medium'}>
                  {isHold ? 'HOLD — Pre-clearance incomplete' : 'PROCEED TO BORDER'}
                </div>
              </>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function LiveCorridorMapView({
  ownerId,
  trips,
  vehicles,
  drivers,
  actionLogs = [],
  initialTripId,
  onTripsChanged,
  onLogAppended,
}: LiveCorridorMapViewProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [selectedTripId, setSelectedTripId] = useState<string>(
    initialTripId && trips.some((t) => t.id === initialTripId)
      ? initialTripId
      : trips[0]?.id ?? ''
  );
  const selectedTrip = trips.find((t) => t.id === selectedTripId) ?? trips[0] ?? null;
  const [borderOverride, setBorderOverride] = useState<BorderPost>(
    selectedTrip?.borderPost ?? "Groblersbrug/Martin's Drift"
  );
  const [forecastMonth, setForecastMonth] = useState<number>(() => new Date().getMonth());
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const trafficSnapshots = useMemo(() => readTrafficCache(), []);
  const dwellByCorridor = useMemo(
    () => computeBorderDwellByCorridor(actionLogs, 7 * 24 * 60 * 60 * 1000),
    [actionLogs]
  );
  const cameraReadings = useMemo(
    () => extractLatestReadingsByCamera(actionLogs),
    [actionLogs]
  );
  const riskByBorderPost = useMemo(() => {
    const map = {} as Record<BorderPost, CorridorRiskAssessment>;
    (Object.keys(BORDER_POST_COORDS) as BorderPost[]).forEach((bp) => {
      const cid = borderPostToCorridorId(bp);
      map[bp] = computeCorridorRisk(cid, {
        monthIndex: forecastMonth,
        trafficSnapshot: trafficSnapshots[cid] ?? null,
        dwell: dwellByCorridor[cid],
      });
    });
    return map;
  }, [forecastMonth, trafficSnapshots, dwellByCorridor]);

  const handleSelectTrip = (trip: TripRecord) => {
    setSelectedTripId(trip.id);
    setBorderOverride(trip.borderPost);
    setRouteSummary(null);
    setRouteError(null);
    setSavedNotice(null);
  };

  const handleSaveOptimizedRoute = async () => {
    if (!selectedTrip || !routeSummary) return;
    setSaving(true);
    setSavedNotice(null);
    const km = Math.round(routeSummary.distanceMeters / 1000);
    const mins = Math.round(routeSummary.durationMillis / 60000);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    const etaLabel = hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins}m`;

    const patch = {
      borderPost: borderOverride,
      routeDistanceKm: km,
      routeDurationMin: mins,
      etaLabel,
    };

    try {
      await updateTripRecord(selectedTrip.id, patch);
      onTripsChanged(
        trips.map((t) => (t.id === selectedTrip.id ? { ...t, ...patch } : t))
      );

      const logEntry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType: 'ROUTE_OPTIMIZED',
        sourceEntityId: selectedTrip.id,
        summary: `Route optimized for ${selectedTrip.tripRef} via ${borderOverride} · ${km} km · ${etaLabel}`,
        payload: {
          action_type: 'ROUTE_OPTIMIZED',
          tripRef: selectedTrip.tripRef,
          origin: selectedTrip.origin,
          borderPost: borderOverride,
          destination: selectedTrip.destination,
          routeDistanceKm: km,
          routeDurationMin: mins,
          etaLabel,
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setSavedNotice(`Saved route via ${borderOverride} (${km} km · ${etaLabel}).`);
    } finally {
      setSaving(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="bg-surface border border-border-hairline rounded-lg p-8 text-center">
        <AlertTriangle className="w-6 h-6 text-warning mx-auto" />
        <h3 className="mt-3 text-base font-semibold text-ink">Google Maps key unavailable</h3>
        <p className="mt-1.5 text-sm text-ink-muted">
          Enable Google Maps Platform to render live SADC freight corridors and route optimization.
        </p>
      </div>
    );
  }

  const borderCoords = BORDER_POST_COORDS[borderOverride];
  const selectedBorderRisk = riskByBorderPost[borderOverride];
  const selectedBorderMeta = getRiskLevelMeta(selectedBorderRisk.level);
  const selectedCorridorQueueReading =
    borderOverride === 'Beitbridge' || borderOverride === 'Chirundu One-Stop'
      ? getWorstCorridorQueueReading(
          borderPostToCorridorId(borderOverride),
          cameraReadings
        )
      : null;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-4 space-y-4">
        <section className="bg-surface border border-border-hairline rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">Route Optimization</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Compare SADC corridors with seasonal weather &amp; congestion risk
              </p>
            </div>
            <select
              value={forecastMonth}
              onChange={(e) => setForecastMonth(Number(e.target.value))}
              aria-label="Seasonal risk month"
              className="px-2 py-1 text-[11px] font-mono font-medium bg-canvas border border-border-hairline rounded text-ink shrink-0"
            >
              {MONTH_LABELS.map((label, idx) => (
                <option key={label} value={idx}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            {trips.map((trip) => {
              const v = vehicles.find((veh) => veh.id === trip.vehicleId);
              const d = drivers.find((drv) => drv.id === trip.driverId);
              const active = selectedTrip?.id === trip.id;
              const tripRisk = riskByBorderPost[trip.borderPost];
              return (
                <div
                  key={trip.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectTrip(trip)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectTrip(trip);
                    }
                  }}
                  className={`w-full text-left px-3.5 py-3 rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'bg-brand-soft border-brand text-ink'
                      : 'bg-surface border-border-hairline hover:bg-canvas text-ink'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold">{trip.tripRef}</span>
                    <CorridorRiskBadge risk={tripRisk} compact />
                  </div>
                  <div className="text-xs text-ink mt-1">
                    {trip.origin} → {trip.destination}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted mt-0.5">
                    <span className="truncate">
                      {v?.registration ?? '—'} · {d?.fullName ?? '—'} · {trip.borderPost}
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {trip.routeDistanceKm} km
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedTrip && (
            <div className="pt-2 border-t border-border-hairline space-y-3">
              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">
                  Transit Border Waypoint
                </span>
                <select
                  value={borderOverride}
                  onChange={(e) => {
                    setBorderOverride(e.target.value as BorderPost);
                    setSavedNotice(null);
                  }}
                  className="w-full px-3 py-2 text-sm border border-border-hairline rounded-md bg-surface text-ink"
                >
                  {(Object.keys(BORDER_POST_COORDS) as BorderPost[]).map((bp) => (
                    <option key={bp} value={bp}>
                      {BORDER_POST_COORDS[bp].label} — Risk {riskByBorderPost[bp].score} ({riskByBorderPost[bp].shortLabel})
                    </option>
                  ))}
                </select>
              </label>

              {/* Selected Border Predictive Risk Breakdown */}
              <div className={`p-3 rounded-md border text-xs space-y-2 ${selectedBorderMeta.badgeClass}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {shortBorderName(borderOverride)} Risk · {selectedBorderRisk.monthLabel}
                  </span>
                  <span className="font-mono tabular-nums font-semibold">
                    {selectedBorderRisk.score}/100 ({selectedBorderMeta.shortLabel})
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] text-slate-800">
                  <div className="bg-white/75 rounded px-2 py-1 border border-black/5">
                    <div className="inline-flex items-center gap-1 text-slate-500">
                      <CloudRain className="w-3 h-3" />
                      Weather
                    </div>
                    <div className="font-mono tabular-nums font-semibold">
                      {selectedBorderRisk.weatherScore}
                    </div>
                  </div>
                  <div className="bg-white/75 rounded px-2 py-1 border border-black/5">
                    <div className="inline-flex items-center gap-1 text-slate-500">
                      <Clock className="w-3 h-3" />
                      Queue
                    </div>
                    <div className="font-mono tabular-nums font-semibold">
                      {selectedBorderRisk.congestionScore}
                    </div>
                  </div>
                  <div className="bg-white/75 rounded px-2 py-1 border border-black/5">
                    <div className="inline-flex items-center gap-1 text-slate-500">
                      <Activity className="w-3 h-3" />
                      Live
                    </div>
                    <div className="font-mono tabular-nums font-semibold">
                      {selectedBorderRisk.hasLiveSignal ? selectedBorderRisk.liveSignalScore : '—'}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-700 leading-snug">
                  {selectedBorderRisk.weatherSummary}. {selectedBorderRisk.congestionSummary}.
                </p>
                {selectedCorridorQueueReading && (
                  <div className="pt-2 border-t border-black/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-800">
                    <span>
                      <strong>Camera/Queue:</strong> ~{selectedCorridorQueueReading.estimatedTruckCount} trucks ·{' '}
                      {selectedCorridorQueueReading.estimatedQueueKm.toFixed(1)} km ·{' '}
                      {laneStatusMeta(selectedCorridorQueueReading.laneStatus).label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-600">
                      {readingSourceLabel(selectedCorridorQueueReading.source)}
                    </span>
                  </div>
                )}
              </div>

              {routeSummary && (
                <div className="p-3 bg-canvas border border-border-hairline rounded-md grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-ink-muted">Live Distance</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
                      {(routeSummary.distanceMeters / 1000).toFixed(1)} km
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-muted">Drive Duration</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
                      {Math.floor(routeSummary.durationMillis / 3600000)}h{' '}
                      {Math.round((routeSummary.durationMillis % 3600000) / 60000)}m
                    </div>
                  </div>
                </div>
              )}

              {routeError && (
                <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-md text-xs text-critical">
                  {routeError}
                </div>
              )}

              {savedNotice && (
                <div className="px-3 py-2 bg-green-50 border border-green-200 rounded-md text-xs text-nominal">
                  {savedNotice}
                </div>
              )}

              <button
                type="button"
                disabled={!routeSummary || saving}
                onClick={handleSaveOptimizedRoute}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-md transition-colors"
              >
                <Navigation className="w-4 h-4" />
                <span>{saving ? 'Saving Route…' : 'Apply Optimized Corridor'}</span>
              </button>
            </div>
          )}
        </section>
      </div>

      <div className="xl:col-span-8 bg-surface border border-border-hairline rounded-lg overflow-hidden">
        <div className="h-[580px] w-full">
          <APIProvider apiKey={apiKey} language="en" region="ZA" libraries={['marker', 'routes']}>
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={{ lat: -22.9, lng: 27.9 }}
              defaultZoom={6}
              gestureHandling="greedy"
              streetViewControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              {vehicles.map((vehicle) => {
                const trip = trips.find((t) => t.vehicleId === vehicle.id);
                const driver = drivers.find((d) => d.assignedVehicleId === vehicle.id);
                return (
                  <RigMarker
                    key={vehicle.id}
                    vehicle={vehicle}
                    trip={trip}
                    driver={driver}
                    selected={trip?.id === selectedTrip?.id}
                    onSelect={() => {
                      if (trip) handleSelectTrip(trip);
                    }}
                  />
                );
              })}

              {(Object.keys(BORDER_POST_COORDS) as BorderPost[]).map((bp) => (
                <BorderPostRiskMarker
                  key={bp}
                  borderPost={bp}
                  risk={riskByBorderPost[bp]}
                  isSelected={bp === borderOverride}
                  onSelect={() => {
                    setBorderOverride(bp);
                    setSavedNotice(null);
                  }}
                />
              ))}

              {selectedTrip && (
                <CorridorRouteOverlay
                  origin={{ lat: selectedTrip.originLat, lng: selectedTrip.originLng }}
                  waypoint={{ lat: borderCoords.lat, lng: borderCoords.lng }}
                  destination={{
                    lat: selectedTrip.destinationLat,
                    lng: selectedTrip.destinationLng,
                  }}
                  strokeColor={selectedBorderMeta.polylineColor}
                  onSummary={setRouteSummary}
                  onError={setRouteError}
                />
              )}
            </GoogleMap>
          </APIProvider>
        </div>
      </div>
    </div>
  );
}
