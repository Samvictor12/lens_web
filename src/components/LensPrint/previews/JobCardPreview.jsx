import { useEffect, useState } from "react";
import QRCode from "qrcode";

/**
 * Job Card — 50 mm × 20 mm
 * Left: QR (orderNo) | Right: SO number, Lens Type, Ref, date (DD-MM-YYYY)
 */
export default function JobCardPreview({ data, qrDataUrl: qrProp }) {
  const [qr, setQr] = useState(qrProp || null);
  const orderNo = data?.orderNo || "SO-2026-087";
  const ref = data?.customerRefNo && data.customerRefNo !== "-" ? data.customerRefNo : "-";
  const dateStr = data?.orderDateDdMmYyyy || data?.orderDate || "";
  const lensType =
    (typeof data?.lensType === "string" && data.lensType !== "-" ? data.lensType : null) ||
    data?.procurementType ||
    data?.lensType?.name ||
    "STOCK";

  useEffect(() => {
    if (qrProp) {
      setQr(qrProp);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(orderNo, { width: 140, margin: 0, errorCorrectionLevel: "M" })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => {
        if (!cancelled) setQr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [orderNo, qrProp]);

  return (
    <div
      className="bg-white text-black shadow-md border border-gray-400 overflow-hidden select-none"
      style={{
        width: "50mm",
        height: "20mm",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "row",
        alignItems: "stretch",
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      <div
        style={{
          width: "18mm",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1mm",
          flexShrink: 0,
        }}
      >
        {qr ? (
          <img src={qr} alt="QR" style={{ width: "16mm", height: "16mm", imageRendering: "pixelated" }} />
        ) : (
          <div style={{ width: "16mm", height: "16mm", background: "#eee" }} />
        )}
      </div>
      <div
        style={{
          width: "0.4mm",
          background: "#333",
          flexShrink: 0,
          alignSelf: "stretch",
          margin: "1mm 0",
        }}
      />
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-evenly",
          padding: "1mm 2mm",
          minWidth: 0,
          lineHeight: 1.15,
        }}
      >
        <div style={{ fontSize: "7.5pt", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {orderNo}
        </div>
        <div style={{ fontSize: "5.5pt", fontWeight: 600, color: "#111", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          Type: {lensType}
        </div>
        <div style={{ fontSize: "5pt", color: "#333", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          Ref: {ref}
        </div>
        <div style={{ fontSize: "5pt", color: "#444", whiteSpace: "nowrap" }}>
          Date: {dateStr}
        </div>
      </div>
    </div>
  );
}

/** Format date as DD-MM-YYYY */
export function formatJobCardDate(d) {
  if (!d) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${now.getFullYear()}`;
  }
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return `${String(dt.getDate()).padStart(2, "0")}-${String(dt.getMonth() + 1).padStart(2, "0")}-${dt.getFullYear()}`;
}
