export type TariffCurrency = 'ZAR' | 'USD' | 'BWP';
export type MovementType = 'IMPORT' | 'TRANSIT';
export type RigClass = 'INTERLINK_7PLUS' | 'SEMI_5_6' | 'MEDIUM_3_4';

export interface CargoCategoryPreset {
  id: string;
  label: string;
  hsHint: string;
  mfnDutyPct: {
    SARS: number;
    BURS: number;
    ZIMRA: number;
  };
  zimraSurtaxPct: number;
  sadcEligible: boolean;
}

export const CARGO_CATEGORIES: CargoCategoryPreset[] = [
  {
    id: 'fmcg',
    label: 'FMCG & General Consumer Goods',
    hsHint: 'HS 19–22, 39',
    mfnDutyPct: { SARS: 15, BURS: 15, ZIMRA: 25 },
    zimraSurtaxPct: 10,
    sadcEligible: true,
  },
  {
    id: 'agri',
    label: 'Food & Agricultural Inputs',
    hsHint: 'HS 07–10, 31',
    mfnDutyPct: { SARS: 5, BURS: 5, ZIMRA: 10 },
    zimraSurtaxPct: 0,
    sadcEligible: true,
  },
  {
    id: 'steel',
    label: 'Steel & Construction Materials',
    hsHint: 'HS 72–73',
    mfnDutyPct: { SARS: 10, BURS: 10, ZIMRA: 15 },
    zimraSurtaxPct: 0,
    sadcEligible: true,
  },
  {
    id: 'machinery',
    label: 'Industrial Machinery & Parts',
    hsHint: 'HS 84–85',
    mfnDutyPct: { SARS: 5, BURS: 5, ZIMRA: 10 },
    zimraSurtaxPct: 0,
    sadcEligible: true,
  },
  {
    id: 'fuel',
    label: 'Fuel & Lubricants',
    hsHint: 'HS 27',
    mfnDutyPct: { SARS: 10, BURS: 10, ZIMRA: 15 },
    zimraSurtaxPct: 0,
    sadcEligible: true,
  },
  {
    id: 'textiles',
    label: 'Textiles & Apparel',
    hsHint: 'HS 61–62',
    mfnDutyPct: { SARS: 30, BURS: 30, ZIMRA: 40 },
    zimraSurtaxPct: 15,
    sadcEligible: true,
  },
  {
    id: 'tyres',
    label: 'Commercial Tyres & Vehicle Parts',
    hsHint: 'HS 40, 87',
    mfnDutyPct: { SARS: 20, BURS: 20, ZIMRA: 25 },
    zimraSurtaxPct: 5,
    sadcEligible: true,
  },
];

export const RIG_CLASS_META: Record<
  RigClass,
  { label: string; bursRoadPermitBwp: number; zimraBridgeUsd: number; zimraRoadAccessUsd: number; sarsTollZar: number }
> = {
  INTERLINK_7PLUS: {
    label: 'Interlink / Superlink (7+ axles)',
    bursRoadPermitBwp: 680,
    zimraBridgeUsd: 260,
    zimraRoadAccessUsd: 220,
    sarsTollZar: 980,
  },
  SEMI_5_6: {
    label: 'Horse & Semi-Trailer (5–6 axles)',
    bursRoadPermitBwp: 520,
    zimraBridgeUsd: 210,
    zimraRoadAccessUsd: 165,
    sarsTollZar: 740,
  },
  MEDIUM_3_4: {
    label: 'Rigid / Medium Commercial (3–4 axles)',
    bursRoadPermitBwp: 350,
    zimraBridgeUsd: 150,
    zimraRoadAccessUsd: 110,
    sarsTollZar: 490,
  },
};

export interface TariffCalculatorInputs {
  currency: TariffCurrency;
  cargoId: string;
  movement: MovementType;
  rigClass: RigClass;
  invoiceValue: number;
  hasSadcOriginCert: boolean;
  hasVatRegistration: boolean;
  agentFeeZar: number;
  zarPerUsd: number;
  zarPerBwp: number;
}

export const TARIFF_PREFS_KEY = 'kd_tariff_calc_v1';

export const DEFAULT_TARIFF_INPUTS: TariffCalculatorInputs = {
  currency: 'ZAR',
  cargoId: 'fmcg',
  movement: 'IMPORT',
  rigClass: 'INTERLINK_7PLUS',
  invoiceValue: 450000,
  hasSadcOriginCert: true,
  hasVatRegistration: false,
  agentFeeZar: 2400,
  zarPerUsd: 18.2,
  zarPerBwp: 1.35,
};

