const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const os = require('os');

/**
 * 50mm x 20mm Job Card (TSPL Label format).
 */
function buildJobCardTspl(orderNo, ref, dateStr, lensType = '-') {
  const refSafe = String(ref || '-').replace(/"/g, "'");
  const noSafe = String(orderNo || '').replace(/"/g, "'");
  const dtSafe = String(dateStr || '').replace(/"/g, "'");
  const typeSafe = String(lensType || '-').replace(/"/g, "'");

  return (
    'SIZE 50 mm, 20 mm\r\n' +
    'GAP 2 mm, 0\r\n' +
    'DIRECTION 1\r\n' +
    'CLS\r\n' +
    `QRCODE 20,15,M,4,A,0,"${noSafe}"\r\n` +
    'BAR 150,10,2,140\r\n' +
    `TEXT 165,15,"0",0,1,1,"${noSafe}"\r\n` +
    `TEXT 165,52,"0",0,1,1,"Type: ${typeSafe}"\r\n` +
    `TEXT 165,88,"0",0,1,1,"Ref: ${refSafe}"\r\n` +
    `TEXT 165,120,"0",0,1,1,"Date: ${dtSafe}"\r\n` +
    'PRINT 1\r\n'
  );
}

/**
 * 50mm x 20mm Job Card (ESC/POS Continuous Thermal Paper with Auto-Cut).
 * Supports PSF-KP307 and standard 80mm/58mm ESC/POS thermal printers.
 */
function buildJobCardEscPos(orderNo, ref, dateStr, lensType = '-') {
  const no = String(orderNo || '').trim();
  const rf = String(ref || '-').trim();
  const dt = String(dateStr || '').trim();
  const tp = String(lensType || '-').trim();

  const parts = [];

  // 1. Initialize printer: ESC @ (1B 40)
  parts.push(Buffer.from([0x1b, 0x40]));

  // 2. Alignment Center for QR: ESC a 1 (1B 61 01)
  parts.push(Buffer.from([0x1b, 0x61, 0x01]));

  // 3. ESC/POS Standard 2D QR Code (Model 2, size 5, Error correction M)
  const qrLen = no.length + 3;
  const pL = qrLen & 0xff;
  const pH = (qrLen >> 8) & 0xff;
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05]));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]));
  parts.push(Buffer.from(no, 'ascii'));
  parts.push(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]));

  // 4. Left align for text: ESC a 0 (1B 61 00)
  parts.push(Buffer.from([0x1b, 0x61, 0x00]));

  // 5. Line 1: Order No (Bold ON, Double height)
  parts.push(Buffer.from([0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01]));
  parts.push(Buffer.from(`  ${no}\n`, 'ascii'));
  parts.push(Buffer.from([0x1b, 0x45, 0x00, 0x1d, 0x21, 0x00]));

  // 6. Line 2: Type
  parts.push(Buffer.from([0x1b, 0x45, 0x01]));
  parts.push(Buffer.from(`  Type: ${tp}\n`, 'ascii'));
  parts.push(Buffer.from([0x1b, 0x45, 0x00]));

  // 7. Line 3: Ref
  parts.push(Buffer.from(`  Ref:  ${rf}\n`, 'ascii'));

  // 8. Line 4: Date
  parts.push(Buffer.from(`  Date: ${dt}\n`, 'ascii'));

  // 9. Feed 3 lines: ESC d 3 (1B 64 03)
  parts.push(Buffer.from([0x1b, 0x64, 0x03]));

  // 10. Auto-cut paper: GS V 'B' 0 (1D 56 42 00)
  parts.push(Buffer.from([0x1d, 0x56, 0x42, 0x00]));

  return Buffer.concat(parts);
}

/**
 * Prepares GDI job data for Windows Driver printing (50 x 20 mm).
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
    widthMm: Number(payload.widthMm || 50),
    heightMm: Number(payload.heightMm || 20),
    orderNo,
    lensType: String(payload.lensType || '-'),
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

module.exports = {
  buildJobCardTspl,
  buildJobCardEscPos,
  prepareJobCardGdiJob,
};
