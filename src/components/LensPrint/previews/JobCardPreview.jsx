import { useEffect, useState } from "react";
import QRCode from "qrcode";

/**
 * Job Card — 80 × 20 / 25 / 35 mm.
 * Left 15 mm is blank for a stapler. Then QR (orderNo) and
 * order number, customer name, lens name, category, type, ref, date.
 * Type size follows the label height.
 */
export function resolveJobCardCustomerName(order) {
  const name =
    order?.customer?.name ||
    order?.customer_name ||
    order?.customerName ||
    "";
  const text = String(name).trim();
  return text || "-";
}

export default function JobCardPreview({ data, qrDataUrl: qrProp, widthMm = 80, heightMm = 25 }) {
  const [qr, setQr] = useState(qrProp || null);
  const orderNo = data?.orderNo || "SO-2026-087";
  const customerName = resolveJobCardCustomerName(data);
  const ref = data?.customerRefNo && data.customerRefNo !== "-" ? data.customerRefNo : "-";
  const dateStr = data?.orderDateDdMmYyyy || data?.orderDate || "";
  const lensType =
    (typeof data?.lensType === "string" && data.lensType !== "-" ? data.lensType : null) ||
    data?.procurementType ||
    data?.lensType?.name ||
    "STOCK";
  const lensName = data?.lensName || data?.lensProductName || "-";
  const categoryName = data?.categoryName || data?.category?.name || "-";

  const layout = jobCardLayout(widthMm, heightMm);

  useEffect(() => {
    if (qrProp) {
      setQr(qrProp);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(orderNo, { width: 180, margin: 0, errorCorrectionLevel: "M" })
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

  const lines = [
    { text: orderNo, weight: 700 },
    { text: `Cust: ${customerName}`, weight: 600 },
    { text: `Lens: ${lensName}`, weight: 600 },
    { text: `Category: ${categoryName}`, weight: 600 },
    { text: `Type: ${lensType}`, weight: 600 },
    { text: `Ref: ${ref}`, weight: 500 },
    { text: `Date: ${dateStr}`, weight: 500 },
  ];

  return (
    <div
      className="bg-white text-black shadow-md border border-gray-400 overflow-hidden select-none"
      style={{
        width: `${widthMm}mm`,
        height: `${heightMm}mm`,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "row",
        alignItems: "stretch",
        fontFamily: "Arial, Helvetica, sans-serif",
        color: "#000",
      }}
    >
      <div style={{ width: `${layout.stapleMm}mm`, flexShrink: 0 }} />
      <div
        style={{
          width: `${layout.qrMm}mm`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {qr ? (
          <img
            src={qr}
            alt="QR"
            style={{
              width: `${layout.qrMm}mm`,
              height: `${layout.qrMm}mm`,
              imageRendering: "pixelated",
            }}
          />
        ) : (
          <div style={{ width: `${layout.qrMm}mm`, height: `${layout.qrMm}mm`, background: "#eee" }} />
        )}
      </div>
      <div
        style={{
          width: "0.35mm",
          background: "#000",
          flexShrink: 0,
          alignSelf: "stretch",
          margin: `${layout.padY}mm 0.55mm`,
        }}
      />
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-evenly",
          padding: `${layout.padY}mm 0.8mm ${layout.padY}mm 0`,
          minWidth: 0,
          lineHeight: 1,
        }}
      >
        {lines.map((line, idx) => (
          <div
            key={`${idx}-${line.text}`}
            style={{
              fontSize: `${line.weight >= 700 ? layout.orderMm : layout.bodyMm}mm`,
              fontWeight: line.weight,
              color: "#000",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {line.text}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Shared millimetre layout so preview, Chrome, and the print service match. */
export function jobCardLayout(widthMm = 80, heightMm = 25) {
  const w = Number(widthMm) || 80;
  const h = Number(heightMm) || 25;
  const stapleMm = 15;
  const padY = Math.max(0.35, h * 0.025);
  // Cap QR at 17.5 mm so taller labels (25/35 mm) preserve width for larger text.
  const qrMm = Math.min(17.5, Math.max(8, h - padY * 2));
  const lineH = (h - padY * 2) / 7;
  return {
    widthMm: w,
    heightMm: h,
    stapleMm,
    padY,
    qrMm,
    lineH,
    orderMm: lineH * 0.9,
    bodyMm: lineH * 0.8,
  };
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