export function loadTariffInputs(): TariffCalculatorInputs {
  try {
    const raw = window.localStorage.getItem(TARIFF_PREFS_KEY);
    if (!raw) return DEFAULT_TARIFF_INPUTS;
    const parsed = JSON.parse(raw) as Partial<TariffCalculatorInputs>;
    const currency: TariffCurrency =
      parsed.currency === 'USD' || parsed.currency === 'BWP' || parsed.currency === 'ZAR'
        ? parsed.currency
        : 'ZAR';
    const movement: MovementType =
      parsed.movement === 'TRANSIT' ? 'TRANSIT' : 'IMPORT';
    const rigClass: RigClass =
      parsed.rigClass === 'SEMI_5_6' || parsed.rigClass === 'MEDIUM_3_4'
        ? parsed.rigClass
        : 'INTERLINK_7PLUS';
    return {
      currency,
      cargoId: CARGO_CATEGORIES.some((c) => c.id === parsed.cargoId)
        ? parsed.cargoId!
        : 'fmcg',
      movement,
      rigClass,
      invoiceValue:
        typeof parsed.invoiceValue === 'number' && parsed.invoiceValue >= 0
          ? parsed.invoiceValue
          : DEFAULT_TARIFF_INPUTS.invoiceValue,
      hasSadcOriginCert:
        typeof parsed.hasSadcOriginCert === 'boolean'
          ? parsed.hasSadcOriginCert
          : true,
      hasVatRegistration:
        typeof parsed.hasVatRegistration === 'boolean'
          ? parsed.hasVatRegistration
          : false,
      agentFeeZar:
        typeof parsed.agentFeeZar === 'number' && parsed.agentFeeZar >= 0
          ? parsed.agentFeeZar
          : DEFAULT_TARIFF_INPUTS.agentFeeZar,
      zarPerUsd:
        typeof parsed.zarPerUsd === 'number' && parsed.zarPerUsd > 0
          ? parsed.zarPerUsd
          : DEFAULT_TARIFF_INPUTS.zarPerUsd,
      zarPerBwp:
        typeof parsed.zarPerBwp === 'number' && parsed.zarPerBwp > 0
          ? parsed.zarPerBwp
          : DEFAULT_TARIFF_INPUTS.zarPerBwp,
    };
  } catch {
    return DEFAULT_TARIFF_INPUTS;
  }
}

export function saveTariffInputs(inputs: TariffCalculatorInputs): void {
  try {
    window.localStorage.setItem(TARIFF_PREFS_KEY, JSON.stringify(inputs));
  } catch {
    // Storage unavailable
  }
}

export function toZar(amount: number, from: TariffCurrency, inputs: TariffCalculatorInputs): number {
  if (from === 'ZAR') return amount;
  if (from === 'USD') return amount * inputs.zarPerUsd;
  return amount * inputs.zarPerBwp;
}

export function fromZar(amountZar: number, to: TariffCurrency, inputs: TariffCalculatorInputs): number {
  if (to === 'ZAR') return amountZar;
  if (to === 'USD') return amountZar / Math.max(0.01, inputs.zarPerUsd);
  return amountZar / Math.max(0.01, inputs.zarPerBwp);
}

export function formatCurrency(amount: number, currency: TariffCurrency): string {
  const symbol = currency === 'ZAR' ? 'R' : currency === 'USD' ? '$' : 'P';
  return `${symbol} ${Math.round(amount).toLocaleString('en-ZA')}`;
}

export interface JurisdictionBreakdown {
  code: 'BURS' | 'SARS' | 'ZIMRA';
  name: string;
  country: string;
  localCurrency: TariffCurrency;
  vatRatePct: number;
  effectiveDutyPct: number;
  dutyZar: number;
  surtaxZar: number;
  vatZar: number;
  ediFilingZar: number;
  statutoryRoadZar: number;
  agentFeeZar: number;
  totalZar: number;
  totalLocal: number;
  totalDisplay: number;
  effectiveRatePctOfCif: number;
  notes: string;
}

export interface TariffComparisonResult {
  cifZar: number;
  cargo: CargoCategoryPreset;
  jurisdictions: JurisdictionBreakdown[];
  lowest: JurisdictionBreakdown;
  highest: JurisdictionBreakdown;
  sadcSavingsByCode: Record<'BURS' | 'SARS' | 'ZIMRA', number>;
}

