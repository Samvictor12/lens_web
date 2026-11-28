/**
 * Dummy sale-order data for Print Settings preview (no live order required).
 */
export const DUMMY_PRINT_ORDER = {
  orderNo: "SO-2026-087",
  orderDate: "2026-04-21",
  customerRefNo: "21/1",
  mrdRefNo: "MRD-5562",
  itemRefNo: "21/04",
  customer_name: "Eagle Vision Optical",
  procurementType: "STOCK",
  category: { name: "Single Vision" },
  lensType: { id: 1, name: "STOCK" },
  lensIndex: "1.560",
  lensProductName: "ECO SV BLUCUT CLAIRITE",
  rightEye: true,
  leftEye: true,
  rightSpherical: "-2.50",
  rightCylindrical: "0.00",
  rightAxis: "0",
  rightAdd: "0.00",
  rightDia: "70",
  leftSpherical: "-2.50",
  leftCylindrical: "0.00",
  leftAxis: "0",
  leftAdd: "0.00",
  leftDia: "70",
  status: "CONFIRMED",
  lensPrice: 1250,
  fittingPrice: 0,
  discount: 0,
};

export const DUMMY_AUTH_CARD_ORDER = {
  ...DUMMY_PRINT_ORDER,
  customer_name: "Vision Xperts AMBUR",
  lensIndex: "1.590",
  lensProductName: "Internal Advance Poly FF Blu+",
  category: { name: "Progressive" },
  coating: { name: "Blue Cut" },
  rightAdd: "2.00",
  leftAdd: "2.00",
  rightDia: "70",
  leftDia: "70",
};

export const BARCODE_LABEL_DIMENSIONS = {
  Label_50x30: { id: "Label_50x30", label: "50 × 30 mm", widthMm: 50, heightMm: 30, widthDots: 400, heightDots: 240 },
  Label_60x20: { id: "Label_60x20", label: "60 × 20 mm", widthMm: 60, heightMm: 20, widthDots: 480, heightDots: 160 },
  Label_60x30: { id: "Label_60x30", label: "60 × 30 mm", widthMm: 60, heightMm: 30, widthDots: 480, heightDots: 240 },
  Label_70x50: { id: "Label_70x50", label: "70 × 50 mm", widthMm: 70, heightMm: 50, widthDots: 560, heightDots: 400 },
  Label_75x50: { id: "Label_75x50", label: "75 × 50 mm", widthMm: 75, heightMm: 50, widthDots: 600, heightDots: 400 },
  // Backward compatibility alias for existing DB records:
  Label_50x75: { id: "Label_75x50", label: "75 × 50 mm", widthMm: 75, heightMm: 50, widthDots: 600, heightDots: 400 },
};

export const DEFAULT_BARCODE_LABEL_SIZE = "Label_50x30";

export const JOB_CARD_DIMENSIONS = {
  Label_80x20: { id: "Label_80x20", label: "80 × 20 mm", widthMm: 80, heightMm: 20, widthDots: 640, heightDots: 160 },
  Label_80x25: { id: "Label_80x25", label: "80 × 25 mm", widthMm: 80, heightMm: 25, widthDots: 640, heightDots: 200 },
  Label_80x35: { id: "Label_80x35", label: "80 × 35 mm", widthMm: 80, heightMm: 35, widthDots: 640, heightDots: 280 },
};

export const DEFAULT_JOB_CARD_SIZE = "Label_80x25";

/** Saved 50×20 / 50×25 / 25×10 configs fall back to 80×25. */
export function resolveJobCardDimensions(configOrSize) {
  const key =
    typeof configOrSize === "string"
      ? configOrSize
      : configOrSize?.paper_size;
  if (key && JOB_CARD_DIMENSIONS[key]) return JOB_CARD_DIMENSIONS[key];
  return JOB_CARD_DIMENSIONS[DEFAULT_JOB_CARD_SIZE];
}

/** Preview tabs in Settings → Print Service */
export const PREVIEW_TEMPLATE_TABS = [
  { id: "AUTHENTICITY_CARD", label: "DC Card",   media: "84 × 55 mm" },
  { id: "BARCODE_LABEL",     label: "Barcode",   media: "50×30 / 60×20 / 60×30 / 70×50 / 75×50 mm" },
  { id: "JOB_CARD",          label: "Job Card",  media: "80×20 / 80×25 / 80×35 mm" },
  { id: "SALE_ORDER",        label: "Invoice",   media: "A4" },
  { id: "DISPATCH_NOTE",     label: "DC",        media: "A4" },
];

/** Printer config types — UI labels & defaults */
export const PRINT_CONFIG_META = {
  AUTHENTICITY_CARD: {
    label: "DC Customer Card",
    desc: "Evolis Primacy 2 · 84 × 55 mm",
    usesService: true,
    chromeOnly: false,
    defaultMode: "exe",
    paperSizes: ["Card_84x55"],
    defaultPaper: "Card_84x55",
  },
  BARCODE_LABEL: {
    label: "DC Customer Barcode",
    desc: "TSC · 50×30, 60×20, 60×30, 70×50, 75×50 mm · R then L · Chrome / EXE",
    usesService: true,
    chromeOnly: false,
    defaultMode: "exe",
    paperSizes: ["Label_50x30", "Label_60x20", "Label_60x30", "Label_70x50", "Label_75x50"],
    paperSizeLabels: {
      Label_50x30: "50 × 30 mm",
      Label_60x20: "60 × 20 mm",
      Label_60x30: "60 × 30 mm",
      Label_70x50: "70 × 50 mm",
      Label_75x50: "75 × 50 mm",
      Label_50x75: "75 × 50 mm",
    },
    defaultPaper: "Label_50x30",
  },
  JOB_CARD: {
    label: "Job Card",
    desc: "PSF-KP307 / POS-80 · 80×20, 80×25, 80×35 mm · 15 mm stapler gap · USB / LAN (Port 9100)",
    usesService: true,
    chromeOnly: false,
    defaultMode: "exe",
    paperSizes: ["Label_80x20", "Label_80x25", "Label_80x35"],
    paperSizeLabels: {
      Label_80x20: "80 × 20 mm",
      Label_80x25: "80 × 25 mm (Recommended)",
      Label_80x35: "80 × 35 mm",
    },
    defaultPaper: "Label_80x25",
  },
  SALE_ORDER: {
    label: "Invoice",
    desc: "Canon LBP6030 · A4",
    usesService: false,
    chromeOnly: true,
    defaultMode: "chrome",
    paperSizes: ["A4"],
    defaultPaper: "A4",
  },
  DISPATCH_NOTE: {
    label: "DC",
    desc: "Canon LBP6030 · A4 dispatch challan",
    usesService: false,
    chromeOnly: true,
    defaultMode: "chrome",
    paperSizes: ["A4"],
    defaultPaper: "A4",
  },
};
