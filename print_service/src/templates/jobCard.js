const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { PNG } = require('pngjs');

function tsplSafe(value) {
  return String(value || '-').replace(/"/g, "'");
}

/**
 * Job Card in TSPL. Left 15 mm is blank for a stapler.
 * Text cell size follows the label height.
 */
function buildJobCardTspl(info) {
  const orderNo = info.orderNo || '';
  const customerName = info.customerName || info.customer_name || '-';
  const ref = info.ref || info.customerRefNo || '-';
  const dateStr = info.dateStr || info.orderDate || '';
  const lensType = info.lensType || '-';
  const lensName = info.lensName || '-';
  const categoryName = info.categoryName || '-';
  const w = Number(info.widthMm) || 80;
  const h = Number(info.heightMm) || 25;
  const dpm = 8;
  const staple = Math.round(15 * dpm);
  const qrCell = h >= 32 ? 4 : h >= 24 ? 3 : 2;
  const qrDots = qrCell * 25;
  const textX = staple + qrDots + 16;
  const line = Math.max(14, Math.round(((h * dpm) - 16) / 7));
  const y0 = 8;
  const mult = h >= 32 ? 2 : 1;

  return (
    `SIZE ${w} mm, ${h} mm\r\n` +
    'GAP 2 mm, 0\r\n' +
    'DIRECTION 1\r\n' +
    'DENSITY 12\r\n' +
    'CLS\r\n' +
    `QRCODE ${staple},${y0},M,${qrCell},A,0,"${tsplSafe(orderNo)}"\r\n` +
    `BAR ${staple + qrDots + 6},${y0},2,${Math.max(20, Math.round(h * dpm) - 16)}\r\n` +
    `TEXT ${textX},${y0},"0",0,${mult},${mult},"${tsplSafe(orderNo)}"\r\n` +
    `TEXT ${textX},${y0 + line},"0",0,1,1,"Cust: ${tsplSafe(customerName)}"\r\n` +
    `TEXT ${textX},${y0 + line * 2},"0",0,1,1,"Lens: ${tsplSafe(lensName)}"\r\n` +
    `TEXT ${textX},${y0 + line * 3},"0",0,1,1,"Category: ${tsplSafe(categoryName)}"\r\n` +
    `TEXT ${textX},${y0 + line * 4},"0",0,1,1,"Type: ${tsplSafe(lensType)}"\r\n` +
    `TEXT ${textX},${y0 + line * 5},"0",0,1,1,"Ref: ${tsplSafe(ref)}"\r\n` +
    `TEXT ${textX},${y0 + line * 6},"0",0,1,1,"Date: ${tsplSafe(dateStr)}"\r\n` +
    'PRINT 1\r\n'
  );
}

/**
 * Job Card for ESC/POS thermal printers (auto-cut).
 * Left margin approximates the 15 mm stapler gap. All text is bold.
 */
function buildJobCardEscPos(info) {
  const no = String(info.orderNo || '').trim();
  const cust = String(info.customerName || info.customer_name || '-').trim();
  const rf = String(info.ref || info.customerRefNo || '-').trim();
  const dt = String(info.dateStr || info.orderDate || '').trim();
  const tp = String(info.lensType || '-').trim();
  const lens = String(info.lensName || '-').trim();
  const category = String(info.categoryName || '-').trim();
  const heightMm = Number(info.heightMm) || 25;
  const qrModule = heightMm >= 32 ? 6 : heightMm >= 24 ? 5 : 4;

  const parts = [];

  // Initialize, bold + double-strike so thermal output stays dark
  parts.push(Buffer.from([0x1b, 0x40]));
  parts.push(Buffer.from([0x1b, 0x45, 0x01]));
  parts.push(Buffer.from([0x1b, 0x47, 0x01]));
  // Left margin ~15 mm at 203 dpi (120 dots)
  parts.push(Buffer.from([0x1d, 0x4c, 120, 0x00]));

  parts.push(Buffer.from([0x1b, 0x61, 0x00]));

  const qrLen = no.length + 3;
  const pL = qrLen & 0xff;
  const pH = (qrLen >> 8) & 0xff;
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, qrModule]));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]));
  parts.push(Buffer.from(no, 'ascii'));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]));

  const charScale = heightMm >= 32 ? 0x01 : 0x00;
  parts.push(Buffer.from([0x1d, 0x21, charScale]));
  const lines = [
    no,
    `Cust: ${cust}`,
    `Lens: ${lens}`,
    `Category: ${category}`,
    `Type: ${tp}`,
    `Ref: ${rf}`,
    `Date: ${dt}`,
  ];
  for (const line of lines) {
    parts.push(Buffer.from(`${line}\n`, 'ascii'));
  }
  parts.push(Buffer.from([0x1d, 0x21, 0x00]));
  parts.push(Buffer.from([0x1b, 0x47, 0x00]));
  parts.push(Buffer.from([0x1b, 0x45, 0x00]));
  parts.push(Buffer.from([0x1b, 0x64, 0x03]));
  parts.push(Buffer.from([0x1d, 0x56, 0x42, 0x00]));

  return Buffer.concat(parts);
}

