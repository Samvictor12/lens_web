import { Download } from "lucide-react";

const COPIED = [
  "display",
  "flexDirection",
  "flexWrap",
  "alignItems",
  "justifyContent",
  "gap",
  "gridTemplateColumns",
  "gridTemplateRows",
  "boxSizing",
  "width",
  "height",
  "minWidth",
  "minHeight",
  "maxWidth",
  "maxHeight",
  "padding",
  "margin",
  "border",
  "borderRadius",
  "backgroundColor",
  "color",
  "font",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "textAlign",
  "whiteSpace",
  "overflow",
  "opacity",
  "boxShadow",
  "position",
];

function copyPaint(source, target) {
  const computed = window.getComputedStyle(source);
  const rect = source.getBoundingClientRect();
  for (const prop of COPIED) {
    target.style[prop] = computed[prop];
  }
  if (rect.width) target.style.width = `${rect.width}px`;
  if (rect.height) target.style.height = `${rect.height}px`;
  const sourceChildren = source.children;
  const targetChildren = target.children;
  const count = Math.min(sourceChildren.length, targetChildren.length);
  for (let i = 0; i < count; i += 1) {
    copyPaint(sourceChildren[i], targetChildren[i]);
  }
}

/**
 * Client PNG of a report block. Nodes marked data-export-ignore are omitted.
 * Filename includes the as-of day when it is YYYY-MM-DD.
 */
export async function downloadReportPng(node, { filename = "report", asOf } = {}) {
  if (!node || typeof document === "undefined") return;
  const width = Math.max(1, Math.ceil(node.scrollWidth || node.getBoundingClientRect().width));
  const height = Math.max(1, Math.ceil(node.scrollHeight || node.getBoundingClientRect().height));
  const clone = node.cloneNode(true);
  copyPaint(node, clone);
  clone.querySelectorAll("[data-export-ignore]").forEach((el) => el.remove());

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;background:#ffffff">${new XMLSerializer().serializeToString(clone)}</div></foreignObject></svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(image, 0, 0, width, height);
    const day = typeof asOf === "string" && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : "";
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = day ? `${filename}-${day}.png` : `${filename}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    /* A failed capture must not leave a broken download. */
  }
}

export function ReportDownloadButton({ onClick, label = "Download", floating = false }) {
  return (
    <button
      type="button"
      data-export-ignore
      aria-label={label}
      onClick={onClick}
      className={
        floating
          ? "pointer-events-none absolute right-3 top-0 z-20 inline-flex h-7 w-7 -translate-y-[35%] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 opacity-0 shadow-sm transition hover:text-slate-800 group-hover:pointer-events-auto group-hover:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
          : "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800"
      }
    >
      <Download className="h-3.5 w-3.5" />
    </button>
  );
}
