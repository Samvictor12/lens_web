const http = require('http');
const { listPrinters, sendRawBytes, printGdiDocument, renderJobCardPng, isNetworkTarget, sendTcpRaw, parseNetworkTarget } = require('./windowsPrint');
const { buildJobCardTspl, buildJobCardEscPos, buildEscPosFromPng, prepareJobCardGdiJob } = require('./templates/jobCard');
const { prepareBarcodeLabelJob } = require('./templates/barcodeLabel');
const { prepareCustomerCardJob } = require('./templates/customerCard');

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function createServer(port = 9333) {
  const server = http.createServer(async (req, res) => {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url, `http://localhost:${port}`);
    const pathname = url.pathname;

    try {
      // ── GET /health ──
      if (req.method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'LensPrintService',
          version: '1.0.0',
          port,
        });
      }

      // ── GET /api/printers ──
      if (req.method === 'GET' && pathname === '/api/printers') {
        const { printers, details } = await listPrinters();
        return sendJson(res, 200, { printers, details, status: 200 });
      }

      // ── POST /api/print/document ──
      if (req.method === 'POST' && pathname === '/api/print/document') {
        const body = await parseJsonBody(req);
        const printerName = body.printerName;
        const printType = body.printType;
        const payload = body.payload || {};

        if (!printerName) {
          return sendJson(res, 400, { message: 'printerName is required', status: 400 });
        }

        if (printType === 'JOB_CARD') {
          const cardInfo = {
            orderNo: payload.orderNo || payload.qrValue || '',
            customerName: payload.customerName || payload.customer_name || '-',
            ref: payload.customerRefNo || '-',
            dateStr: payload.orderDate || '',
            lensType: payload.lensType || '-',
            lensName: payload.lensName || '-',
            categoryName: payload.categoryName || '-',
            widthMm: payload.widthMm || 80,
            heightMm: payload.heightMm || 25,
          };

          // IP / Wi-Fi: draw the same 80 mm picture as USB, then send it as a raster.
          if (isNetworkTarget(printerName)) {
            const { host, port } = parseNetworkTarget(printerName);
            const job = await prepareJobCardGdiJob(payload);
            try {
              const png = await renderJobCardPng(job);
              await sendTcpRaw(host, port, buildEscPosFromPng(png));
            } finally {
              job.cleanup();
            }
            return sendJson(res, 200, { message: 'Job Card printed via Network TCP', status: 200 });
          }

          // Case 2: Windows Printer Driver -> GDI at the selected 80 mm label size
          const job = await prepareJobCardGdiJob(payload);
          try {
            await printGdiDocument(printerName, job, 'Job-Card');
          } catch (gdiErr) {
            // Raw fallback still uses the same picture, then TSPL, then stacked text.
            try {
              const png = await renderJobCardPng(job);
              await sendRawBytes(printerName, buildEscPosFromPng(png), 'Job-Card');
            } catch (_) {
              try {
                const tspl = buildJobCardTspl(cardInfo);
                await sendRawBytes(printerName, tspl, 'Job-Card');
              } catch (_) {
                const escPos = buildJobCardEscPos(cardInfo);
                await sendRawBytes(printerName, escPos, 'Job-Card');
              }
            }
          } finally {
            job.cleanup();
          }
          return sendJson(res, 200, { message: 'Job Card printed', status: 200 });
        }

        if (printType === 'BARCODE_LABEL') {
          const widthMm = payload.widthMm || 50;
          const heightMm = payload.heightMm || 30;
          const job = await prepareBarcodeLabelJob(payload, widthMm, heightMm);
          try {
            await printGdiDocument(printerName, job, 'Barcode-Label');
          } finally {
            job.cleanup();
          }
          return sendJson(res, 200, { message: 'Barcode label printed', status: 200 });
        }

        if (printType === 'AUTHENTICITY_CARD' || printType === 'LENS_SPECIFICATION') {
          const job = await prepareCustomerCardJob(payload);
          try {
            await printGdiDocument(printerName, job, 'DC-Customer-Card');
          } finally {
            job.cleanup();
          }
          return sendJson(res, 200, { message: 'DC Customer Card printed', status: 200 });
        }

        return sendJson(res, 400, { message: `Unsupported printType: ${printType}`, status: 400 });
      }

      // ── POST /api/printers/test-print ──
      if (req.method === 'POST' && pathname === '/api/printers/test-print') {
        const body = await parseJsonBody(req);
        const printerName = body.printerName;
        const printType = body.printType || 'BARCODE_LABEL';

        if (!printerName) {
          return sendJson(res, 400, { message: 'printerName is required', status: 400 });
        }

        const dummyPayload = {
          orderNo: 'SO-TEST-001',
          lensLine: 'Lens name: TEST LENS 1.56',
          coating: 'Hard Coat',
          category: 'Single Vision',
          customerName: 'Test Customer',
          ptName: 'Test Pt',
          customerRefNo: 'REF-001',
          orderDate: new Date().toLocaleDateString('en-GB'),
          showAdd: false,
          eyes: [{ eye: 'R', sph: '-1.00', cyl: '0.00', axis: '0', add: '0.00', fh: '70' }],
        };

        if (printType === 'JOB_CARD') {
          const testCard = {
            orderNo: 'SO-TEST-001',
            customerName: 'Eagle Vision Optical',
            ref: 'REF-TEST',
            dateStr: '29/09/2026',
            lensType: 'STOCK',
            lensName: 'ECO SV BLUCUT CLAIRITE',
            categoryName: 'Single Vision',
            widthMm: Number(body.widthMm || 80),
            heightMm: Number(body.heightMm || 25),
          };
          if (isNetworkTarget(printerName)) {
            const { host, port } = parseNetworkTarget(printerName);
            const job = await prepareJobCardGdiJob({
              orderNo: testCard.orderNo,
              customerName: testCard.customerName,
              customerRefNo: testCard.ref,
              orderDate: testCard.dateStr,
              lensType: testCard.lensType,
              lensName: testCard.lensName,
              categoryName: testCard.categoryName,
              widthMm: testCard.widthMm,
              heightMm: testCard.heightMm,
            });
            try {
              const png = await renderJobCardPng(job);
              await sendTcpRaw(host, port, buildEscPosFromPng(png));
            } finally {
              job.cleanup();
            }
          } else {
            const job = await prepareJobCardGdiJob({
              orderNo: testCard.orderNo,
              customerName: testCard.customerName,
              customerRefNo: testCard.ref,
              orderDate: testCard.dateStr,
              lensType: testCard.lensType,
              lensName: testCard.lensName,
              categoryName: testCard.categoryName,
              widthMm: testCard.widthMm,
              heightMm: testCard.heightMm,
            });
            try {
              await printGdiDocument(printerName, job, 'Test-JobCard');
            } catch (_) {
              try {
                const png = await renderJobCardPng(job);
                await sendRawBytes(printerName, buildEscPosFromPng(png), 'Test-JobCard');
              } catch (_) {
                const escPos = buildJobCardEscPos(testCard);
                await sendRawBytes(printerName, escPos, 'Test-JobCard');
              }
            } finally {
              job.cleanup();
            }
          }
        } else if (printType === 'AUTHENTICITY_CARD' || printType === 'LENS_SPECIFICATION') {
          const job = await prepareCustomerCardJob(dummyPayload);
          try {
            await printGdiDocument(printerName, job, 'Test-Customer-Card');
          } finally {
            job.cleanup();
          }
        } else {
          const widthMm = Number(body.widthMm || 50);
          const heightMm = Number(body.heightMm || 30);
          const job = await prepareBarcodeLabelJob(dummyPayload, widthMm, heightMm);
          try {
            await printGdiDocument(printerName, job, 'Test-Barcode');
          } finally {
            job.cleanup();
          }
        }

        return sendJson(res, 200, { message: `Test print sent to ${printerName}`, status: 200 });
      }

      // ── POST /api/barcode/generateAndPrintBulk ──
      if (req.method === 'POST' && pathname === '/api/barcode/generateAndPrintBulk') {
        const body = await parseJsonBody(req);
        const printerName = (body.printerName && (body.printerName.Printer_name || body.printerName)) || '';
        if (!printerName) {
          return sendJson(res, 400, { message: 'printerName is required', status: 400 });
        }

        const serials = Array.isArray(body.barcodeSerial) ? body.barcodeSerial : [body.barcodeSerial || ''];
        for (const s of serials) {
          const tspl = buildJobCardTspl({
            orderNo: s,
            ref: body.topLabel || '-',
            dateStr: new Date().toLocaleDateString('en-GB'),
            widthMm: Number(body.widthMm || 80),
            heightMm: Number(body.heightMm || 25),
          });
          await sendRawBytes(printerName, tspl, 'Bulk-Barcode');
        }
        return sendJson(res, 200, { message: 'Bulk barcodes printed', status: 200 });
      }

      return sendJson(res, 404, { message: 'Not Found', status: 404 });
    } catch (err) {
      console.error(`[LensPrintService] Error handling ${pathname}:`, err.message);
      return sendJson(res, 500, { message: err.message || 'Internal Server Error', status: 500 });
    }
  });

  return server;
}

module.exports = {
  createServer,
};
