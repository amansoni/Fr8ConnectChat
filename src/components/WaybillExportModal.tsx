import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  FileText,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  BORDER_POST_COORDS,
  type ActionLogRecord,
  type BorderPost,
  type BursStatus,
  type DriverRecord,
  type ExtractedDocumentRecord,
  type TripRecord,
  type VehicleRecord,
} from '../../shared/types.ts';
import { evaluatePreClearance } from '../lib/compliance.ts';
import { appendActionLog } from '../lib/fleetStore.ts';
import {
  SADC_CRITERIA_META,
  buildInitialWaybillData,
  extractWeighbridgeWeights,
  generateWaybillPdf,
  getAttachedDocsForTrip,
  loadWaybillDefaults,
  saveWaybillDefaults,
  type SadcOriginCriterion,
  type TripOverrideFields,
  type WaybillCurrency,
  type WaybillFormData,
  type WaybillLineItem,
} from '../lib/waybillPdf.ts';

export interface WaybillModalState {
  tripId: string;
  overrides?: TripOverrideFields;
}

interface WaybillExportModalProps {
  ownerId: string;
  modal: WaybillModalState;
  trips: TripRecord[];
  vehicles: VehicleRecord[];
  drivers: DriverRecord[];
  documents: ExtractedDocumentRecord[];
  canLogActions?: boolean;
  onClose: () => void;
  onLogAppended: (log: ActionLogRecord) => void;
}

type ModalSection = 'PARTIES' | 'CUSTOMS' | 'CARGO' | 'PREVIEW';

const INCOTERMS_OPTIONS = [
  'DAP — Delivered At Place',
  'DDP — Delivered Duty Paid',
  'EXW — Ex Works',
  'FCA — Free Carrier',
  'CIP — Carriage and Insurance Paid',
  'CIF — Cost, Insurance and Freight',
  'DAT — Delivered At Terminal',
];

const SADC_COUNTRIES = [
  'South Africa',
  'Botswana',
  'Zimbabwe',
  'Zambia',
  'Mozambique',
  'Namibia',
  'DR Congo',
  'Malawi',
  'Tanzania',
  'Angola',
  'Lesotho',
  'Eswatini',
];

