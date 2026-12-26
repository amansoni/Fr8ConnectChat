import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import {
  BORDER_POST_COORDS,
  type BorderPost,
  type BursStatus,
  type DriverRecord,
  type ExtractedDocumentRecord,
  type TripRecord,
  type VehicleRecord,
} from '../../shared/types.ts';
import { evaluatePreClearance } from './compliance.ts';

export type SadcOriginCriterion = 'WO' | 'CTH' | 'VA35' | 'SPEC' | 'NON_PREF';
export type WaybillCurrency = 'ZAR' | 'USD' | 'BWP';

export const SADC_CRITERIA_META: Record<
  SadcOriginCriterion,
  { code: string; label: string; short: string }
> = {
  WO: {
    code: 'WO',
    label: 'WO — Wholly produced or obtained in SADC Member State',
    short: 'Wholly Obtained (WO)',
  },
  CTH: {
    code: 'CTH',
    label: 'CTH — Change in Tariff Heading (non-originating inputs)',
    short: 'Change in Tariff Heading (CTH)',
  },
  VA35: {
    code: 'VA35',
    label: 'VA — Value added / ≥35% ex-works regional content',
    short: 'Value Added ≥35% (VA)',
  },
  SPEC: {
    code: 'SPEC',
    label: 'SPEC — Specific processing rule per Annex I Appendix I',
    short: 'Specific Process (SPEC)',
  },
  NON_PREF: {
    code: 'NON_PREF',
    label: 'N/A — Non-preferential / MFN tariff treatment',
    short: 'Non-Preferential (MFN)',
  },
};

export interface WaybillParty {
  company: string;
  address: string;
  country: string;
  contact: string;
  taxRef: string;
}

export interface WaybillLineItem {
  id: string;
  hsCode: string;
  description: string;
  packaging: string;
  quantity: number;
  grossWeightKg: number;
  netWeightKg: number;
  declaredValue: number;
}

export interface WaybillFormData {
  waybillNo: string;
  issueDate: string;
  tripId: string;
  tripRef: string;
  incoterms: string;
  currency: WaybillCurrency;
  // Carrier & vehicle additions
  carrierName: string;
  carrierAddress: string;
  carrierTaxRef: string;
  trailerReg: string;
  sealNo: string;
  // Parties
  consignor: WaybillParty;
  consignee: WaybillParty;
  // Customs refs (can override live trip values for print)
  borderPost: BorderPost;
  origin: string;
  destination: string;
  bursStatus: BursStatus;
  bursReference: string;
  sad500Ref: string;
  rfmRef: string;
  clearingAgent: string;
  portEntryCode: string;
  // SADC Certificate of Origin
  sadcOriginCertRef: string;
  sadcOriginCountry: string;
  sadcDestCountry: string;
  sadcIssuingAuthority: string;
  sadcIssueDate: string;
  sadcCriterion: SadcOriginCriterion;
  sadcInvoiceRef: string;
  sadcExporterDeclaration: string;
  // Cargo & instructions
  lineItems: WaybillLineItem[];
  specialInstructions: string;
  includeCommercialInvoice: boolean;
  includePackingList: boolean;
}

export interface WaybillSavedDefaults {
  carrierName: string;
  carrierAddress: string;
  carrierTaxRef: string;
  consignorCompany: string;
  consignorAddress: string;
  consignorContact: string;
  consignorTaxRef: string;
  clearingAgent: string;
  sadcIssuingAuthority: string;
}

export const WAYBILL_DEFAULTS_KEY = 'kd_waybill_defaults_v1';

const DEFAULT_CARRIER: WaybillSavedDefaults = {
  carrierName: 'Kalahari Dispatch Freight (Pty) Ltd',
  carrierAddress: 'Plot 14, City Deep Logistics Park, Johannesburg, 2049, ZA',
  carrierTaxRef: 'VAT 4820291401 · C-BRTA Op. Reg.',
  consignorCompany: '',
  consignorAddress: '',
  consignorContact: '',
  consignorTaxRef: '',
  clearingAgent: '',
  sadcIssuingAuthority: 'BURS / SARS Authorized Issuing Office',
};