/**
 * Prepares GDI job data. Default label is 80 x 25 mm.
 */
async function prepareJobCardGdiJob(payload) {
  const orderNo = String(payload.orderNo || payload.qrValue || '').trim();
  let qrPath = '';
  if (orderNo) {
    try {
      const qrBuf = await QRCode.toBuffer(orderNo, {
        type: 'png',
        margin: 0,
        errorCorrectionLevel: 'M',
      });
      qrPath = path.join(os.tmpdir(), `mes-jc-qr-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
      fs.writeFileSync(qrPath, qrBuf);
    } catch (_) {}
  }

  return {
    docType: 'JOB_CARD',
    widthMm: Number(payload.widthMm || 80),
    heightMm: Number(payload.heightMm || 25),
    orderNo,
    customerName: String(payload.customerName || payload.customer_name || '-'),
    lensType: String(payload.lensType || '-'),
    lensName: String(payload.lensName || '-'),
    categoryName: String(payload.categoryName || '-'),
    customerRefNo: String(payload.customerRefNo || '-'),
    orderDate: String(payload.orderDate || ''),
    qrPath,
    cleanup: () => {
      if (qrPath) {
        try { fs.unlinkSync(qrPath); } catch (_) {}
      }
    },
  };
}

/**
 * Wrap a rendered job-card PNG as an ESC/POS raster plus cut.
 * The bitmap is already the selected label size, so the ticket
 * matches the USB layout instead of stacking QR above the text.
 */
function buildEscPosFromPng(pngBuffer) {
  const png = PNG.sync.read(pngBuffer);
  const widthBytes = Math.ceil(png.width / 8);
  const raster = Buffer.alloc(widthBytes * png.height);

  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (png.width * y + x) << 2;
      const lum = png.data[i] * 0.3 + png.data[i + 1] * 0.59 + png.data[i + 2] * 0.11;
      if (lum < 170) {
        const byteIndex = y * widthBytes + (x >> 3);
        raster[byteIndex] |= 0x80 >> (x & 7);
      }
    }
  }

  const xL = widthBytes & 0xff;
  const xH = (widthBytes >> 8) & 0xff;
  const yL = png.height & 0xff;
  const yH = (png.height >> 8) & 0xff;

  return Buffer.concat([
    Buffer.from([0x1b, 0x40]),
    Buffer.from([0x1b, 0x61, 0x00]),
    Buffer.from([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]),
    raster,
    Buffer.from([0x1b, 0x4a, 0x10]),
    Buffer.from([0x1d, 0x56, 0x42, 0x00]),
  ]);
}

module.exports = {
  buildJobCardTspl,
  buildJobCardEscPos,
  buildEscPosFromPng,
  prepareJobCardGdiJob,
};
