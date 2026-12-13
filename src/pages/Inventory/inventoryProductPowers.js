export const getProductCategoryName = (product) =>
  String(product?.categoryName || product?.category?.name || "").trim();

// Progressive is the only per-eye category (matches Initialize Stock Grid & PO Bulk).
export const isProgressiveProduct = (product) =>
  getProductCategoryName(product).toLowerCase().includes("prog");

export const isBifocalProduct = (product) => {
  const lower = getProductCategoryName(product).toLowerCase();
  return lower.includes("bifocal") || lower.includes("bi-focal");
};

export const isAddCategoryProduct = (product) =>
  isProgressiveProduct(product) || isBifocalProduct(product);

/**
 * Format optical power to match Initialize Stock (Grid) storage strings:
 * "0" | "-1.00" -> "-1" | "-0.50" -> "-0.5" | "+1.50" -> "1.5"
 */
export const formatPowerForStorage = (value, fallback = "0") => {
  if (value === "" || value === null || value === undefined) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed) return fallback;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return trimmed;
  return num === 0 ? "0" : String(num);
};

const defaultPowerInBounds = (min, max, fallback = "0") => {
  const lo = min != null && min !== "" ? Number(min) : null;
  const hi = max != null && max !== "" ? Number(max) : null;
  if (lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi)) {
    const low = Math.min(lo, hi);
    const high = Math.max(lo, hi);
    const fbNum = Number(fallback);
    if (Number.isFinite(fbNum) && fbNum >= low && fbNum <= high) {
      return formatPowerForStorage(fbNum, fallback);
    }
    return formatPowerForStorage(high <= 0 ? high : low, fallback);
  }
  if (lo != null && Number.isFinite(lo)) return formatPowerForStorage(lo, fallback);
  if (hi != null && Number.isFinite(hi)) return formatPowerForStorage(hi, fallback);
  return fallback;
};

/** Describe active power inputs & bounds for a selected lens product (matches Grid rules). */
export const getManualPowerConfig = (product) => {
  const categoryName = getProductCategoryName(product);
  const isProgressive = isProgressiveProduct(product);
  const isBifocal = isBifocalProduct(product);
  const isAddCategory = isProgressive || isBifocal;
  const showCyl = !isAddCategory;
  const showAdd = isAddCategory;
  const showEyeSelector = isProgressive;

  return {
    categoryName,
    isProgressive,
    isBifocal,
    isAddCategory,
    showCyl,
    showAdd,
    showEyeSelector,
    sphMin: product?.sphere_min ?? null,
    sphMax: product?.sphere_max ?? null,
    cylMin: product?.cyl_min ?? null,
    cylMax: product?.cyl_max ?? null,
    addMin: product?.add_min ?? null,
    addMax: product?.add_max ?? null,
  };
};

/** Default SPH/CYL/ADD/Eye values when a product is selected in Manual Add Stock. */
export const getInitialManualPowersForProduct = (product) => {
  const cfg = getManualPowerConfig(product);
  if (!product) {
    return { spherical: "0", cylindrical: "0", add: "", eye: "R" };
  }
  return {
    spherical: defaultPowerInBounds(cfg.sphMin, cfg.sphMax, "0"),
    cylindrical: cfg.showCyl ? defaultPowerInBounds(cfg.cylMin, cfg.cylMax, "0") : "0",
    add: cfg.showAdd ? defaultPowerInBounds(cfg.addMin, cfg.addMax, "1") : "",
    eye: "R",
  };
};

const isQuarterDiopterStep = (num) =>
  Math.abs(Math.round(num / 0.25) * 0.25 - num) < 1e-6;

const validateSinglePowerValue = (rawVal, label, { required, min, max }) => {
  const trimmed = String(rawVal ?? "").trim();
  if (!trimmed) {
    return required ? `${label} is required` : null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return `${label} must be a valid number`;
  }
  if (!isQuarterDiopterStep(num)) {
    return `${label} must be in 0.25 steps`;
  }
  const lo = min != null && min !== "" ? Number(min) : null;
  const hi = max != null && max !== "" ? Number(max) : null;
  if (lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi)) {
    const low = Math.min(lo, hi);
    const high = Math.max(lo, hi);
    if (num < low || num > high) {
      return `${label} must be between ${low} and ${high}`;
    }
  } else if (lo != null && Number.isFinite(lo) && num < lo) {
    return `${label} must be >= ${lo}`;
  } else if (hi != null && Number.isFinite(hi) && num > hi) {
    return `${label} must be <= ${hi}`;
  }
  return null;
};

/** Validate SPH / CYL / ADD according to the selected product category and power bounds. */
export const validateManualPowerFields = ({ product, spherical, cylindrical, add }) => {
  const cfg = getManualPowerConfig(product);
  const sphErr = validateSinglePowerValue(spherical, "SPH", {
    required: true,
    min: cfg.sphMin,
    max: cfg.sphMax,
  });
  if (sphErr) return sphErr;

  if (cfg.showCyl) {
    const cylErr = validateSinglePowerValue(cylindrical === "" ? "0" : cylindrical, "CYL", {
      required: false,
      min: cfg.cylMin,
      max: cfg.cylMax,
    });
    if (cylErr) return cylErr;
  }

  if (cfg.showAdd) {
    const addErr = validateSinglePowerValue(add, "ADD", {
      required: true,
      min: cfg.addMin,
      max: cfg.addMax,
    });
    if (addErr) return addErr;
  }

  return null;
};

/**
 * Build POST /inventory/items payload aligned with Initialize Stock (Grid),
 * including category_id, Type_id, eye-aware power slots, and null unused ADD/CYL.
 */
export const buildManualAddInventoryPayload = ({ form, product }) => {
  const cfg = getManualPowerConfig(product);
  const sph = formatPowerForStorage(form.spherical, "0");
  const cyl = cfg.showCyl ? formatPowerForStorage(form.cylindrical, "0") : "0";
  const addVal = cfg.showAdd ? formatPowerForStorage(form.add, "0") : null;
  const isLeftEye = cfg.isProgressive && String(form.eye || "").toUpperCase() === "L";

  const eyeFields = isLeftEye
    ? {
        rightEye: false,
        leftEye: true,
        rightSpherical: null,
        rightCylindrical: null,
        rightAdd: null,
        leftSpherical: sph,
        leftCylindrical: cyl,
        leftAdd: addVal,
      }
    : {
        rightEye: true,
        leftEye: false,
        rightSpherical: sph,
        rightCylindrical: cyl,
        rightAdd: addVal,
        leftSpherical: null,
        leftCylindrical: null,
        leftAdd: null,
      };

  const trimmedNotes = String(form.notes ?? "").trim();

  return {
    lens_id: parseInt(form.lens_id, 10),
    category_id: product?.category_id ? parseInt(product.category_id, 10) : null,
    Type_id: product?.Type_id ?? product?.type_id ? parseInt(product.Type_id ?? product.type_id, 10) : null,
    coating_id: form.coating_id ? parseInt(form.coating_id, 10) : null,
    location_id: parseInt(form.location_id, 10),
    tray_id: form.tray_id ? parseInt(form.tray_id, 10) : null,
    quantity: parseFloat(form.quantity),
    costPrice: parseFloat(form.costPrice),
    status: "AVAILABLE",
    ...eyeFields,
    notes: trimmedNotes || undefined,
  };
};