export function loadWaybillDefaults(): WaybillSavedDefaults {
  try {
    const raw = window.localStorage.getItem(WAYBILL_DEFAULTS_KEY);
    if (!raw) return { ...DEFAULT_CARRIER };
    const parsed = JSON.parse(raw) as Partial<WaybillSavedDefaults>;
    return { ...DEFAULT_CARRIER, ...parsed };
  } catch {
    return { ...DEFAULT_CARRIER };
  }
}

export function saveWaybillDefaults(defaults: WaybillSavedDefaults): void {
  try {
    window.localStorage.setItem(WAYBILL_DEFAULTS_KEY, JSON.stringify(defaults));
  } catch {
    // Ignore storage quota errors
  }
}

export function inferCountryFromHub(hub: string): string {
  const h = hub.toLowerCase();
  if (h.includes('gaborone') || h.includes('francistown') || h.includes('mamuno')) return 'Botswana';
  if (h.includes('harare') || h.includes('bulawayo') || h.includes('beitbridge') || h.includes('mutare')) return 'Zimbabwe';
  if (h.includes('lusaka') || h.includes('ndola') || h.includes('chirundu')) return 'Zambia';
  if (h.includes('maputo') || h.includes('beira') || h.includes('ressano') || h.includes('machipanda')) return 'Mozambique';
  if (h.includes('walvis') || h.includes('windhoek') || h.includes('buitepos')) return 'Namibia';
  if (h.includes('lubumbashi') || h.includes('kasumbalesa')) return 'DR Congo';
  return 'South Africa';
}

export function inferIssuingAuthority(originCountry: string): string {
  if (originCountry === 'Botswana') return 'BURS — Botswana Unified Revenue Service';
  if (originCountry === 'Zimbabwe') return 'ZIMRA — Zimbabwe Revenue Authority';
  if (originCountry === 'Zambia') return 'ZRA — Zambia Revenue Authority';
  if (originCountry === 'Mozambique') return 'Autoridade Tributária de Moçambique (AT)';
  if (originCountry === 'Namibia') return 'NamRA — Namibia Revenue Agency';
  if (originCountry === 'DR Congo') return 'DGDA — Direction Générale des Douanes et Accises';
  return 'SARS — South African Revenue Service';
}

function inferHsHint(cargoSummary: string): string {
  const c = cargoSummary.toLowerCase();
  if (c.includes('steel') || c.includes('coil') || c.includes('rebar') || c.includes('building')) return '7210.49';
  if (c.includes('agri') || c.includes('fertil') || c.includes('maize') || c.includes('grain')) return '3105.20';
  if (c.includes('fmcg') || c.includes('beverage') || c.includes('food') || c.includes('retail')) return '2106.90';
  if (c.includes('fuel') || c.includes('diesel') || c.includes('petrol')) return '2710.19';
  if (c.includes('machin') || c.includes('mining') || c.includes('pump')) return '8474.90';
  if (c.includes('copper') || c.includes('cathode') || c.includes('cobalt')) return '7403.11';
  if (c.includes('solar') || c.includes('panel') || c.includes('electr')) return '8541.43';
  return '9999.00';
}

