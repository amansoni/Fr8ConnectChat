import { useRef, useState, type ChangeEvent } from 'react';
import { Upload, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type {
  ActionLogRecord,
  CardAudience,
  DocumentType,
  DriverRecord,
  ExtractedDocumentRecord,
  ExtractedField,
  GeneratedWhatsAppCard,
  TripRecord,
  VehicleRecord,
} from '../../shared/types.ts';
import { WhatsAppCardPreview } from './WhatsAppCardPreview.tsx';
import {
  appendActionLog,
  saveDocumentRecord,
  updateDocumentRecord,
} from '../lib/fleetStore.ts';

interface DocumentIntakeViewProps {
  ownerId: string;
  trips: TripRecord[];
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  documents: ExtractedDocumentRecord[];
  selectedDocId?: string | null;
  onDocumentsChanged: (next: ExtractedDocumentRecord[]) => void;
  onLogAppended: (log: ActionLogRecord) => void;
}

async function compressImageToBase64(file: File): Promise<{
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewUrl: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read uploaded photo.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image file.'));
      img.onload = () => {
        const maxDim = 1400;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ base64: dataUrl, mimeType: 'image/jpeg', previewUrl: dataUrl });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        resolve({ base64: compressed, mimeType: 'image/jpeg', previewUrl: compressed });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function DocumentIntakeView({
  ownerId,
  trips,
  vehicles,
  drivers,
  documents,
  selectedDocId,
  onDocumentsChanged,
  onLogAppended,
}: DocumentIntakeViewProps) {
  const [activeDocId, setActiveDocId] = useState<string>(
    selectedDocId && documents.some((d) => d.id === selectedDocId)
      ? selectedDocId
      : documents[0]?.id ?? ''
  );
  const [uploadTripId, setUploadTripId] = useState<string>(trips[0]?.id ?? '');
  const [uploadDocType, setUploadDocType] = useState<DocumentType>('DIESEL_DOCKET');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [tapping, setTapping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeDoc =
    documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null;

  const [editableFields, setEditableFields] = useState<ExtractedField[]>(
    activeDoc?.extractedFields ?? []
  );

  const selectDoc = (docRec: ExtractedDocumentRecord) => {
    setActiveDocId(docRec.id);
    setEditableFields(docRec.extractedFields);
    setPreviewUrl(null);
    setErrorMsg(null);
    setActionNotice(null);
  };

  // Sync editableFields when switching documents externally
  const currentFields =
    activeDoc && editableFields.length > 0 && editableFields[0]?.key === activeDoc.extractedFields[0]?.key
      ? editableFields
      : activeDoc?.extractedFields ?? [];

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setActionNotice(null);

    const trip = trips.find((t) => t.id === uploadTripId) ?? trips[0];
    if (!trip) {
      setErrorMsg('Load or create a trip before uploading driver photos.');
      return;
    }
    const vehicle = vehicles.find((v) => v.id === trip.vehicleId);
    const driver = drivers.find((d) => d.id === trip.driverId);

    setExtracting(true);
    try {
      const { base64, mimeType, previewUrl: url } = await compressImageToBase64(file);
      setPreviewUrl(url);

      const newDocId = `doc-${Date.now()}`;
      const res = await fetch('/api/documents/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docId: newDocId,
          docType: uploadDocType,
          tripId: trip.id,
          tripRef: trip.tripRef,
          vehicleReg: vehicle?.registration ?? 'UNKNOWN',
          driverName: driver?.fullName ?? 'Assigned Driver',
          driverPhone: driver?.whatsappNumber ?? '+27820001000',
          imageBase64: base64,
          mimeType,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Extraction failed (${res.status})`);
      }

      const record: ExtractedDocumentRecord = {
        id: data.docId,
        ownerId,
        tripId: data.tripId,
        tripRef: data.tripRef,
        driverName: data.driverName,
        driverPhone: data.driverPhone,
        vehicleReg: data.vehicleReg,
        docType: data.docType,
        qualityFlags: data.qualityFlags,
        extractedFields: data.extractedFields,
        anomalies: data.anomalies,
        overallConfidence: data.overallConfidence,
        lowestConfidence: data.lowestConfidence,
        billingStage: data.billingStage,
        version: data.version,
        driverCard: data.driverCard,
        dispatcherCard: data.dispatcherCard,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };

      await saveDocumentRecord(record);

      const logEntry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType: 'DOCUMENT_EXTRACTED',
        sourceEntityId: record.id,
        summary: `${record.docType.replace('_', ' ')} extracted for ${record.tripRef} · Avg ${Math.round(record.overallConfidence * 100)}% confidence`,
        payload: {
          action_type: 'DOCUMENT_EXTRACTED',
          docId: record.id,
          tripRef: record.tripRef,
          overallConfidence: record.overallConfidence,
          lowestConfidence: record.lowestConfidence,
          qualityFlags: record.qualityFlags,
          driverCard: record.driverCard.message,
        },
        createdAt: new Date().toISOString(),
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);

      onDocumentsChanged([record, ...documents]);
      setActiveDocId(record.id);
      setEditableFields(record.extractedFields);
      setActionNotice(
        'Extracted successfully. Review confidence scores and tap the WhatsApp card below.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to extract document.');
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFieldEdit = (idx: number, newValue: string) => {
    const base = currentFields.map((f, i) =>
      i === idx
        ? {
            ...f,
            value: newValue,
            confidence: newValue.trim() ? Math.max(f.confidence, 0.95) : 0.2,
            needsReview: !newValue.trim(),
          }
        : f
    );
    setEditableFields(base);
  };

  const handleRebuildCards = async () => {
    if (!activeDoc) return;
    setRebuilding(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const nextVersion = activeDoc.version + 1;
      const res = await fetch('/api/whatsapp/card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docId: activeDoc.id,
          tripRef: activeDoc.tripRef,
          vehicleReg: activeDoc.vehicleReg,
          driverName: activeDoc.driverName,
          driverPhone: activeDoc.driverPhone,
          docType: activeDoc.docType,
          qualityFlags: activeDoc.qualityFlags,
          version: nextVersion,
          driverConfirmedAt: activeDoc.driverConfirmedAt,
          extractedFields: currentFields,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not rebuild WhatsApp cards.');

      const nowIso = new Date().toISOString();
      const patch = {
        extractedFields: currentFields,
        anomalies: data.anomalies,
        overallConfidence: data.overallConfidence,
        lowestConfidence: data.lowestConfidence,
        version: nextVersion,
        driverCard: data.driverCard,
        dispatcherCard: data.dispatcherCard,
        updatedAt: nowIso,
      };
      await updateDocumentRecord(activeDoc.id, patch);
      const updatedDoc: ExtractedDocumentRecord = { ...activeDoc, ...patch };
      onDocumentsChanged(documents.map((d) => (d.id === activeDoc.id ? updatedDoc : d)));

      const logEntry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType: 'WHATSAPP_CARD_GENERATED',
        sourceEntityId: activeDoc.id,
        summary: `Rebuilt Driver & Dispatcher v${nextVersion} WhatsApp cards for ${activeDoc.tripRef}`,
        payload: {
          action_type: 'WHATSAPP_CARD_GENERATED',
          docId: activeDoc.id,
          version: nextVersion,
          driverCard: data.driverCard.message,
          dispatcherCard: data.dispatcherCard.message,
        },
        createdAt: nowIso,
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setActionNotice(`Cards regenerated (v${nextVersion}) with updated manual values.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to regenerate cards.');
    } finally {
      setRebuilding(false);
    }
  };

  const handleSaveCustomizedTemplate = async (
    audience: CardAudience,
    nextCard: GeneratedWhatsAppCard
  ) => {
    if (!activeDoc) return;
    setSavingTemplate(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const nowIso = new Date().toISOString();
      const patch: Partial<ExtractedDocumentRecord> = {
        ...(audience === 'DRIVER' ? { driverCard: nextCard } : { dispatcherCard: nextCard }),
        updatedAt: nowIso,
      };
      await updateDocumentRecord(activeDoc.id, patch);
      const updatedDoc: ExtractedDocumentRecord = { ...activeDoc, ...patch };
      onDocumentsChanged(documents.map((d) => (d.id === activeDoc.id ? updatedDoc : d)));

      const logEntry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType: 'WHATSAPP_CARD_GENERATED',
        sourceEntityId: activeDoc.id,
        summary: `Saved customized ${audience} WhatsApp template for ${activeDoc.tripRef} (v${activeDoc.version})`,
        payload: {
          action_type: 'WHATSAPP_CARD_GENERATED',
          customized: true,
          audience,
          docId: activeDoc.id,
          version: activeDoc.version,
          message: nextCard.message,
        },
        createdAt: nowIso,
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setActionNotice(`Custom ${audience.toLowerCase()} WhatsApp template saved for ${activeDoc.tripRef}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save customized template.');
      throw err;
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleCardButtonTap = async (
    buttonId: string,
    audience: CardAudience,
    title: string
  ) => {
    if (!activeDoc) return;
    setTapping(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/whatsapp/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buttonId,
          currentStage: activeDoc.billingStage,
          currentVersion: activeDoc.version,
          note: `${audience} tapped "${title}"`,
          document: {
            docId: activeDoc.id,
            tripRef: activeDoc.tripRef,
            vehicleReg: activeDoc.vehicleReg,
            driverName: activeDoc.driverName,
            driverPhone: activeDoc.driverPhone,
            docType: activeDoc.docType,
            qualityFlags: activeDoc.qualityFlags,
            version: activeDoc.version,
            driverConfirmedAt: activeDoc.driverConfirmedAt,
            extractedFields: currentFields,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Callback rejected.');

      const patch: Partial<ExtractedDocumentRecord> = {
        extractedFields: currentFields,
        anomalies: data.anomalies,
        overallConfidence: data.overallConfidence,
        lowestConfidence: data.lowestConfidence,
        billingStage: data.billingStage,
        version: data.version,
        lastCallbackNote: data.lastCallbackNote,
        driverCard: data.driverCard,
        dispatcherCard: data.dispatcherCard,
        updatedAt: data.updatedAt,
        ...(data.driverConfirmedAt ? { driverConfirmedAt: data.driverConfirmedAt } : {}),
        ...(data.dispatcherApprovedAt
          ? { dispatcherApprovedAt: data.dispatcherApprovedAt }
          : {}),
      };

      await updateDocumentRecord(activeDoc.id, patch);
      const updatedDoc: ExtractedDocumentRecord = { ...activeDoc, ...patch };
      onDocumentsChanged(documents.map((d) => (d.id === activeDoc.id ? updatedDoc : d)));

      const logEntry: ActionLogRecord = {
        id: `log-${Date.now()}`,
        ownerId,
        actionType: data.action_type,
        sourceEntityId: activeDoc.id,
        summary: `${activeDoc.tripRef} · ${data.reason}`,
        payload: {
          action_type: data.action_type,
          callback: data.callback,
          billingStage: data.billingStage,
          version: data.version,
          nextCard:
            data.billingStage === 'DRIVER_CONFIRMED'
              ? data.dispatcherCard.message
              : data.driverCard.message,
        },
        createdAt: data.updatedAt,
      };
      await appendActionLog(logEntry);
      onLogAppended(logEntry);
      setActionNotice(data.reason);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process WhatsApp button tap.');
    } finally {
      setTapping(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-surface border border-border-hairline rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-2xl">
            <label className="block">
              <span className="block text-xs font-medium text-ink-muted mb-1">Trip &amp; Vehicle</span>
              <select
                value={uploadTripId}
                onChange={(e) => setUploadTripId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
              >
                {trips.length === 0 ? (
                  <option value="">No trips available</option>
                ) : (
                  trips.map((t) => {
                    const v = vehicles.find((veh) => veh.id === t.vehicleId);
                    return (
                      <option key={t.id} value={t.id}>
                        {t.tripRef} · {v?.registration ?? t.vehicleId} ({t.borderPost})
                      </option>
                    );
                  })
                )}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-ink-muted mb-1">Document Type</span>
              <select
                value={uploadDocType}
                onChange={(e) => setUploadDocType(e.target.value as DocumentType)}
                className="w-full px-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
              >
                <option value="DIESEL_DOCKET">Diesel Docket (Thermal Slip)</option>
                <option value="WEIGHBRIDGE_SLIP">Weighbridge Mass Slip</option>
                <option value="POD">Proof of Delivery (POD)</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={extracting || trips.length === 0}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>{extracting ? 'Extracting with Gemini…' : 'Upload Driver Photo'}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-critical flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {documents.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {documents.map((d) => {
            const selected = activeDoc?.id === d.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => selectDoc(d)}
                className={`px-3 py-2 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 text-left ${
                  selected
                    ? 'bg-brand text-white border-brand'
                    : 'bg-surface text-ink border-border-hairline hover:bg-surface-muted'
                }`}
              >
                <span className="font-medium">{d.docType.replace('_', ' ')}</span>
                <span className={selected ? 'text-white/80 ml-1.5 font-mono' : 'text-ink-muted ml-1.5 font-mono'}>
                  {d.tripRef} · v{d.version}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {extracting ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 bg-surface border border-border-hairline rounded-lg p-5 space-y-3">
            <div className="h-5 w-48 bg-surface-muted rounded animate-pulse" />
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-surface-muted rounded animate-pulse" />
            ))}
          </div>
          <div className="xl:col-span-5 bg-surface border border-border-hairline rounded-lg p-5 space-y-3">
            <div className="h-8 bg-surface-muted rounded animate-pulse" />
            <div className="h-64 bg-surface-muted rounded animate-pulse" />
          </div>
        </div>
      ) : activeDoc ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 bg-surface border border-border-hairline rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-border-hairline flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {activeDoc.docType.replace('_', ' ')} · {activeDoc.tripRef}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  {activeDoc.vehicleReg} · {activeDoc.driverName} · Avg{' '}
                  <span className="font-mono tabular-nums font-medium text-ink">
                    {Math.round(activeDoc.overallConfidence * 100)}%
                  </span>{' '}
                  · Lowest{' '}
                  <span
                    className={`font-mono tabular-nums font-medium ${
                      activeDoc.lowestConfidence < 0.65
                        ? 'text-critical'
                        : activeDoc.lowestConfidence < 0.85
                          ? 'text-warning'
                          : 'text-nominal'
                    }`}
                  >
                    {Math.round(activeDoc.lowestConfidence * 100)}%
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={rebuilding || activeDoc.billingStage === 'DISPATCHER_APPROVED_BILLING'}
                onClick={handleRebuildCards}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink border border-border-hairline hover:bg-surface-muted disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
                <span>Rebuild WhatsApp Cards</span>
              </button>
            </div>

            {previewUrl && (
              <div className="p-4 border-b border-border-hairline bg-canvas flex justify-center">
                <img
                  src={previewUrl}
                  alt="Uploaded driver document photo"
                  referrerPolicy="no-referrer"
                  className="max-h-56 rounded border border-border-hairline object-contain bg-white"
                />
              </div>
            )}

            {activeDoc.qualityFlags.length > 0 && (
              <div className="px-5 py-2.5 border-b border-border-hairline bg-amber-50/60 text-xs text-amber-900">
                Image quality flags: <span className="font-mono">{activeDoc.qualityFlags.join(' · ')}</span>
              </div>
            )}

            {activeDoc.anomalies.length > 0 && (
              <div className="px-5 py-3 border-b border-border-hairline divide-y divide-border-hairline bg-red-50/40">
                {activeDoc.anomalies.map((a) => (
                  <div key={a.code} className="py-1.5 first:pt-0 last:pb-0 text-xs flex items-start gap-2">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        a.severity === 'CRITICAL' ? 'text-critical' : 'text-warning'
                      }`}
                    />
                    <span className="text-ink">
                      <strong className="font-mono font-medium mr-1.5">{a.severity}</strong>
                      {a.message}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-border-hairline">
              {currentFields.map((field, idx) => {
                const pct = Math.round(field.confidence * 100);
                const locked = activeDoc.billingStage === 'DISPATCHER_APPROVED_BILLING';
                return (
                  <div
                    key={field.key}
                    className="px-5 py-3 grid grid-cols-12 gap-3 items-center hover:bg-canvas/50"
                  >
                    <div className="col-span-4">
                      <div className="text-xs font-medium text-ink">
                        {field.label}
                        {field.unit ? (
                          <span className="text-ink-subtle font-normal ml-1">({field.unit})</span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-surface-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              field.confidence < 0.65
                                ? 'bg-critical'
                                : field.confidence < 0.85
                                  ? 'bg-warning'
                                  : 'bg-nominal'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                          {pct}%
                        </span>
                      </div>
                    </div>

                    <div className="col-span-6">
                      <input
                        type="text"
                        value={field.value}
                        disabled={locked}
                        onChange={(e) => handleFieldEdit(idx, e.target.value)}
                        className="w-full px-2.5 py-1.5 text-[13px] font-mono bg-surface border border-border-hairline rounded text-ink disabled:bg-canvas disabled:text-ink-muted"
                      />
                    </div>

                    <div className="col-span-2 text-right text-[11px] font-medium whitespace-nowrap">
                      {field.confidence >= 0.85 ? (
                        <span className="text-nominal inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Clear
                        </span>
                      ) : field.confidence >= 0.65 ? (
                        <span className="text-warning">Check</span>
                      ) : (
                        <span className="text-critical">Low</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="xl:col-span-5">
            <WhatsAppCardPreview
              driverCard={activeDoc.driverCard}
              dispatcherCard={activeDoc.dispatcherCard}
              billingStage={activeDoc.billingStage}
              doc={activeDoc}
              onButtonTap={handleCardButtonTap}
              tapping={tapping}
              savingTemplate={savingTemplate}
              onSaveTemplate={handleSaveCustomizedTemplate}
              onResetAuto={handleRebuildCards}
              lastActionNotice={actionNotice}
            />
          </div>
        </div>
      ) : (
        <div className="bg-surface border border-border-hairline rounded-lg p-10 text-center">
          <h3 className="text-base font-semibold text-ink">Upload a driver slip to start</h3>
          <p className="mt-1.5 text-sm text-ink-muted">
            Select a trip above and upload a POD, weighbridge slip, or diesel docket photo to generate confidence-scored Driver and Dispatcher WhatsApp 1-tap cards.
          </p>
        </div>
      )}
    </div>
  );
}