function computeJurisdiction(
  code: 'BURS' | 'SARS' | 'ZIMRA',
  inputs: TariffCalculatorInputs,
  cargo: CargoCategoryPreset,
  useSadcCert: boolean
): JurisdictionBreakdown {
  const cifZar = toZar(inputs.invoiceValue, inputs.currency, inputs);
  const rig = RIG_CLASS_META[inputs.rigClass];
  const isImport = inputs.movement === 'IMPORT';

  let localCurrency: TariffCurrency = 'ZAR';
  let name = 'SARS';
  let country = 'South Africa';
  let vatRatePct = 15;
  let effectiveDutyPct = 0;
  let surtaxPct = 0;
  let ediFilingZar = 0;
  let statutoryRoadZar = 0;
  let notes = '';

  if (code === 'SARS') {
    localCurrency = 'ZAR';
    name = 'SARS';
    country = 'South Africa (SACU)';
    vatRatePct = 15;
    effectiveDutyPct = isImport && !(useSadcCert && cargo.sadcEligible) ? cargo.mfnDutyPct.SARS : 0;
    ediFilingZar = 480; // SAD500 / EDI filing
    statutoryRoadZar = rig.sarsTollZar;
    notes = isImport
      ? '15% VAT on (CIF + 10% uplift + duty); SAD500 EDI filing'
      : 'Bonded transit / export: 0% duty & VAT; SAD500 + corridor tolls';
  } else if (code === 'BURS') {
    localCurrency = 'BWP';
    name = 'BURS';
    country = 'Botswana (SACU)';
    vatRatePct = 14;
    effectiveDutyPct = isImport && !(useSadcCert && cargo.sadcEligible) ? cargo.mfnDutyPct.BURS : 0;
    ediFilingZar = toZar(280, 'BWP', inputs); // Form CE / BURS pre-clearance
    statutoryRoadZar = toZar(rig.bursRoadPermitBwp, 'BWP', inputs);
    notes = isImport
      ? '14% VAT on (CIF + 10% uplift + duty); Form CE + road permit'
      : 'Bonded transit: 0% duty & VAT; Form CE + road user permit';
  } else {
    localCurrency = 'USD';
    name = 'ZIMRA';
    country = 'Zimbabwe';
    vatRatePct = 15;
    effectiveDutyPct = isImport && !(useSadcCert && cargo.sadcEligible) ? cargo.mfnDutyPct.ZIMRA : 0;
    surtaxPct = isImport && !(useSadcCert && cargo.sadcEligible) ? cargo.zimraSurtaxPct : 0;
    ediFilingZar = toZar(45, 'USD', inputs); // Asycuda World processing + carbon/transit doc
    statutoryRoadZar = toZar(rig.zimraBridgeUsd + rig.zimraRoadAccessUsd, 'USD', inputs);
    notes = isImport
      ? '15% VAT on (CIF + duty + surtax); Asycuda + bridge & road access'
      : 'Bonded transit: 0% duty & VAT; Asycuda + bridge & road access';
  }

  const dutyZar = isImport ? cifZar * (effectiveDutyPct / 100) : 0;
  const surtaxZar = isImport ? cifZar * (surtaxPct / 100) : 0;

  // Cash-flow VAT basis (deferred/claimable if VAT-registered toggle is checked)
  let vatZar = 0;
  if (isImport && !inputs.hasVatRegistration) {
    if (code === 'ZIMRA') {
      vatZar = (cifZar + dutyZar + surtaxZar) * (vatRatePct / 100);
    } else {
      vatZar = (cifZar * 1.1 + dutyZar) * (vatRatePct / 100);
    }
  }

  const agentFeeZar = inputs.agentFeeZar;
  const totalZar = dutyZar + surtaxZar + vatZar + ediFilingZar + statutoryRoadZar + agentFeeZar;
  const totalLocal = fromZar(totalZar, localCurrency, inputs);
  const totalDisplay = fromZar(totalZar, inputs.currency, inputs);
  const effectiveRatePctOfCif = cifZar > 0 ? (totalZar / cifZar) * 100 : 0;

  return {
    code,
    name,
    country,
    localCurrency,
    vatRatePct,
    effectiveDutyPct,
    dutyZar,
    surtaxZar,
    vatZar,
    ediFilingZar,
    statutoryRoadZar,
    agentFeeZar,
    totalZar,
    totalLocal,
    totalDisplay,
    effectiveRatePctOfCif,
    notes,
  };
}

export function compareJurisdictionTariffs(
  inputs: TariffCalculatorInputs
): TariffComparisonResult {
  const cargo = CARGO_CATEGORIES.find((c) => c.id === inputs.cargoId) ?? CARGO_CATEGORIES[0];
  const cifZar = toZar(inputs.invoiceValue, inputs.currency, inputs);

  const burs = computeJurisdiction('BURS', inputs, cargo, inputs.hasSadcOriginCert);
  const sars = computeJurisdiction('SARS', inputs, cargo, inputs.hasSadcOriginCert);
  const zimra = computeJurisdiction('ZIMRA', inputs, cargo, inputs.hasSadcOriginCert);

  // Calculate savings vs no SADC Certificate of Origin
  const bursMfn = computeJurisdiction('BURS', inputs, cargo, false);
  const sarsMfn = computeJurisdiction('SARS', inputs, cargo, false);
  const zimraMfn = computeJurisdiction('ZIMRA', inputs, cargo, false);

  const jurisdictions = [burs, sars, zimra];
  const sorted = [...jurisdictions].sort((a, b) => a.totalZar - b.totalZar);

  return {
    cifZar,
    cargo,
    jurisdictions,
    lowest: sorted[0],
    highest: sorted[sorted.length - 1],
    sadcSavingsByCode: {
      BURS: Math.max(0, fromZar(bursMfn.totalZar - burs.totalZar, inputs.currency, inputs)),
      SARS: Math.max(0, fromZar(sarsMfn.totalZar - sars.totalZar, inputs.currency, inputs)),
      ZIMRA: Math.max(0, fromZar(zimraMfn.totalZar - zimra.totalZar, inputs.currency, inputs)),
    },
  };
}
