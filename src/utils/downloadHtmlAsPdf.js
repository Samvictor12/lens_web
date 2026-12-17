/**
 * Render an HTML print document (.sheet A4 pages) directly to a multi-page
 * A4 PDF file and trigger browser download without opening Chrome Print.
 */

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const IMAGE_WAIT_TIMEOUT_MS = 3000;

export function sanitizePdfFilename(name, fallback = "document") {
  const cleaned = String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\.pdf$/i, "");
  return `${cleaned || fallback}.pdf`;
}

async function waitForDocumentReady(doc, win) {
  try {
    if (doc?.fonts?.ready && typeof doc.fonts.ready.then === "function") {
      await Promise.race([
        doc.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    }
  } catch {
    /* ignore font readiness failure */
  }

  const imgs = Array.from(doc?.images || []);
  if (imgs.length === 0) return;

  await Promise.race([
    Promise.all(
      imgs.map(
        (img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                img.addEventListener("load", resolve, { once: true });
                img.addEventListener("error", resolve, { once: true });
              })
      )
    ),
    new Promise((resolve) => setTimeout(resolve, IMAGE_WAIT_TIMEOUT_MS)),
  ]);

  if (typeof win?.requestAnimationFrame === "function") {
    await new Promise((resolve) => win.requestAnimationFrame(() => resolve()));
  }
}

/**
 * Render HTML document into a downloadable A4 PDF without triggering window.print().
 * @param {string} html
 * @param {{ filename?: string, scale?: number }} [opts]
 * @returns {Promise<string>} Downloaded PDF filename
 */
export async function downloadHtmlAsPdf(html, opts = {}) {
  if (!html) {
    throw new Error("Nothing to export as PDF");
  }
  if (typeof document === "undefined") {
    throw new Error("PDF download is only available in the browser");
  }

  const safeName = sanitizePdfFilename(opts.filename);
  const scale = opts.scale ?? 2;

  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
    import("jspdf"),
    import("html2canvas"),
  ]);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:-99999px;top:0;width:210mm;height:1400px;border:0;opacity:0;pointer-events:none;background:#ffffff;";
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      throw new Error("Could not initialize PDF renderer frame");
    }

    doc.open();
    doc.write(html);
    doc.close();

    await waitForDocumentReady(doc, win);

    if (doc.body) {
      doc.body.style.background = "#ffffff";
      doc.body.style.padding = "0";
      doc.body.style.margin = "0";
    }

    const sheetNodes = Array.from(doc.querySelectorAll(".sheet"));
    const targets = sheetNodes.length > 0 ? sheetNodes : doc.body ? [doc.body] : [];
    if (targets.length === 0) {
      throw new Error("No printable sheet content found");
    }

    const pdf = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
      compress: true,
    });

    for (let idx = 0; idx < targets.length; idx += 1) {
      const sheet = targets[idx];
      sheet.style.margin = "0";
      sheet.style.border = "none";
      sheet.style.boxShadow = "none";

      const width = Math.max(1, Math.ceil(sheet.scrollWidth || sheet.getBoundingClientRect().width));
      const height = Math.max(1, Math.ceil(sheet.scrollHeight || sheet.getBoundingClientRect().height));

      const canvas = await html2canvas(sheet, {
        scale,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        width,
        height,
        windowWidth: width,
        windowHeight: height,
        scrollX: 0,
        scrollY: 0,
      });

      const imgData = canvas.toDataURL("image/png");
      if (idx > 0) pdf.addPage("a4", "portrait");

      // Preserve exact A4 sheet proportions while fitting inside 210 x 297 mm
      const aspectHeight = (canvas.height * A4_WIDTH_MM) / canvas.width;
      const drawHeight = aspectHeight > A4_HEIGHT_MM ? A4_HEIGHT_MM : aspectHeight;
      pdf.addImage(imgData, "PNG", 0, 0, A4_WIDTH_MM, drawHeight, undefined, "FAST");
    }

    pdf.save(safeName);
    return safeName;
  } finally {
    try {
      iframe.remove();
    } catch {
      /* ignore */
    }
  }
}