function parseNumericFromLabel(text: string): number {
  const cleaned = text.replace(/[^0-9.,]/g, '').replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function extractWeighbridgeWeights(
  tripId: string,
  documents: ExtractedDocumentRecord[]
): { grossKg: number; netKg: number; slipRef?: string } | null {
  const slip = documents.find(
    (d) => d.tripId === tripId && d.docType === 'WEIGHBRIDGE_SLIP'
  );
  if (!slip) return null;

  let grossKg = 0;
  let netKg = 0;
  let tareKg = 0;
  let slipRef: string | undefined;

  for (const field of slip.extractedFields) {
    const key = field.key.toLowerCase();
    const label = field.label.toLowerCase();
    if (key.includes('gross') || label.includes('gross')) {
      grossKg = parseNumericFromLabel(field.value);
    } else if (key.includes('net') || label.includes('net')) {
      netKg = parseNumericFromLabel(field.value);
    } else if (key.includes('tare') || label.includes('tare')) {
      tareKg = parseNumericFromLabel(field.value);
    } else if (key.includes('ticket') || key.includes('slip') || label.includes('ref')) {
      slipRef = field.value;
    }
  }

  if (grossKg === 0 && netKg === 0) return null;
  if (netKg === 0 && grossKg > 0 && tareKg > 0 && grossKg > tareKg) {
    netKg = grossKg - tareKg;
  }
  return { grossKg, netKg, slipRef };
}

export function getAttachedDocsForTrip(
  tripId: string,
  documents: ExtractedDocumentRecord[]
) {
  const linked = documents.filter((d) => d.tripId === tripId);
  return {
    hasPod: linked.some((d) => d.docType === 'POD'),
    hasWeighbridge: linked.some((d) => d.docType === 'WEIGHBRIDGE_SLIP'),
    hasDieselDocket: linked.some((d) => d.docType === 'DIESEL_DOCKET'),
    count: linked.length,
  };
}

export interface TripOverrideFields {
  borderPost?: BorderPost;
  bursStatus?: BursStatus;
  bursReference?: string;
  sad500Ref?: string;
  rfmRef?: string;
  sadcOriginCertRef?: string;
}

export function buildInitialWaybillData(
  trip: TripRecord,
  documents: ExtractedDocumentRecord[],
  defaults: WaybillSavedDefaults,
  overrides?: TripOverrideFields
): WaybillFormData {
  const today = format(new Date(), 'yyyy-MM-dd');
  const originCountry = inferCountryFromHub(trip.origin);
  const destCountry = inferCountryFromHub(trip.destination);
  const weights = extractWeighbridgeWeights(trip.id, documents);
  const sadcOriginCertRef = overrides?.sadcOriginCertRef ?? trip.sadcOriginCertRef;
  const hasCoo = Boolean(sadcOriginCertRef.trim());
  const borderPost = overrides?.borderPost ?? trip.borderPost;

  const cleanRef = trip.tripRef.replace(/[^A-Za-z0-9]/g, '');

  return {
    waybillNo: `WB-${cleanRef}-${today.replace(/-/g, '').slice(2)}`,
    issueDate: today,
    tripId: trip.id,
    tripRef: trip.tripRef,
    incoterms: 'DAP — Delivered At Place',
    currency: 'ZAR',
    carrierName: defaults.carrierName,
    carrierAddress: defaults.carrierAddress,
    carrierTaxRef: defaults.carrierTaxRef,
    trailerReg: '',
    sealNo: '',
    consignor: {
      company: defaults.consignorCompany || `${trip.origin} Dispatch Facility`,
      address: defaults.consignorAddress || `${trip.origin}, ${originCountry}`,
      country: originCountry,
      contact: defaults.consignorContact || '',
      taxRef: defaults.consignorTaxRef || '',
    },
    consignee: {
      company: `${trip.destination} Receiving Depot`,
      address: `${trip.destination}, ${destCountry}`,
      country: destCountry,
      contact: '',
      taxRef: '',
    },
    borderPost,
    origin: trip.origin,
    destination: trip.destination,
    bursStatus: overrides?.bursStatus ?? trip.bursStatus,
    bursReference: overrides?.bursReference ?? trip.bursReference,
    sad500Ref: overrides?.sad500Ref ?? trip.sad500Ref,
    rfmRef: overrides?.rfmRef ?? trip.rfmRef,
    clearingAgent: defaults.clearingAgent || `${borderPost.split('/')[0]} Licensed Customs Agent`,
    portEntryCode: borderPost === "Groblersbrug/Martin's Drift"
      ? 'BW-MDR / ZA-GRL'
      : borderPost === 'Beitbridge'
        ? 'ZA-BBG / ZW-BBG'
        : borderPost === 'Kazungula'
          ? 'BW-KZG / ZM-KZG'
          : borderPost === 'Lebombo/Ressano Garcia'
            ? 'ZA-LBM / MZ-RSG'
            : borderPost === 'Chirundu One-Stop'
              ? 'ZW-CHR / ZM-CHR'
              : borderPost === 'Trans-Kalahari'
                ? 'NA-BTP / BW-MMN'
                : borderPost === 'Kasumbalesa'
                  ? 'ZM-KSB / CD-KSB'
                  : 'ZW-FRB / MZ-MCP',
    sadcOriginCertRef,
    sadcOriginCountry: originCountry,
    sadcDestCountry: destCountry,
    sadcIssuingAuthority: defaults.sadcIssuingAuthority || inferIssuingAuthority(originCountry),
    sadcIssueDate: today,
    sadcCriterion: hasCoo ? 'CTH' : 'NON_PREF',
    sadcInvoiceRef: `INV-${cleanRef}`,
    sadcExporterDeclaration: hasCoo
      ? 'The undersigned hereby declares that the above details and statements are correct; that all the goods were produced in the exporting SADC Member State and comply with the origin requirements specified in Annex I to the SADC Protocol on Trade.'
      : 'No SADC Certificate of Origin attached. Standard MFN customs duties and VAT assessment apply upon border entry unless a valid certificate is presented prior to clearance.',
    lineItems: [
      {
        id: 'item-1',
        hsCode: inferHsHint(trip.cargoSummary),
        description: trip.cargoSummary || 'General palletized commercial freight',
        packaging: 'Pallets',
        quantity: 24,
        grossWeightKg: weights?.grossKg || 28000,
        netWeightKg: weights?.netKg || 26200,
        declaredValue: 450000,
      },
    ],
    specialInstructions:
      'Present original SAD500, RFM, C-BRTA permit, and SADC Certificate of Origin at One-Stop Border Post. Keep customs seal intact until consignee inspection.',
    includeCommercialInvoice: true,
    includePackingList: true,
  };
}

interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable?: { finalY: number };
}

