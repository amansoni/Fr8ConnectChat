import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ClipboardPlus,
  RefreshCw,
  Upload,
  WifiOff,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type { ActionLogRecord } from '../../shared/types.ts';
import { appendActionLog } from '../lib/fleetStore.ts';
import type { CorridorId, CorridorTrafficSnapshot } from '../lib/borderCheckins.ts';
import {
  BORDER_CAMERA_FEEDS,
  estimateQueueFromMapsDelay,
  extractLatestReadingsByCamera,
  laneStatusMeta,
  readingSourceLabel,
  type BorderCameraFeedDef,
  type BorderCameraId,
  type CameraFeedStatusItem,
  type QueueCameraReading,
  type QueueLaneStatus,
} from '../lib/borderCameras.ts';

interface BorderQueueCamerasCardProps {
  ownerId: string;
  actionLogs: ActionLogRecord[];
  trafficSnapshots: Partial<Record<CorridorId, CorridorTrafficSnapshot>>;
  onLogAppended: (log: ActionLogRecord) => void;
  canLogActions?: boolean;
}

function formatAge(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return iso.slice(11, 16) + ' UTC';
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function fileToBase64(file: File): Promise<{ base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read snapshot image.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' =
        file.type === 'image/png'
          ? 'image/png'
          : file.type === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg';
      resolve({ base64: result, mimeType });
    };
    reader.readAsDataURL(file);
  });
}