export function WaybillExportModal({
  ownerId,
  modal,
  trips,
  vehicles,
  drivers,
  documents,
  canLogActions = true,
  onClose,
  onLogAppended,
}: WaybillExportModalProps) {
  const initialTrip = trips.find((t) => t.id === modal.tripId) ?? trips[0];
  const [section, setSection] = useState<ModalSection>('CUSTOMS');
  const [form, setForm] = useState<WaybillFormData>(() =>
    buildInitialWaybillData(
      initialTrip,
      documents,
      loadWaybillDefaults(),
      modal.tripId === initialTrip?.id ? modal.overrides : undefined
    )
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [savedDefaultsFlash, setSavedDefaultsFlash] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedTrip = trips.find((t) => t.id === form.tripId) ?? initialTrip;
  const vehicle = vehicles.find((v) => v.id === selectedTrip?.vehicleId);
  const driver = drivers.find((d) => d.id === selectedTrip?.driverId);

  const gateCheck = useMemo(() => {
    if (!selectedTrip) return { cleared: false, missingItems: ['No trip selected'] };
    return evaluatePreClearance(
      {
        ...selectedTrip,
        borderPost: form.borderPost,
        bursStatus: form.bursStatus,
        bursReference: form.bursReference,
        sad500Ref: form.sad500Ref,
        rfmRef: form.rfmRef,
        sadcOriginCertRef: form.sadcOriginCertRef,
      },
      vehicle,
      driver
    );
  }, [selectedTrip, vehicle, driver, form]);

  const attachedDocs = useMemo(
    () => (selectedTrip ? getAttachedDocsForTrip(selectedTrip.id, documents) : { hasPod: false, hasWeighbridge: false, hasDieselDocket: false, count: 0 }),
    [selectedTrip, documents]
  );

  const weighbridgeHint = useMemo(
    () => (selectedTrip ? extractWeighbridgeWeights(selectedTrip.id, documents) : null),
    [selectedTrip, documents]
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!selectedTrip) return null;

  const handleTripChange = (nextTripId: string) => {
    const nextTrip = trips.find((t) => t.id === nextTripId);
    if (!nextTrip) return;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setForm(buildInitialWaybillData(nextTrip, documents, loadWaybillDefaults()));
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleSaveDefaults = () => {
    saveWaybillDefaults({
      carrierName: form.carrierName.trim(),
      carrierAddress: form.carrierAddress.trim(),
      carrierTaxRef: form.carrierTaxRef.trim(),
      consignorCompany: form.consignor.company.trim(),
      consignorAddress: form.consignor.address.trim(),
      consignorContact: form.consignor.contact.trim(),
      consignorTaxRef: form.consignor.taxRef.trim(),
      clearingAgent: form.clearingAgent.trim(),
      sadcIssuingAuthority: form.sadcIssuingAuthority.trim(),
    });
    setSavedDefaultsFlash(true);
    window.setTimeout(() => setSavedDefaultsFlash(false), 1800);
  };

  const handleApplyWeighbridge = () => {
    if (!weighbridgeHint) return;
    setForm((prev) => ({
      ...prev,
      lineItems: prev.lineItems.map((item, idx) =>
        idx === 0
          ? {
              ...item,
              grossWeightKg: weighbridgeHint.grossKg || item.grossWeightKg,
              netWeightKg: weighbridgeHint.netKg || item.netWeightKg,
            }
          : item
      ),
    }));
  };

  const updateLineItem = (id: string, patch: Partial<WaybillLineItem>) => {
    setForm((prev) => ({
      ...prev,
      lineItems: prev.lineItems.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const addLineItem = () => {
    setForm((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        {
          id: `item-${Date.now()}`,
          hsCode: '',
          description: '',
          packaging: 'Pallets',
          quantity: 1,
          grossWeightKg: 0,
          netWeightKg: 0,
          declaredValue: 0,
        },
      ],
    }));
  };

  const removeLineItem = (id: string) => {
    setForm((prev) => ({
      ...prev,
      lineItems: prev.lineItems.length > 1 ? prev.lineItems.filter((i) => i.id !== id) : prev.lineItems,
    }));
  };

  const buildPreview = () => {
    setErrorMsg(null);
    try {
      const { doc } = generateWaybillPdf(form, {
        trip: selectedTrip,
        vehicle,
        driver,
        documents,
      });
      const blob = doc.output('blob');
      const nextUrl = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setSection('PREVIEW');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate PDF preview.');
    }
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { doc, filename } = generateWaybillPdf(form, {
        trip: selectedTrip,
        vehicle,
        driver,
        documents,
      });
      doc.save(filename);

      if (canLogActions && ownerId) {
        const totalGross = form.lineItems.reduce((s, i) => s + (Number(i.grossWeightKg) || 0), 0);
        const totalVal = form.lineItems.reduce((s, i) => s + (Number(i.declaredValue) || 0), 0);
        const hasCoo = Boolean(form.sadcOriginCertRef.trim()) && form.sadcCriterion !== 'NON_PREF';

        const logEntry: ActionLogRecord = {
          id: `log-wb-${Date.now()}`,
          ownerId,
          actionType: 'WAYBILL_EXPORTED',
          sourceEntityId: selectedTrip.id,
          summary: `Exported waybill PDF ${form.waybillNo} for ${form.tripRef} via ${form.borderPost}${hasCoo ? ` (SADC CoO ${form.sadcOriginCertRef})` : ''}`,
          payload: {
            filename,
            waybillNo: form.waybillNo,
            tripRef: form.tripRef,
            borderPost: form.borderPost,
            bursReference: form.bursReference,
            sad500Ref: form.sad500Ref,
            rfmRef: form.rfmRef,
            sadcOriginCertRef: form.sadcOriginCertRef,
            sadcCriterion: form.sadcCriterion,
            gateCleared: gateCheck.cleared,
            lineItemCount: form.lineItems.length,
            totalGrossWeightKg: totalGross,
            declaredValue: totalVal,
            currency: form.currency,
          },
          createdAt: new Date().toISOString(),
        };
        await appendActionLog(logEntry);
        onLogAppended(logEntry);
      }

      setStatusMsg(`Downloaded ${filename}${canLogActions ? ' and logged to Action Log.' : '.'}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to export waybill PDF.');
    } finally {
      setExporting(false);
    }
  };

  const totalGrossKg = form.lineItems.reduce((s, i) => s + (Number(i.grossWeightKg) || 0), 0);
  const totalNetKg = form.lineItems.reduce((s, i) => s + (Number(i.netWeightKg) || 0), 0);
  const totalValue = form.lineItems.reduce((s, i) => s + (Number(i.declaredValue) || 0), 0);
  const hasCoo = Boolean(form.sadcOriginCertRef.trim()) && form.sadcCriterion !== 'NON_PREF';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Transport Waybill PDF"
    >
      <div className="bg-surface border border-border-hairline rounded-lg shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border-hairline flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand shrink-0" />
              <h2 className="text-base font-semibold text-ink truncate">
                Export Transport Waybill PDF
              </h2>
            </div>
            <p className="text-xs text-ink-muted mt-0.5">
              A4 SADC road consignment note with customs references, SAD500, RFM, and Certificate of Origin declaration
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              value={form.tripId}
              onChange={(e) => handleTripChange(e.target.value)}
              aria-label="Select trip for waybill"
              className="px-2.5 py-1.5 text-xs font-medium bg-canvas border border-border-hairline rounded text-ink max-w-[230px]"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tripRef} · {t.origin.split(' ')[0]} → {t.destination.split(' ')[0]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close waybill modal"
              className="p-1.5 text-ink-muted hover:text-ink hover:bg-canvas rounded transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Readiness Bar */}
        <div className="px-5 py-2.5 bg-canvas border-b border-border-hairline flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-4">
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                gateCheck.cleared ? 'text-nominal' : 'text-critical'
              }`}
            >
              {gateCheck.cleared ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              {gateCheck.cleared
                ? 'Gate Cleared'
                : `Gate Hold (${gateCheck.missingItems.length} missing)`}
            </span>
            <span className={hasCoo ? 'text-brand font-medium' : 'text-ink-muted'}>
              SADC CoO: {hasCoo ? form.sadcOriginCertRef : 'Non-preferential (MFN)'}
            </span>
            <span className="text-ink-muted font-mono">
              Linked slips: {attachedDocs.count}
              {attachedDocs.hasWeighbridge ? ' (Weighbridge)' : ''}
              {attachedDocs.hasPod ? ' (POD)' : ''}
            </span>
          </div>
          <span className="font-mono text-ink-subtle tabular-nums">
            {form.waybillNo}
          </span>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 border-b border-border-hairline flex items-center gap-1 overflow-x-auto shrink-0">
          {(
            [
              ['CUSTOMS', '1. Customs & SADC Origin'],
              ['PARTIES', '2. Carrier & Parties'],
              ['CARGO', '3. Cargo Manifest'],
              ['PREVIEW', '4. Preview PDF'],
            ] as Array<[ModalSection, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'PREVIEW') buildPreview();
                else setSection(id);
              }}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                section === id
                  ? 'border-brand text-brand'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded text-xs text-critical">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs text-nominal font-medium">
              {statusMsg}
            </div>
          )}

          {section === 'CUSTOMS' && (
            <div className="space-y-5">
              {/* Customs References */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted mb-3">
                  Customs &amp; Border Clearance References
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Border Post</span>
                    <select
                      value={form.borderPost}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, borderPost: e.target.value as BorderPost }))
                      }
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    >
                      {(Object.keys(BORDER_POST_COORDS) as BorderPost[]).map((bp) => (
                        <option key={bp} value={bp}>
                          {BORDER_POST_COORDS[bp].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">BURS / Gate Status</span>
                    <select
                      value={form.bursStatus}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, bursStatus: e.target.value as BursStatus }))
                      }
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    >
                      <option value="PENDING">PENDING</option>
                      <option value="PROCEED_TO_BORDER">PROCEED TO BORDER</option>
                      <option value="HOLD">HOLD</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Port Entry Code</span>
                    <input
                      type="text"
                      value={form.portEntryCode}
                      onChange={(e) => setForm((p) => ({ ...p, portEntryCode: e.target.value }))}
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">BURS Reference</span>
                    <input
                      type="text"
                      value={form.bursReference}
                      onChange={(e) => setForm((p) => ({ ...p, bursReference: e.target.value }))}
                      placeholder="BURS-MD-2026-XXXXX"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">SARS SAD500 No.</span>
                    <input
                      type="text"
                      value={form.sad500Ref}
                      onChange={(e) => setForm((p) => ({ ...p, sad500Ref: e.target.value }))}
                      placeholder="SAD500-JNB-XXXXX"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Road Freight Manifest (RFM)</span>
                    <input
                      type="text"
                      value={form.rfmRef}
                      onChange={(e) => setForm((p) => ({ ...p, rfmRef: e.target.value }))}
                      placeholder="RFM-XXXXX"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Licensed Clearing Agent / Broker</span>
                    <input
                      type="text"
                      value={form.clearingAgent}
                      onChange={(e) => setForm((p) => ({ ...p, clearingAgent: e.target.value }))}
                      placeholder="Agent name & branch"
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Commercial Invoice Ref</span>
                    <input
                      type="text"
                      value={form.sadcInvoiceRef}
                      onChange={(e) => setForm((p) => ({ ...p, sadcInvoiceRef: e.target.value }))}
                      placeholder="INV-2026-001"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>
                </div>
              </div>

              {/* SADC Certificate of Origin Block */}
              <div className="p-4 bg-brand-soft/40 border border-brand/25 rounded-md space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-brand">
                      SADC Certificate of Origin (Annex I)
                    </h3>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      Rendered as a dedicated preferential origin section on the exported waybill PDF
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted">
                    {hasCoo ? 'Preferential Tariff Claimed' : 'MFN / No CoO'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Certificate Ref No.</span>
                    <input
                      type="text"
                      value={form.sadcOriginCertRef}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm((p) => ({
                          ...p,
                          sadcOriginCertRef: val,
                          sadcCriterion: val.trim() && p.sadcCriterion === 'NON_PREF' ? 'CTH' : p.sadcCriterion,
                        }));
                      }}
                      placeholder="SADC-CO-XXXXX"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Exporting Country</span>
                    <select
                      value={form.sadcOriginCountry}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, sadcOriginCountry: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    >
                      {SADC_COUNTRIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Destination Country</span>
                    <select
                      value={form.sadcDestCountry}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, sadcDestCountry: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    >
                      {SADC_COUNTRIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Origin Criterion</span>
                    <select
                      value={form.sadcCriterion}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, sadcCriterion: e.target.value as SadcOriginCriterion }))
                      }
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    >
                      {(Object.keys(SADC_CRITERIA_META) as SadcOriginCriterion[]).map((key) => (
                        <option key={key} value={key}>
                          {SADC_CRITERIA_META[key].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Cert. Issue Date</span>
                    <input
                      type="date"
                      value={form.sadcIssueDate}
                      onChange={(e) => setForm((p) => ({ ...p, sadcIssueDate: e.target.value }))}
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block sm:col-span-3">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Issuing Authority</span>
                    <input
                      type="text"
                      value={form.sadcIssuingAuthority}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, sadcIssuingAuthority: e.target.value }))
                      }
                      placeholder="e.g., SARS / BURS / ZIMRA Authorized Issuing Office"
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>

                  <label className="block sm:col-span-3">
                    <span className="block text-xs font-medium text-ink-muted mb-1">Exporter Origin Declaration</span>
                    <textarea
                      rows={2}
                      value={form.sadcExporterDeclaration}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, sadcExporterDeclaration: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink leading-relaxed"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {section === 'PARTIES' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <label className="block">
                  <span className="block text-xs font-medium text-ink-muted mb-1">Waybill No.</span>
                  <input
                    type="text"
                    value={form.waybillNo}
                    onChange={(e) => setForm((p) => ({ ...p, waybillNo: e.target.value }))}
                    className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-ink-muted mb-1">Issue Date</span>
                  <input
                    type="date"
                    value={form.issueDate}
                    onChange={(e) => setForm((p) => ({ ...p, issueDate: e.target.value }))}
                    className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-ink-muted mb-1">Incoterms</span>
                  <select
                    value={form.incoterms}
                    onChange={(e) => setForm((p) => ({ ...p, incoterms: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                  >
                    {INCOTERMS_OPTIONS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-ink-muted mb-1">Currency</span>
                  <select
                    value={form.currency}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, currency: e.target.value as WaybillCurrency }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                  >
                    <option value="ZAR">ZAR (South African Rand)</option>
                    <option value="USD">USD (US Dollar)</option>
                    <option value="BWP">BWP (Botswana Pula)</option>
                  </select>
                </label>
              </div>

              <div className="p-4 border border-border-hairline rounded-md space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Carrier &amp; Rig Details
                  </h3>
                  <button
                    type="button"
                    onClick={handleSaveDefaults}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
                  >
                    {savedDefaultsFlash ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{savedDefaultsFlash ? 'Saved Defaults' : 'Save as Defaults'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <label className="block">
                    <span className="block text-xs text-ink-muted mb-1">Carrier Company Name</span>
                    <input
                      type="text"
                      value={form.carrierName}
                      onChange={(e) => setForm((p) => ({ ...p, carrierName: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-ink-muted mb-1">Carrier Address</span>
                    <input
                      type="text"
                      value={form.carrierAddress}
                      onChange={(e) => setForm((p) => ({ ...p, carrierAddress: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-ink-muted mb-1">Carrier VAT / Op. Reg</span>
                    <input
                      type="text"
                      value={form.carrierTaxRef}
                      onChange={(e) => setForm((p) => ({ ...p, carrierTaxRef: e.target.value }))}
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-ink-muted mb-1">Horse Reg (from Fleet)</span>
                    <input
                      type="text"
                      readOnly
                      value={vehicle ? `${vehicle.registration} · ${vehicle.makeModel}` : '—'}
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-canvas text-ink-muted"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-ink-muted mb-1">Trailer Registration</span>
                    <input
                      type="text"
                      value={form.trailerReg}
                      onChange={(e) => setForm((p) => ({ ...p, trailerReg: e.target.value }))}
                      placeholder="e.g., TRL 442 GP"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-ink-muted mb-1">Customs Seal No.</span>
                    <input
                      type="text"
                      value={form.sealNo}
                      onChange={(e) => setForm((p) => ({ ...p, sealNo: e.target.value }))}
                      placeholder="e.g., SL-884102"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 border border-border-hairline rounded-md space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Consignor / Shipper
                  </h3>
                  <input
                    type="text"
                    value={form.consignor.company}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, consignor: { ...p.consignor, company: e.target.value } }))
                    }
                    placeholder="Company name"
                    className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                  />
                  <input
                    type="text"
                    value={form.consignor.address}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, consignor: { ...p.consignor, address: e.target.value } }))
                    }
                    placeholder="Street address, city"
                    className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={form.consignor.contact}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, consignor: { ...p.consignor, contact: e.target.value } }))
                      }
                      placeholder="Phone / contact"
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    />
                    <input
                      type="text"
                      value={form.consignor.taxRef}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, consignor: { ...p.consignor, taxRef: e.target.value } }))
                      }
                      placeholder="VAT / Exporter code"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </div>
                </div>

                <div className="p-4 border border-border-hairline rounded-md space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Consignee / Receiver
                  </h3>
                  <input
                    type="text"
                    value={form.consignee.company}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, consignee: { ...p.consignee, company: e.target.value } }))
                    }
                    placeholder="Company name"
                    className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                  />
                  <input
                    type="text"
                    value={form.consignee.address}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, consignee: { ...p.consignee, address: e.target.value } }))
                    }
                    placeholder="Street address, city"
                    className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={form.consignee.contact}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, consignee: { ...p.consignee, contact: e.target.value } }))
                      }
                      placeholder="Phone / contact"
                      className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink"
                    />
                    <input
                      type="text"
                      value={form.consignee.taxRef}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, consignee: { ...p.consignee, taxRef: e.target.value } }))
                      }
                      placeholder="VAT / Importer code"
                      className="w-full px-3 py-2 text-xs font-mono border border-border-hairline rounded bg-surface text-ink"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'CARGO' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Cargo Line Items ({form.lineItems.length})
                  </h3>
                  <p className="text-[11px] text-ink-subtle mt-0.5 font-mono tabular-nums">
                    Total Gross: {totalGrossKg.toLocaleString('en-ZA')} kg · Net: {totalNetKg.toLocaleString('en-ZA')} kg · Declared: {form.currency} {totalValue.toLocaleString('en-ZA', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {weighbridgeHint && (
                    <button
                      type="button"
                      onClick={handleApplyWeighbridge}
                      className="px-2.5 py-1.5 text-xs font-medium text-brand bg-brand-soft hover:bg-brand/15 rounded transition-colors whitespace-nowrap"
                    >
                      Use Weighbridge ({weighbridgeHint.grossKg.toLocaleString('en-ZA')} kg)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={addLineItem}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink border border-border-hairline hover:bg-canvas rounded transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Line</span>
                  </button>
                </div>
              </div>

              <div className="border border-border-hairline rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-canvas border-b border-border-hairline text-[11px] text-ink-muted font-medium">
                      <th className="py-2 px-2.5 w-24">HS Code</th>
                      <th className="py-2 px-2.5">Description</th>
                      <th className="py-2 px-2.5 w-24">Pkg</th>
                      <th className="py-2 px-2.5 w-16 text-right">Qty</th>
                      <th className="py-2 px-2.5 w-24 text-right">Gross (kg)</th>
                      <th className="py-2 px-2.5 w-24 text-right">Net (kg)</th>
                      <th className="py-2 px-2.5 w-28 text-right">Value ({form.currency})</th>
                      <th className="py-2 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-hairline text-xs">
                    {form.lineItems.map((item) => (
                      <tr key={item.id}>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={item.hsCode}
                            onChange={(e) => updateLineItem(item.id, { hsCode: e.target.value })}
                            placeholder="7210.49"
                            className="w-full px-2 py-1.5 font-mono border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => updateLineItem(item.id, { description: e.target.value })}
                            placeholder="Goods description"
                            className="w-full px-2 py-1.5 border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={item.packaging}
                            onChange={(e) => updateLineItem(item.id, { packaging: e.target.value })}
                            className="w-full px-2 py-1.5 border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={0}
                            value={item.quantity}
                            onChange={(e) =>
                              updateLineItem(item.id, { quantity: Number(e.target.value) || 0 })
                            }
                            className="w-full px-2 py-1.5 text-right font-mono tabular-nums border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={0}
                            value={item.grossWeightKg}
                            onChange={(e) =>
                              updateLineItem(item.id, { grossWeightKg: Number(e.target.value) || 0 })
                            }
                            className="w-full px-2 py-1.5 text-right font-mono tabular-nums border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={0}
                            value={item.netWeightKg}
                            onChange={(e) =>
                              updateLineItem(item.id, { netWeightKg: Number(e.target.value) || 0 })
                            }
                            className="w-full px-2 py-1.5 text-right font-mono tabular-nums border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={0}
                            value={item.declaredValue}
                            onChange={(e) =>
                              updateLineItem(item.id, { declaredValue: Number(e.target.value) || 0 })
                            }
                            className="w-full px-2 py-1.5 text-right font-mono tabular-nums border border-border-hairline rounded bg-surface text-ink"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            disabled={form.lineItems.length <= 1}
                            onClick={() => removeLineItem(item.id)}
                            aria-label="Remove line item"
                            className="p-1 text-ink-subtle hover:text-critical disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-6 text-xs text-ink">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.includeCommercialInvoice}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, includeCommercialInvoice: e.target.checked }))
                    }
                    className="rounded border-border-hairline"
                  />
                  <span>Mark Commercial Invoice attached</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.includePackingList}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, includePackingList: e.target.checked }))
                    }
                    className="rounded border-border-hairline"
                  />
                  <span>Mark Packing List attached</span>
                </label>
              </div>

              <label className="block">
                <span className="block text-xs font-medium text-ink-muted mb-1">
                  Special Handling / Border Crossing Instructions
                </span>
                <textarea
                  rows={2}
                  value={form.specialInstructions}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, specialInstructions: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-border-hairline rounded bg-surface text-ink leading-relaxed"
                />
              </label>
            </div>
          )}

          {section === 'PREVIEW' && (
            <div className="space-y-3">
              {previewUrl ? (
                <iframe
                  title="Transport Waybill PDF Preview"
                  src={previewUrl}
                  className="w-full h-[500px] border border-border-hairline rounded bg-slate-100"
                />
              ) : (
                <div className="h-64 border border-dashed border-border-hairline rounded flex items-center justify-center text-xs text-ink-muted">
                  Click Preview PDF to render the consignment note.
                </div>
              )}
              <p className="text-[11px] text-ink-subtle">
                If your browser disables embedded PDF previews, use <strong>Download Waybill PDF</strong> below to open it locally.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-border-hairline bg-canvas flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-ink-muted hover:text-ink border border-border-hairline rounded-md bg-surface transition-colors whitespace-nowrap"
          >
            Close
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={buildPreview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink border border-border-hairline bg-surface hover:bg-surface-muted rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview PDF</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting ? 'Generating…' : 'Download Waybill PDF'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
