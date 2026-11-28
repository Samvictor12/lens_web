import { useEffect, useState } from "react";
import {
  buildBarcodeArtworkDataUrl,
  resolveBarcodeLabelDimensions,
} from "@/utils/dispatchLabelPrint";
import { loadPrinterConfigMap } from "@/utils/jobCardPrint";

/**
 * DC Customer Barcode preview — dynamically sizes to configured label size (50×30, 60×20, 60×30, 75×50 mm).
 */
export default function BarcodeLabelPreview({ data, eye, dimensions = null }) {
  const [src, setSrc] = useState(null);
  const [resolvedDim, setResolvedDim] = useState(
    dimensions || data?.dimensions || null
  );

  useEffect(() => {
    let cancelled = false;

    async function generate() {
      let dim = dimensions || data?.dimensions;
      if (!dim) {
        try {
          const configs = await loadPrinterConfigMap();
          dim = resolveBarcodeLabelDimensions(configs?.BARCODE_LABEL);
        } catch (_) {
          dim = resolveBarcodeLabelDimensions();
        }
      }
      if (!cancelled) setResolvedDim(dim);

      const payload = data?.row
        ? data
        : { ...(data || {}), eye: eye || data?.eye || "R" };

      try {
        const url = await buildBarcodeArtworkDataUrl(payload, dim);
        if (!cancelled) setSrc(url);
      } catch (_) {
        if (!cancelled) setSrc(null);
      }
    }

    generate();
    return () => {
      cancelled = true;
    };
  }, [data, eye, dimensions]);

  const wMm = resolvedDim?.widthMm || 50;
  const hMm = resolvedDim?.heightMm || 30;

  return (
    <div
      className="bg-white shadow-md border border-gray-300 overflow-hidden select-none transition-all"
      style={{ width: `${wMm}mm`, height: `${hMm}mm` }}
    >
      {src && (
        <img
          src={src}
          alt="Barcode label preview"
          style={{ width: `${wMm}mm`, height: `${hMm}mm`, display: "block" }}
        />
      )}
    </div>
  );
}