function fmtNum(n: number, decimals = 0): string {
  return n.toLocaleString('en-ZA', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtMoney(n: number, currency: WaybillCurrency): string {
  const sym = currency === 'ZAR' ? 'R ' : currency === 'USD' ? 'US$ ' : 'BWP ';
  return `${sym}${fmtNum(n, 2)}`;
}

export function generateWaybillPdf(
  data: WaybillFormData,
  context: {
    trip: TripRecord;
    vehicle?: VehicleRecord;
    driver?: DriverRecord;
    documents: ExtractedDocumentRecord[];
  }
): { doc: jsPDF; filename: string } {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageW = doc.internal.pageSize.getWidth(); // 210
  const pageH = doc.internal.pageSize.getHeight(); // 297
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182

  const gateEval = evaluatePreClearance(
    {
      ...context.trip,
      borderPost: data.borderPost,
      bursStatus: data.bursStatus,
      bursReference: data.bursReference,
      sad500Ref: data.sad500Ref,
      rfmRef: data.rfmRef,
      sadcOriginCertRef: data.sadcOriginCertRef,
    },
    context.vehicle,
    context.driver
  );
  const borderMeta = BORDER_POST_COORDS[data.borderPost];
  const attached = getAttachedDocsForTrip(context.trip.id, context.documents);

  // Colors
  const slate900: [number, number, number] = [15, 23, 42];
  const teal700: [number, number, number] = [15, 118, 110];
  const teal50: [number, number, number] = [240, 253, 250];
  const slate100: [number, number, number] = [241, 245, 249];
  const slate200: [number, number, number] = [226, 232, 240];
  const slate500: [number, number, number] = [100, 116, 139];
  const slate800: [number, number, number] = [30, 41, 59];
  const emerald700: [number, number, number] = [4, 120, 87];
  const red700: [number, number, number] = [185, 28, 28];
  const emeraldBg: [number, number, number] = [236, 253, 245];
  const redBg: [number, number, number] = [254, 242, 242];

  // Top Header Band
  doc.setFillColor(...slate900);
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setFillColor(...teal700);
  doc.rect(0, 28, pageW, 1.6, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('CROSS-BORDER ROAD TRANSPORT WAYBILL', marginX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${data.carrierName || 'Kalahari Dispatch Freight'}  ·  SADC Consignment Note`,
    marginX,
    17
  );
  if (data.carrierAddress || data.carrierTaxRef) {
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    const carrierSub = [data.carrierAddress, data.carrierTaxRef].filter(Boolean).join('  |  ');
    doc.text(carrierSub.slice(0, 105), marginX, 22.5);
  }

  // Right header metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(`WAYBILL: ${data.waybillNo}`, pageW - marginX, 10.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  doc.text(`TRIP REF: ${data.tripRef}`, pageW - marginX, 15.8, { align: 'right' });
  doc.text(`ISSUED: ${data.issueDate}`, pageW - marginX, 20.8, { align: 'right' });

  let y = 34;

  // Status & Corridor Summary Strip
  const statusColor = gateEval.cleared ? emerald700 : red700;
  const statusBg = gateEval.cleared ? emeraldBg : redBg;
  const statusLabel = gateEval.cleared
    ? 'PRE-CLEARED · PROCEED TO BORDER'
    : `CUSTOMS / COMPLIANCE HOLD (${gateEval.missingItems.length} ITEM${gateEval.missingItems.length === 1 ? '' : 'S'})`;

  doc.setFillColor(...statusBg);
  doc.setDrawColor(...statusColor);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentW, 8.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...statusColor);
  doc.text(statusLabel, marginX + 3, y + 5.4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...slate800);
  doc.text(
    `INCOTERMS: ${data.incoterms}   |   DISPATCH: ${context.trip.dispatchStatus}   |   CURRENCY: ${data.currency}`,
    pageW - marginX - 3,
    y + 5.4,
    { align: 'right' }
  );

  y += 12.5;

  // Parties Box (Consignor / Consignee)
  const colGap = 4;
  const boxW = (contentW - colGap) / 2;
  const partyBoxH = 29;

  const drawPartyBox = (x: number, title: string, party: WaybillParty) => {
    doc.setFillColor(...slate100);
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.25);
    doc.rect(x, y, boxW, 6.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...slate500);
    doc.text(title.toUpperCase(), x + 2.8, y + 4.2);

    doc.setDrawColor(...slate200);
    doc.rect(x, y + 6.2, boxW, partyBoxH - 6.2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...slate900);
    doc.text((party.company || '—').slice(0, 48), x + 2.8, y + 11.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...slate800);
    const addrLines = doc.splitTextToSize(party.address || '—', boxW - 5.6).slice(0, 2);
    doc.text(addrLines, x + 2.8, y + 15.8);

    doc.setFontSize(7.2);
    doc.setTextColor(...slate500);
    doc.text(`Country: ${party.country || '—'}`, x + 2.8, y + 23.2);
    const contactTax = [
      party.contact ? `Tel: ${party.contact}` : '',
      party.taxRef ? `Tax/Importer: ${party.taxRef}` : '',
    ]
      .filter(Boolean)
      .join('  ·  ');
    doc.text((contactTax || 'Contact / Tax ref: —').slice(0, 56), x + 2.8, y + 27);
  };

  drawPartyBox(marginX, '1. Consignor / Shipper', data.consignor);
  drawPartyBox(marginX + boxW + colGap, '2. Consignee / Receiver', data.consignee);

  y += partyBoxH + 4;

  // Section 3: Corridor, Vehicle & Driver Grid
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
      lineColor: slate200,
      lineWidth: 0.25,
      textColor: slate800,
    },
    headStyles: {
      fillColor: slate100,
      textColor: slate500,
      fontStyle: 'bold',
      fontSize: 7,
    },
    head: [[
      '3. ROUTE & BORDER CROSSING',
      'VEHICLE & PERMITS',
      'DRIVER CREDENTIALS',
    ]],
    body: [[
      [
        `Origin: ${data.origin}`,
        `Border Post: ${borderMeta.label}`,
        `Destination: ${data.destination}`,
        `Distance / ETA: ${context.trip.routeDistanceKm} km  ·  ${context.trip.etaLabel}`,
      ].join('\n'),
      [
        `Truck Reg: ${context.vehicle?.registration ?? '—'} (${context.vehicle?.makeModel ?? '—'})`,
        `Trailer / Seal: ${data.trailerReg || '—'}  /  Seal ${data.sealNo || '—'}`,
        `C-BRTA Permit: ${context.vehicle?.cbrtaPermitNo ?? '—'} (exp ${context.vehicle?.cbrtaExpiryDate ?? '—'})`,
        `COF: ${context.vehicle?.cofExpiryDate ?? '—'}  ·  Yellow Card: ${context.vehicle?.yellowCardExpiryDate ?? '—'}`,
      ].join('\n'),
      [
        `Name: ${context.driver?.fullName ?? '—'}`,
        `WhatsApp: ${context.driver?.whatsappNumber ?? '—'}`,
        `PrDP Expiry: ${context.driver?.pdpExpiryDate ?? '—'}`,
        `Passport Expiry: ${context.driver?.passportExpiryDate ?? '—'}`,
      ].join('\n'),
    ]],
    columnStyles: {
      0: { cellWidth: 64 },
      1: { cellWidth: 66 },
      2: { cellWidth: 52 },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y + 28) + 4;

  // Section 4: Customs References Table
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2.1,
      lineColor: slate200,
      lineWidth: 0.25,
      textColor: slate800,
    },
    headStyles: {
      fillColor: slate900,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    head: [[
      '4. CUSTOMS AUTHORITY / DOCUMENT',
      'REFERENCE NO.',
      'PORT / STATUS',
      'CLEARING AGENT',
    ]],
    body: [
      [
        'BURS / Customs Pre-Clearance',
        data.bursReference || 'PENDING',
        data.bursStatus.replace(/_/g, ' '),
        data.clearingAgent || '—',
      ],
      [
        'SARS SAD500 Customs Declaration',
        data.sad500Ref || '—',
        data.portEntryCode || '—',
        borderMeta.authority,
      ],
      [
        'Road Freight Manifest (RFM)',
        data.rfmRef || '—',
        `${data.origin.split(' ')[0]} → ${data.destination.split(' ')[0]}`,
        `Commercial Inv: ${data.sadcInvoiceRef || '—'}`,
      ],
    ],
    columnStyles: {
      0: { cellWidth: 56, fontStyle: 'bold' },
      1: { cellWidth: 44, font: 'courier' },
      2: { cellWidth: 38 },
      3: { cellWidth: 44 },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y + 24) + 4;

  // Section 5: Dedicated SADC Certificate of Origin Block
  const hasCoo = Boolean(data.sadcOriginCertRef.trim()) && data.sadcCriterion !== 'NON_PREF';
  const cooBoxH = 38;
  doc.setFillColor(...(hasCoo ? teal50 : slate100));
  doc.setDrawColor(...(hasCoo ? teal700 : slate200));
  doc.setLineWidth(hasCoo ? 0.45 : 0.25);
  doc.rect(marginX, y, contentW, cooBoxH, 'FD');

  doc.setFillColor(...(hasCoo ? teal700 : slate500));
  doc.rect(marginX, y, contentW, 6.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 255);
  doc.text('5. SADC CERTIFICATE OF ORIGIN DETAILS (ANNEX I — PROTOCOL ON TRADE)', marginX + 3, y + 4.3);
  doc.text(
    hasCoo ? 'PREFERENTIAL ORIGIN DECLARED' : 'NON-PREFERENTIAL (MFN)',
    pageW - marginX - 3,
    y + 4.3,
    { align: 'right' }
  );

  const cooColW = contentW / 3;
  doc.setTextColor(...slate500);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.text('CERTIFICATE REF. NO.', marginX + 3, y + 10.6);
  doc.text('EXPORTING → DESTINATION', marginX + cooColW + 2, y + 10.6);
  doc.text('CERTIFICATE ISSUE DATE', marginX + cooColW * 2 + 2, y + 10.6);

  doc.setTextColor(...slate900);
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.4);
  doc.text(data.sadcOriginCertRef || 'NOT ATTACHED', marginX + 3, y + 14.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`${data.sadcOriginCountry} → ${data.sadcDestCountry}`, marginX + cooColW + 2, y + 14.8);
  doc.text(data.sadcIssueDate || '—', marginX + cooColW * 2 + 2, y + 14.8);

  doc.setTextColor(...slate500);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.text('ORIGIN CRITERION', marginX + 3, y + 20.2);
  doc.text('ISSUING AUTHORITY', marginX + cooColW + 2, y + 20.2);
  doc.text('SUPPORTING INVOICE REF', marginX + cooColW * 2 + 2, y + 20.2);

  doc.setTextColor(...slate800);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(SADC_CRITERIA_META[data.sadcCriterion].short, marginX + 3, y + 24.2);
  doc.text((data.sadcIssuingAuthority || '—').slice(0, 34), marginX + cooColW + 2, y + 24.2);
  doc.setFont('courier', 'normal');
  doc.text((data.sadcInvoiceRef || '—').slice(0, 26), marginX + cooColW * 2 + 2, y + 24.2);

  // Subtle divider + exporter declaration
  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.2);
  doc.line(marginX + 3, y + 26.6, pageW - marginX - 3, y + 26.6);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(...slate800);
  const declLines = doc.splitTextToSize(
    `Exporter Declaration: ${data.sadcExporterDeclaration}`,
    contentW - 6
  ).slice(0, 2);
  doc.text(declLines, marginX + 3, y + 30.6);

  y += cooBoxH + 4;

  // Section 6: Cargo & Consignment Manifest
  const totalQty = data.lineItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
  const totalGross = data.lineItems.reduce((sum, i) => sum + (Number(i.grossWeightKg) || 0), 0);
  const totalNet = data.lineItems.reduce((sum, i) => sum + (Number(i.netWeightKg) || 0), 0);
  const totalVal = data.lineItems.reduce((sum, i) => sum + (Number(i.declaredValue) || 0), 0);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 7.4,
      cellPadding: 2.1,
      lineColor: slate200,
      lineWidth: 0.25,
      textColor: slate800,
    },
    headStyles: {
      fillColor: slate100,
      textColor: slate500,
      fontStyle: 'bold',
      fontSize: 6.9,
    },
    footStyles: {
      fillColor: slate100,
      textColor: slate900,
      fontStyle: 'bold',
      fontSize: 7.4,
    },
    head: [[
      'HS CODE',
      '6. DESCRIPTION OF GOODS / CARGO',
      'PKG TYPE',
      'QTY',
      'GROSS (KG)',
      'NET (KG)',
      `VALUE (${data.currency})`,
    ]],
    body: data.lineItems.map((item) => [
      item.hsCode || '—',
      item.description || '—',
      item.packaging || '—',
      fmtNum(Number(item.quantity) || 0),
      fmtNum(Number(item.grossWeightKg) || 0),
      fmtNum(Number(item.netWeightKg) || 0),
      fmtMoney(Number(item.declaredValue) || 0, data.currency),
    ]),
    foot: [[
      '',
      'CONSIGNMENT TOTALS',
      '',
      fmtNum(totalQty),
      fmtNum(totalGross),
      fmtNum(totalNet),
      fmtMoney(totalVal, data.currency),
    ]],
    columnStyles: {
      0: { cellWidth: 20, font: 'courier' },
      1: { cellWidth: 58 },
      2: { cellWidth: 20 },
      3: { cellWidth: 14, halign: 'right' },
      4: { cellWidth: 21, halign: 'right' },
      5: { cellWidth: 20, halign: 'right' },
      6: { cellWidth: 29, halign: 'right' },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y + 26) + 4;

  // Section 7: Attached Documents Checklist + Special Instructions
  const checkText = (ok: boolean, label: string) => `${ok ? '[X]' : '[ ]'} ${label}`;
  const checklistCol1 = [
    checkText(data.includeCommercialInvoice, 'Commercial Invoice'),
    checkText(data.includePackingList, 'Packing List'),
    checkText(Boolean(data.sadcOriginCertRef.trim()), 'SADC Certificate of Origin'),
    checkText(Boolean(data.sad500Ref.trim()), 'SAD500 Declaration'),
  ].join('\n');

  const checklistCol2 = [
    checkText(Boolean(data.rfmRef.trim()), 'Road Freight Manifest (RFM)'),
    checkText(attached.hasWeighbridge, 'Weighbridge Slip (OCR)'),
    checkText(attached.hasPod, 'Proof of Delivery (POD)'),
    checkText(Boolean(context.vehicle?.cbrtaPermitNo), 'C-BRTA Cross-Border Permit'),
  ].join('\n');

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 7.3,
      cellPadding: 2.3,
      lineColor: slate200,
      lineWidth: 0.25,
      textColor: slate800,
    },
    headStyles: {
      fillColor: slate100,
      textColor: slate500,
      fontStyle: 'bold',
      fontSize: 6.9,
    },
    head: [[
      '7. ATTACHED DOCUMENTS CHECKLIST',
      '',
      'SPECIAL HANDLING / BORDER INSTRUCTIONS',
    ]],
    body: [[
      checklistCol1,
      checklistCol2,
      data.specialInstructions || 'Standard cross-border handling applies.',
    ]],
    columnStyles: {
      0: { cellWidth: 46, font: 'courier', fontSize: 6.9 },
      1: { cellWidth: 48, font: 'courier', fontSize: 6.9 },
      2: { cellWidth: 88 },
    },
  });

  y = (doc.lastAutoTable?.finalY ?? y + 26) + 5;

  // Ensure signature block fits on current page; else add page
  const sigBlockH = 34;
  if (y + sigBlockH > pageH - 18) {
    doc.addPage();
    y = 18;
  }

  // Section 8: Signatures & Customs Stamp Block (3 columns)
  const sigGap = 4;
  const sigW = (contentW - sigGap * 2) / 3;
  const sigTitles = [
    '8. CONSIGNOR / SHIPPER',
    '9. CARRIER / DRIVER',
    '10. CONSIGNEE / CUSTOMS STAMP',
  ];
  const sigHints = [
    'Name, signature & company stamp',
    `${context.driver?.fullName ?? 'Driver'} · ${context.vehicle?.registration ?? 'Vehicle'}`,
    'Received in good order / OSBP stamp',
  ];

  for (let i = 0; i < 3; i++) {
    const sx = marginX + i * (sigW + sigGap);
    doc.setFillColor(...slate100);
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.25);
    doc.rect(sx, y, sigW, 6, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...slate500);
    doc.text(sigTitles[i], sx + 2.5, y + 4);

    doc.rect(sx, y + 6, sigW, sigBlockH - 6, 'S');
    doc.setDrawColor(...slate500);
    doc.setLineWidth(0.2);
    doc.line(sx + 3, y + 24.5, sx + sigW - 3, y + 24.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(...slate500);
    doc.text(sigHints[i].slice(0, 38), sx + 2.8, y + 28.2);
    doc.text('Date: ____ / ____ / 20____', sx + 2.8, y + 31.8);
  }

  // Footer across all pages
  const totalPages = doc.getNumberOfPages();
  const stampUtc = new Date().toISOString().replace('T', ' ').slice(0, 19);
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...slate500);
    doc.text(
      `Kalahari Dispatch  ·  Generated ${stampUtc} UTC  ·  Verify final HS duties & origin certificates with a licensed customs agent.`,
      marginX,
      pageH - 7.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 7.5, {
      align: 'right',
    });
  }

  const safeRef = (data.tripRef || 'TRIP').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Waybill_${safeRef}_${data.issueDate}.pdf`;
  return { doc, filename };
}