export function BorderQueueCamerasCard({
  ownerId,
  actionLogs,
  trafficSnapshots,
  onLogAppended,
  canLogActions = true,
}: BorderQueueCamerasCardProps) {
  const [feedStatuses, setFeedStatuses] = useState<Partial<Record<BorderCameraId, boolean>>>({});
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [busyCameraId, setBusyCameraId] = useState<BorderCameraId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Manual spotter report inline form state
  const [reportCameraId, setReportCameraId] = useState<BorderCameraId | null>(null);
  const [reportTrucks, setReportTrucks] = useState('45');
  const [reportKm, setReportKm] = useState('1.2');
  const [reportWaitHrs, setReportWaitHrs] = useState('4.5');
  const [reportStatus, setReportStatus] = useState<QueueLaneStatus>('CONGESTED');
  const [reportNote, setReportNote] = useState('');
  const [savingReport, setSavingReport] = useState(false);

  const fileInputRefs = useRef<Partial<Record<BorderCameraId, HTMLInputElement | null>>>({});

  const latestReadings = useMemo(
    () => extractLatestReadingsByCamera(actionLogs),
    [actionLogs]
  );

  const refreshFeedStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/border-cameras/status');
      if (!res.ok) return;
      const data = (await res.json()) as { feeds?: CameraFeedStatusItem[] };
      const map: Partial<Record<BorderCameraId, boolean>> = {};
      for (const item of data.feeds ?? []) {
        map[item.cameraId] = item.configured;
      }
      setFeedStatuses(map);
    } catch {
      // Status check failed silently; cameras stay marked unconfigured
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    refreshFeedStatus();
  }, []);

  const persistReading = async (cam: BorderCameraFeedDef, reading: QueueCameraReading) => {
    const entry: ActionLogRecord = {
      id: `log-cam-${Date.now()}`,
      ownerId,
      actionType: 'QUEUE_CAMERA_ANALYZED',
      sourceEntityId: cam.id,
      summary: `${cam.borderName} (${cam.label}): ~${reading.estimatedTruckCount} trucks · ${reading.estimatedQueueKm.toFixed(1)} km · ${laneStatusMeta(reading.laneStatus).label}`,
      payload: {
        cameraId: reading.cameraId,
        corridorId: reading.corridorId,
        cameraLabel: cam.label,
        borderName: cam.borderName,
        source: reading.source,
        estimatedTruckCount: reading.estimatedTruckCount,
        estimatedQueueKm: reading.estimatedQueueKm,
        estimatedWaitHrs: reading.estimatedWaitHrs,
        laneStatus: reading.laneStatus,
        confidence: reading.confidence,
        visibilityNote: reading.visibilityNote,
        summary: reading.summary,
        recordedAt: reading.recordedAt,
      },
      createdAt: new Date().toISOString(),
    };
    await appendActionLog(entry);
    onLogAppended(entry);
  };

  const handleFetchServerFeed = async (cam: BorderCameraFeedDef) => {
    setBusyCameraId(cam.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch('/api/border-cameras/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cameraId: cam.id,
          source: 'SERVER_FEED',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to fetch camera feed.');
      const reading = data as QueueCameraReading;
      if (canLogActions) {
        await persistReading(cam, reading);
      }
      setNoticeMsg(
        `Analyzed live feed for ${cam.borderName} (${cam.label}): ~${reading.estimatedTruckCount} trucks, ${reading.estimatedQueueKm.toFixed(1)} km.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch live feed.');
    } finally {
      setBusyCameraId(null);
    }
  };

  const handleSnapshotUpload = async (cam: BorderCameraFeedDef, file: File) => {
    if (file.size > 6 * 1024 * 1024) {
      setErrorMsg('Snapshot image must be under 6 MB.');
      return;
    }
    setBusyCameraId(cam.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const { base64, mimeType } = await fileToBase64(file);
      const res = await fetch('/api/border-cameras/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cameraId: cam.id,
          source: 'UPLOADED_SNAPSHOT',
          imageBase64: base64,
          mimeType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Snapshot analysis failed.');
      const reading = data as QueueCameraReading;
      if (canLogActions) {
        await persistReading(cam, reading);
      }
      setNoticeMsg(
        `Estimated ${cam.borderName} queue from snapshot: ~${reading.estimatedTruckCount} trucks, ${reading.estimatedQueueKm.toFixed(1)} km (${Math.round(reading.confidence * 100)}% confidence).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Snapshot analysis failed.');
    } finally {
      setBusyCameraId(null);
      const inputEl = fileInputRefs.current[cam.id];
      if (inputEl) inputEl.value = '';
    }
  };

  const handleSaveSpotterReport = async (cam: BorderCameraFeedDef) => {
    if (!canLogActions) return;
    setSavingReport(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const trucks = Math.max(0, Math.round(Number(reportTrucks) || 0));
      const km = Math.max(0, Number((Number(reportKm) || 0).toFixed(1)));
      const waitHrs = Math.max(0, Number((Number(reportWaitHrs) || 0).toFixed(1)));
      const reading: QueueCameraReading = {
        cameraId: cam.id,
        corridorId: cam.corridorId,
        source: 'SPOTTER_REPORT',
        estimatedTruckCount: trucks,
        estimatedQueueKm: km,
        estimatedWaitHrs: waitHrs,
        laneStatus: reportStatus,
        confidence: 0.85,
        visibilityNote: 'Manual ground report',
        summary: reportNote.trim() || `Dispatcher logged ~${trucks} trucks stretching ${km.toFixed(1)} km.`,
        recordedAt: new Date().toISOString(),
      };
      await persistReading(cam, reading);
      setReportCameraId(null);
      setReportNote('');
      setNoticeMsg(`Saved queue report for ${cam.borderName} (${cam.label}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save spotter report.');
    } finally {
      setSavingReport(false);
    }
  };

  const configuredCount = BORDER_CAMERA_FEEDS.filter((c) => feedStatuses[c.id]).length;

  return (
    <section className="bg-surface border border-border-hairline rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border-hairline flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-brand shrink-0" />
            <h2 className="text-base font-semibold text-ink">
              Border Queue Camera Feeds — Beitbridge &amp; Chirundu
            </h2>
          </div>
          <p className="text-xs text-ink-muted mt-0.5">
            Partner snapshot feeds, vision-based truck counting, spotter reports, and live Google Maps approach-queue estimates
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-ink-muted whitespace-nowrap">
            {configuredCount}/{BORDER_CAMERA_FEEDS.length} feeds linked
          </span>
          <button
            type="button"
            disabled={loadingStatus}
            onClick={refreshFeedStatus}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink border border-border-hairline hover:bg-surface-muted disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>Check Status</span>
          </button>
        </div>
      </div>

      {/* Honest public feed disclosure */}
      <div className="px-5 py-2.5 bg-canvas border-b border-border-hairline flex items-start gap-2 text-xs text-ink-muted">
        <Info className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Zimborders, ZIMRA, and ZRA do not provide open public live CCTV streams. Configure authorized HTTP(S) snapshot endpoints in server secrets (<span className="font-mono text-[11px] text-ink">BEITBRIDGE_NORTH_CAM_URL</span>, <span className="font-mono text-[11px] text-ink">BEITBRIDGE_TERMINAL_CAM_URL</span>, <span className="font-mono text-[11px] text-ink">CHIRUNDU_ZW_CAM_URL</span>, <span className="font-mono text-[11px] text-ink">CHIRUNDU_ZM_CAM_URL</span>), or upload a spotter/driver photo below to estimate truck queue length.
        </p>
      </div>

      {errorMsg && (
        <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 text-xs text-critical break-words">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-nominal flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* 4-Camera Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:gap-px bg-border-hairline">
        {BORDER_CAMERA_FEEDS.map((cam) => {
          const isConfigured = Boolean(feedStatuses[cam.id]);
          const reading = latestReadings[cam.id] ?? null;
          const traffic = trafficSnapshots[cam.corridorId];
          const mapsEst = traffic ? estimateQueueFromMapsDelay(traffic.approachDelayMins) : null;
          const statusStyle = reading ? laneStatusMeta(reading.laneStatus) : null;
          const isBusy = busyCameraId === cam.id;
          const isReporting = reportCameraId === cam.id;

          return (
            <div key={cam.id} className="p-5 bg-surface flex flex-col justify-between gap-4">
              <div className="space-y-3">
                {/* Camera header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono font-semibold text-brand uppercase">
                        {cam.borderName}
                      </span>
                      <span className="text-[11px] text-ink-subtle">· {cam.authority}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-ink mt-0.5">{cam.label}</h3>
                    <p className="text-[11px] text-ink-muted">{cam.direction}</p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 border rounded text-[10px] font-mono font-medium whitespace-nowrap shrink-0 ${
                      isConfigured
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-canvas border-border-hairline text-ink-subtle'
                    }`}
                  >
                    {isConfigured ? (
                      <>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        Feed Linked
                      </>
                    ) : (
                      <>
                        <WifiOff className="w-3 h-3" />
                        No Feed URL
                      </>
                    )}
                  </span>
                </div>

                {/* Queue Reading KPI Strip */}
                {reading && statusStyle ? (
                  <div className="p-3 bg-canvas border border-border-hairline rounded-md space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 border rounded font-mono font-semibold ${statusStyle.className}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: statusStyle.dotColor }}
                        />
                        {statusStyle.label}
                      </span>
                      <span className="font-mono text-ink-subtle">
                        {readingSourceLabel(reading.source)} · {formatAge(reading.recordedAt)} · {Math.round(reading.confidence * 100)}% conf.
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-surface border border-border-hairline rounded py-2 px-2">
                        <div className="text-[10px] text-ink-muted">Est. Trucks</div>
                        <div className="font-mono text-base font-semibold tabular-nums text-ink">
                          {reading.estimatedTruckCount}
                        </div>
                      </div>
                      <div className="bg-surface border border-border-hairline rounded py-2 px-2">
                        <div className="text-[10px] text-ink-muted">Queue Length</div>
                        <div className="font-mono text-base font-semibold tabular-nums text-ink">
                          {reading.estimatedQueueKm.toFixed(1)} km
                        </div>
                      </div>
                      <div className="bg-surface border border-border-hairline rounded py-2 px-2">
                        <div className="text-[10px] text-ink-muted">Est. Wait</div>
                        <div className="font-mono text-base font-semibold tabular-nums text-ink">
                          {reading.estimatedWaitHrs.toFixed(1)} h
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-ink-muted leading-snug">
                      {reading.summary}
                      {reading.visibilityNote ? ` (${reading.visibilityNote})` : ''}
                    </p>
                  </div>
                ) : (
                  <div className="p-3 bg-canvas border border-dashed border-border-hairline rounded-md text-xs text-ink-muted">
                    No camera snapshot or spotter report logged yet for this lane.
                  </div>
                )}

                {/* Companion live Google Maps approach-delay estimate */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-ink-muted pt-0.5">
                  {traffic && mapsEst ? (
                    <>
                      <span>
                        Maps approach: <strong className="text-ink">+{traffic.approachDelayMins}m</strong> delay
                      </span>
                      <span>
                        Est. ~{mapsEst.estimatedQueueKm.toFixed(1)} km (~{mapsEst.estimatedTrucks} rigs)
                      </span>
                    </>
                  ) : (
                    <span className="text-ink-subtle">
                      Maps approach estimate: sync Live Traffic above to populate
                    </span>
                  )}
                </div>

                {/* Inline manual spotter report form */}
                {isReporting && canLogActions && (
                  <div className="p-3 bg-canvas border border-border-hairline rounded-md space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <label className="block">
                        <span className="block text-[10px] text-ink-muted mb-1">Trucks</span>
                        <input
                          type="number"
                          min={0}
                          value={reportTrucks}
                          onChange={(e) => setReportTrucks(e.target.value)}
                          className="w-full px-2 py-1.5 font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[10px] text-ink-muted mb-1">Queue (km)</span>
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          value={reportKm}
                          onChange={(e) => setReportKm(e.target.value)}
                          className="w-full px-2 py-1.5 font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[10px] text-ink-muted mb-1">Wait (hrs)</span>
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={reportWaitHrs}
                          onChange={(e) => setReportWaitHrs(e.target.value)}
                          className="w-full px-2 py-1.5 font-mono tabular-nums bg-surface border border-border-hairline rounded text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[10px] text-ink-muted mb-1">Lane Status</span>
                        <select
                          value={reportStatus}
                          onChange={(e) => setReportStatus(e.target.value as QueueLaneStatus)}
                          className="w-full px-2 py-1.5 bg-surface border border-border-hairline rounded text-ink"
                        >
                          <option value="CLEAR">Clear</option>
                          <option value="MOVING_SLOW">Slow</option>
                          <option value="CONGESTED">Congested</option>
                          <option value="GRIDLOCK">Gridlock</option>
                          <option value="OBSCURED">Obscured</option>
                        </select>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={reportNote}
                      onChange={(e) => setReportNote(e.target.value)}
                      maxLength={180}
                      placeholder="Source / note (e.g. Driver WhatsApp photo at N1 weighbridge turnoff)"
                      className="w-full px-2.5 py-1.5 text-xs bg-surface border border-border-hairline rounded text-ink"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReportCameraId(null)}
                        className="px-2.5 py-1 text-xs text-ink-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingReport}
                        onClick={() => handleSaveSpotterReport(cam)}
                        className="px-3 py-1 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded transition-colors"
                      >
                        {savingReport ? 'Saving…' : 'Save Report'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border-hairline">
                <input
                  ref={(el) => {
                    fileInputRefs.current[cam.id] = el;
                  }}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleSnapshotUpload(cam, file);
                  }}
                />

                <button
                  type="button"
                  disabled={!isConfigured || isBusy}
                  onClick={() => handleFetchServerFeed(cam)}
                  title={
                    isConfigured
                      ? `Fetch & analyze latest snapshot from ${cam.envVarName}`
                      : `Set ${cam.envVarName} in server secrets to enable live polling`
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink border border-border-hairline hover:bg-canvas disabled:opacity-45 disabled:cursor-not-allowed rounded transition-colors whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                  <span>{isBusy ? 'Analyzing…' : 'Fetch Feed'}</span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRefs.current[cam.id]?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-brand bg-brand-soft/60 hover:bg-brand-soft border border-brand/25 disabled:opacity-50 rounded transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Analyze Snapshot</span>
                </button>

                {canLogActions && (
                  <button
                    type="button"
                    onClick={() =>
                      setReportCameraId((prev) => (prev === cam.id ? null : cam.id))
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline hover:bg-canvas rounded transition-colors whitespace-nowrap"
                  >
                    <ClipboardPlus className="w-3.5 h-3.5" />
                    <span>Log Report</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
