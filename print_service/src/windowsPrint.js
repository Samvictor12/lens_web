const { execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const os = require('os');
const fs = require('fs');

const execFileAsync = promisify(execFile);

// ── C# P/Invoke helper for WinSpool RAW printing ──────────────────────────────
const RAW_CSHARP = `
using System;
using System.Runtime.InteropServices;
public class LensRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);
}
`;

function decodeStatus(status) {
  if (!status || status === 0) return 'Ready';
  const statuses = [];
  if (status & 0x00000001) statuses.push('Paused');
  if (status & 0x00000002) statuses.push('Error');
  if (status & 0x00000004) statuses.push('Pending Deletion');
  if (status & 0x00000008) statuses.push('Paper Jam');
  if (status & 0x00000010) statuses.push('Paper Out');
  if (status & 0x00000020) statuses.push('Paper Problem');
  if (status & 0x00000040) statuses.push('Out of Memory');
  if (status & 0x00000080) statuses.push('Offline');
  if (status & 0x00000100) statuses.push('IO Active');
  if (status & 0x00000200) statuses.push('Busy');
  if (status & 0x00000400) statuses.push('Printing');
  if (status & 0x00000800) statuses.push('Output Bin Full');
  if (status & 0x00001000) statuses.push('Not Available');
  if (status & 0x00002000) statuses.push('Waiting');
  if (status & 0x00004000) statuses.push('Processing');
  if (status & 0x00008000) statuses.push('Initializing');
  if (status & 0x00010000) statuses.push('Warming Up');
  if (status & 0x00020000) statuses.push('Toner Low');
  if (status & 0x00040000) statuses.push('No Toner');
  if (status & 0x00080000) statuses.push('Page Punt');
  if (status & 0x00100000) statuses.push('User Intervention Required');
  if (status & 0x00200000) statuses.push('Out of Paper');
  if (status & 0x00400000) statuses.push('Door Open');
  return statuses.length > 0 ? statuses.join(', ') : `Status (${status})`;
}

/**
 * Enumerate all local and networked Windows printers with live status.
 */
async function listPrinters() {
  const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $printers = Get-CimInstance Win32_Printer | Select-Object Name, PrinterStatus, WorkOffline, ExtendedPrinterStatus, DetectedErrorState
  $result = @()
  foreach ($p in $printers) {
    $statusCode = 0
    if ($p.WorkOffline) { $statusCode = $statusCode -bor 0x00000080 }
    if ($p.ExtendedPrinterStatus -eq 1) { $statusCode = 0 } # Other
    elseif ($p.ExtendedPrinterStatus -eq 2) { $statusCode = 0 } # Unknown
    elseif ($p.ExtendedPrinterStatus -eq 3) { $statusCode = 0 } # Idle / Ready
    elseif ($p.ExtendedPrinterStatus -eq 4) { $statusCode = $statusCode -bor 0x00000400 } # Printing
    elseif ($p.ExtendedPrinterStatus -eq 5) { $statusCode = $statusCode -bor 0x00000100 } # Warmup
    elseif ($p.ExtendedPrinterStatus -eq 7) { $statusCode = $statusCode -bor 0x00000080 } # Offline
    elseif ($p.ExtendedPrinterStatus -eq 8) { $statusCode = $statusCode -bor 0x00000001 } # Paused
    elseif ($p.ExtendedPrinterStatus -eq 9) { $statusCode = $statusCode -bor 0x00000002 } # Error
    elseif ($p.ExtendedPrinterStatus -eq 10) { $statusCode = $statusCode -bor 0x00000100 } # Busy
    elseif ($p.ExtendedPrinterStatus -eq 11) { $statusCode = $statusCode -bor 0x00100000 } # Intervention
    elseif ($p.ExtendedPrinterStatus -eq 12) { $statusCode = $statusCode -bor 0x00000010 } # Paper Out
    elseif ($p.ExtendedPrinterStatus -eq 13) { $statusCode = $statusCode -bor 0x00000008 } # Paper Jam
    elseif ($p.ExtendedPrinterStatus -eq 14) { $statusCode = $statusCode -bor 0x00400000 } # Door Open
    $result += [PSCustomObject]@{
      name = $p.Name
      status_code = $statusCode
      work_offline = [bool]$p.WorkOffline
    }
  }
  $result | ConvertTo-Json -Compress
} catch {
  Write-Output "[]"
}
`;

  try {
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 8000 });
    const parsed = JSON.parse(stdout.trim() || '[]');
    const list = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    const details = list.map((item) => ({
      name: item.name,
      status_code: item.status_code || 0,
      status: decodeStatus(item.status_code),
    }));
    const printers = details.map((d) => d.name);
    return { printers, details };
  } catch (err) {
    return { printers: [], details: [] };
  }
}

const net = require('net');

function isNetworkTarget(target) {
  if (!target || typeof target !== 'string') return false;
  const trimmed = target.trim();
  return /^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?$/.test(trimmed) || /^[a-zA-Z0-9.-]+:\d+$/.test(trimmed);
}

function parseNetworkTarget(target, defaultPort = 9100) {
  const parts = target.trim().split(':');
  return {
    host: parts[0],
    port: parts[1] ? parseInt(parts[1], 10) : defaultPort,
  };
}

function sendTcpRaw(host, port, data, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let handled = false;

    socket.setTimeout(timeoutMs);

    socket.connect(port, host, () => {
      socket.write(data, () => {
        socket.end();
        handled = true;
        resolve(true);
      });
    });

    socket.on('error', (err) => {
      if (!handled) {
        handled = true;
        socket.destroy();
        reject(new Error(`TCP Print failed to ${host}:${port}: ${err.message}`));
      }
    });

    socket.on('timeout', () => {
      if (!handled) {
        handled = true;
        socket.destroy();
        reject(new Error(`TCP Print connection to ${host}:${port} timed out after ${timeoutMs}ms`));
      }
    });
  });
}

/**
 * Validates if the target printer is available and online.
 */
async function checkPrinterStatus(printerName) {
  if (!printerName) {
    throw new Error('Printer name is required.');
  }
  if (isNetworkTarget(printerName)) {
    return { name: printerName, status_code: 0, status: 'Network TCP' };
  }
  const { details } = await listPrinters();
  const match = details.find((p) => p.name.toLowerCase() === printerName.toLowerCase());
  if (!match) {
    throw new Error(`Printer "${printerName}" not found on this machine. Please check Windows Printers.`);
  }
  if (match.status_code & 0x00000080) {
    throw new Error(`Printer "${printerName}" is Offline. Please check the cable / power.`);
  }
  if (match.status_code & 0x00000010 || match.status_code & 0x00200000) {
    throw new Error(`Printer "${printerName}" is Out of Paper / Labels.`);
  }
  if (match.status_code & 0x00000008) {
    throw new Error(`Printer "${printerName}" has a Paper Jam.`);
  }
  if (match.status_code & 0x00400000) {
    throw new Error(`Printer "${printerName}" Door / Cover is Open.`);
  }
  if (match.status_code & 0x00000002) {
    throw new Error(`Printer "${printerName}" is in an Error state.`);
  }
  return match;
}

/**
 * Send RAW bytes directly to printer via WinSpool (TSPL / ZPL).
 */
async function sendRawBytes(printerName, rawData, docName = 'Lens-Print-Job') {
  await checkPrinterStatus(printerName);

  const rawBytes = Buffer.isBuffer(rawData) ? rawData : Buffer.from(String(rawData), 'utf8');

  if (isNetworkTarget(printerName)) {
    const { host, port } = parseNetworkTarget(printerName);
    await sendTcpRaw(host, port, rawBytes);
    return;
  }

  const tempRawPath = path.join(os.tmpdir(), `lens-raw-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
  fs.writeFileSync(tempRawPath, rawBytes);

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
${RAW_CSHARP}
"@

function Send-RawFile([string]$printer, [string]$filePath, [string]$docTitle) {
  $bytes = [System.IO.File]::ReadAllBytes($filePath)
  $hPrinter = [IntPtr]::Zero
  if (-not [LensRawPrinter]::OpenPrinter($printer, [ref]$hPrinter, [IntPtr]::Zero)) {
    throw "Failed to open printer: $printer"
  }
  $di = New-Object LensRawPrinter+DOCINFOA
  $di.pDocName = $docTitle
  $di.pDataType = "RAW"
  try {
    if (-not [LensRawPrinter]::StartDocPrinter($hPrinter, 1, $di)) { throw "StartDocPrinter failed" }
    if (-not [LensRawPrinter]::StartPagePrinter($hPrinter)) { throw "StartPagePrinter failed" }
    $pUnmanaged = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
    try {
      [System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $pUnmanaged, $bytes.Length)
      $written = 0
      if (-not [LensRawPrinter]::WritePrinter($hPrinter, $pUnmanaged, $bytes.Length, [ref]$written)) {
        throw "WritePrinter failed to send data to spooler"
      }
    } finally {
      [System.Runtime.InteropServices.Marshal]::FreeHGlobal($pUnmanaged)
    }
    [LensRawPrinter]::EndPagePrinter($hPrinter) | Out-Null
    [LensRawPrinter]::EndDocPrinter($hPrinter) | Out-Null
  } finally {
    [LensRawPrinter]::ClosePrinter($hPrinter) | Out-Null
  }
}

Send-RawFile "${printerName.replace(/"/g, '`"')}" "${tempRawPath.replace(/"/g, '`"')}" "${docName.replace(/"/g, '`"')}"
`;

  try {
    await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 10000 });
  } catch (err) {
    const msg = err.stderr || err.stdout || err.message;
    throw new Error(`Printer Spooler Error: ${msg.trim()}`);
  } finally {
    try { fs.unlinkSync(tempRawPath); } catch (_) {}
  }
}

/**
 * Render and print document via Windows GDI (System.Drawing).
 * Supports exact card layouts, meta fields, tables, borders, and QR code.
 */
async function printGdiDocument(printerName, jobData, docName = 'Lens-GDI-Doc') {
  await checkPrinterStatus(printerName);

  const jobJsonPath = path.join(os.tmpdir(), `lens-gdi-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(jobJsonPath, JSON.stringify(jobData), 'utf8');

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Draw-LensDocument([string]$printer, [string]$jsonPath, [string]$docTitle) {
  $raw = [System.IO.File]::ReadAllText($jsonPath)
  $job = $raw | ConvertFrom-Json

  $wMm = [double]$job.widthMm
  $hMm = [double]$job.heightMm
  if ($wMm -lt 10) { $wMm = 84 }
  if ($hMm -lt 10) { $hMm = 55 }

  $isCard = ($job.docType -eq 'AUTHENTICITY_CARD')
  $isLabel = ($job.docType -eq 'BARCODE_LABEL')
  $isJobCard = ($job.docType -eq 'JOB_CARD')

  # Determine physical paper size (Hundredths of an inch)
  # Card printers feed CR80 in portrait (55mm wide x 84mm high).
  $paperWMm = if ($isCard) { 55.0 } else { $wMm }
  $paperHMm = if ($isCard) { 84.0 } else { $hMm }
  $wHu = [int][Math]::Round($paperWMm * 100.0 / 25.4)
  $hHu = [int][Math]::Round($paperHMm * 100.0 / 25.4)

  $pd = New-Object System.Drawing.Printing.PrintDocument
  $pd.PrinterSettings.PrinterName = $printer
  if (-not $pd.PrinterSettings.IsValid) { throw "Printer is not valid or offline: $printer" }

  $pd.DocumentName = $docTitle
  $pd.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
  $pd.DefaultPageSettings.Landscape = $false
  $pd.OriginAtMargins = $true

  # Match printer driver paper form if present, or assign custom size
  $matchedPaper = $null
  try {
    foreach ($ps in $pd.PrinterSettings.PaperSizes) {
      if ([Math]::Abs($ps.Width - $wHu) -le 15 -and [Math]::Abs($ps.Height - $hHu) -le 15) {
        $matchedPaper = $ps
        break
      }
    }
  } catch {}
  if ($matchedPaper -ne $null) {
    $pd.DefaultPageSettings.PaperSize = $matchedPaper
  } else {
    $pd.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize("CustomSize", $wHu, $hHu)
  }

  $handler = {
    param($sender, $e)
    $g = $e.Graphics
    $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
    # Solid black glyphs. Anti-alias draws gray edges that thermal and card printers print light.
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighSpeed
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
    $g.Clear([System.Drawing.Color]::White)

    # For Card: rotate 90 degrees to map 84x55mm artwork onto physical 55x84mm CR80 feed
    if ($isCard) {
      $g.TranslateTransform(55.0, 0)
      $g.RotateTransform(90)
    }

    if ($isJobCard) {
      # Left 15 mm stays blank so the label can be stapled.
      $stapleMm = 15.0
      $padY = [Math]::Max(0.5, $hMm * 0.05)
      $qrSize = [Math]::Max(8.0, $hMm - (2.0 * $padY))
      $qrX = $stapleMm
      $qrY = ($hMm - $qrSize) / 2.0
      if ($job.qrPath -and (Test-Path $job.qrPath)) {
        $qrImg = [System.Drawing.Image]::FromFile($job.qrPath)
        $g.DrawImage($qrImg, [float]$qrX, [float]$qrY, [float]$qrSize, [float]$qrSize)
        $qrImg.Dispose()
      }

      $divX = $qrX + $qrSize + 1.0
      $penDiv = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 0.35)
      $g.DrawLine($penDiv, [float]$divX, [float]$padY, [float]$divX, [float]($hMm - $padY))
      $penDiv.Dispose()

      $textX = $divX + 1.3
      $maxTextW = [Math]::Max(8.0, $wMm - $textX - 1.0)
      $lineH = ($hMm - (2.0 * $padY)) / 7.0
      $orderSize = [Math]::Max(1.3, $lineH * 0.72)
      $bodySize = [Math]::Max(1.05, $lineH * 0.58)
      $fontOrder = New-Object System.Drawing.Font("Arial", [float]$orderSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
      $fontBody = New-Object System.Drawing.Font("Arial", [float]$bodySize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
      $brush = [System.Drawing.Brushes]::Black
      $sf = New-Object System.Drawing.StringFormat
      $sf.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
      $sf.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap
      $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

      $lines = @(
        $job.orderNo,
        ("Cust: " + $job.customerName),
        ("Lens: " + $job.lensName),
        ("Category: " + $job.categoryName),
        ("Type: " + $job.lensType),
        ("Ref: " + $job.customerRefNo),
        ("Date: " + $job.orderDate)
      )
      for ($i = 0; $i -lt $lines.Count; $i++) {
        $font = if ($i -eq 0) { $fontOrder } else { $fontBody }
        $yLine = $padY + ($i * $lineH)
        $rect = New-Object System.Drawing.RectangleF([float]$textX, [float]$yLine, [float]$maxTextW, [float]$lineH)
        $g.DrawString([string]$lines[$i], $font, $brush, $rect, $sf)
      }

      $fontOrder.Dispose()
      $fontBody.Dispose()
      $sf.Dispose()
      $e.HasMorePages = $false
      return
    }

    # Dispatch barcode: feed the selected label, draw 5 mm smaller and centered.
    if ($isLabel) {
      $g.TranslateTransform(2.5, 2.5)
      $wMm = $wMm - 5.0
      $hMm = $hMm - 5.0
      if ($wMm -lt 12) { $wMm = 12 }
      if ($hMm -lt 10) { $hMm = 10 }
    }

    # Margins and scale:
    # Scale factor based on label dimensions relative to base 75x50 mm with a higher floor
    $scaleH = if ($isLabel) { [Math]::Max(0.65, [Math]::Min(1.1, 0.42 + 0.58 * ($hMm / 50.0))) } else { 1.0 }
    $scaleW = if ($isLabel) { [Math]::Max(0.65, [Math]::Min(1.1, 0.42 + 0.58 * ($wMm / 75.0))) } else { 1.0 }
    $scale = [Math]::Min($scaleH, $scaleW)

    # For Barcode labels: use compact margins and enlarged fonts.
    # For Cards: use standard margins.
    $marginL = if ($isLabel) { [Math]::Max(1.8, 3.5 * $scaleW) } else { 2.2 }
    $marginR = if ($isLabel) { $wMm - [Math]::Max(1.8, 3.2 * $scaleW) } else { $wMm - 2.2 }
    $topGap = [double]$job.topGapMm
    $offsetY = if ($isLabel) { [Math]::Max(0.5, 0.8 * $scaleH) } else { 1.2 }
    $y = $topGap + $offsetY
    $lineH = if ($isLabel) { [Math]::Max(2.0, 3.3 * $scaleH) } else { 3.4 }

    $fontBold = if ($isLabel) {
      New-Object System.Drawing.Font("Arial", [float]([Math]::Max(1.8, 3.0 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    } else {
      New-Object System.Drawing.Font("Arial", 2.7, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    }

    $fontRegular = if ($isLabel) {
      New-Object System.Drawing.Font("Arial", [float]([Math]::Max(1.4, 2.3 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    } else {
      New-Object System.Drawing.Font("Arial", 2.3, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    }

    $fontSmall = if ($isLabel) {
      New-Object System.Drawing.Font("Arial", [float]([Math]::Max(1.3, 2.1 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    } else {
      New-Object System.Drawing.Font("Arial", 2.1, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    }

    $fontTableH = if ($isLabel) {
      New-Object System.Drawing.Font("Arial", [float]([Math]::Max(1.4, 2.4 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    } else {
      New-Object System.Drawing.Font("Arial", 2.2, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    }

    $fontTableR = if ($isLabel) {
      New-Object System.Drawing.Font("Arial", [float]([Math]::Max(1.7, 2.9 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    } else {
      New-Object System.Drawing.Font("Arial", 3.0, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
    }

    $brushBlack = [System.Drawing.Brushes]::Black
    $penBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 0.3)
    $brushHeaderBg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 245, 245))

    # QR (top right). On a dispatch label it grows with the content box
    # and stops where the prescription rows and footer still fit.
    if ($isLabel) {
      $topPad = [Math]::Max(0.4, 0.6 * $scaleH)
      $footReserve = [Math]::Max(2.0, 3.2 * $scaleH)
      $rowReserve = 2.0 * [Math]::Max(2.2, 3.4 * $scaleH)
      $maxQrByHeight = $hMm - $topPad - $footReserve - $rowReserve - 0.6
      $maxQrByWidth = ($wMm - $marginL - 1.5) * 0.50
      $qrTarget = [Math]::Max($hMm * 0.42, $wMm * 0.24)
      $qrSize = [Math]::Min($qrTarget, [Math]::Min($maxQrByHeight, $maxQrByWidth))
      if ($qrSize -lt 6.0) { $qrSize = [Math]::Max(5.0, $maxQrByHeight) }
    } else {
      $qrSize = 13.5
    }
    $qrX = $marginR - $qrSize
    $qrOffsetY = if ($isLabel) { [Math]::Max(0.5, 0.8 * $scaleH) } else { 1.2 }
    $qrY = $topGap + $qrOffsetY
    if ($job.qrPath -and (Test-Path $job.qrPath)) {
      $qrImg = [System.Drawing.Image]::FromFile($job.qrPath)
      $g.DrawImage($qrImg, [float]$qrX, [float]$qrY, [float]$qrSize, [float]$qrSize)
      $qrImg.Dispose()
    }

    # Meta text lines
    $maxTextW = $qrX - $marginL - 1.5
    $coatingText = if ($isLabel) { [string]$job.coating } else { "Coating: " + $job.coating }
    $categoryText = if ($isLabel) { [string]$job.category } else { "Category: " + $job.category }
    $customerText = if ($isLabel) { [string]$job.customerName } else { "Customer name: " + $job.customerName }

    $rect = New-Object System.Drawing.RectangleF([float]$marginL, [float]$y, [float]$maxTextW, [float]$lineH)
    $g.DrawString($job.lensLine, $fontBold, $brushBlack, $rect)
    $y += $lineH

    $rect = New-Object System.Drawing.RectangleF([float]$marginL, [float]$y, [float]$maxTextW, [float]$lineH)
    $g.DrawString($coatingText, $fontRegular, $brushBlack, $rect)
    $y += $lineH

    $rect = New-Object System.Drawing.RectangleF([float]$marginL, [float]$y, [float]$maxTextW, [float]$lineH)
    $g.DrawString($categoryText, $fontRegular, $brushBlack, $rect)
    $y += $lineH

    $rect = New-Object System.Drawing.RectangleF([float]$marginL, [float]$y, [float]$maxTextW, [float]$lineH)
    $g.DrawString($customerText, $fontRegular, $brushBlack, $rect)
    $y += $lineH

    if ($job.ptName) {
      $rect = New-Object System.Drawing.RectangleF([float]$marginL, [float]$y, [float]$maxTextW, [float]$lineH)
      $g.DrawString("Pt. Name: " + $job.ptName, $fontRegular, $brushBlack, $rect)
      $y += $lineH
    }

    # Rx Table
    $tableTopBase = if ($isLabel) { 12.0 * $scaleH } else { 18.0 }
    $tableTop = [Math]::Max($y + 0.4, $topGap + $tableTopBase)
    if ($isLabel) {
      $tableTop = [Math]::Max($tableTop, $qrY + $qrSize + 0.5)
    }
    $footerH = if ($isLabel) { [Math]::Max(2.0, 3.6 * $scaleH) } else { 4.5 }
    $footerY = $hMm - $footerH
    $rightPad = if ($isLabel) { [Math]::Max(1.8, 3.2 * $scaleW) } else { 2.2 }
    $tableW = $wMm - $marginL - $rightPad
    $rows = @($job.tableRows)
    $rowCount = [Math]::Max(1, $rows.Count)
    $minRowH = if ($isLabel) { [Math]::Max(2.0, 3.8 * $scaleH) } else { 3.8 }
    $calcRowH = ($footerY - $tableTop - 0.4) / $rowCount
    if ($isLabel) {
      $rowH = if ($calcRowH -ge $minRowH) { $calcRowH } else { [Math]::Max(1.5, $calcRowH) }
    } else {
      $rowH = [Math]::Max($minRowH, $calcRowH)
    }

    $colCount = [Math]::Max(1, $rows[0].Count)
    $colW = $tableW / $colCount

    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

    for ($ri = 0; $ri -lt $rows.Count; $ri++) {
      $currY = $tableTop + ($ri * $rowH)
      $currFont = if ($ri -eq 0) { $fontTableH } else { $fontTableR }
      for ($ci = 0; $ci -lt $rows[$ri].Count; $ci++) {
        $currX = $marginL + ($ci * $colW)
        $cellRect = New-Object System.Drawing.RectangleF([float]$currX, [float]$currY, [float]$colW, [float]$rowH)
        if ($isCard) {
          if ($ri -eq 0) {
            $g.FillRectangle($brushHeaderBg, $cellRect)
          }
          $g.DrawRectangle($penBorder, $currX, $currY, $colW, $rowH)
        }
        $cellVal = [string]$rows[$ri][$ci]
        $g.DrawString($cellVal, $currFont, $brushBlack, $cellRect, $sf)
      }
    }

    # Footer
    $footHOffset = if ($isLabel) { [Math]::Max(1.8, 3.3 * $scaleH) } else { 4.0 }
    $footY = $hMm - $footHOffset
    $g.DrawString("cust Ref: " + $job.custRef, $fontSmall, $brushBlack, [float]$marginL, [float]$footY)
    $dateStr = "Date: " + $job.orderDate
    $dateSize = $g.MeasureString($dateStr, $fontSmall)
    $g.DrawString($dateStr, $fontSmall, $brushBlack, [float]($marginR - $dateSize.Width), [float]$footY)

    $e.HasMorePages = $false
  }.GetNewClosure()

  $pd.add_PrintPage($handler)
  $pd.Print()
  $pd.Dispose()
}

Draw-LensDocument "${printerName.replace(/"/g, '`"')}" "${jobJsonPath.replace(/"/g, '`"')}" "${docName.replace(/"/g, '`"')}"
`;

  try {
    await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 15000 });
  } catch (err) {
    const msg = err.stderr || err.stdout || err.message;
    throw new Error(`GDI Print Error: ${msg.trim()}`);
  } finally {
    try { fs.unlinkSync(jobJsonPath); } catch (_) {}
  }
}

/**
 * Draw the job card at the selected millimetres (same layout as USB GDI)
 * and return a PNG buffer. Used when the target is an IP address, because
 * raw ESC/POS text cannot place the QR beside the lines.
 */
async function renderJobCardPng(jobData) {
  const jobJsonPath = path.join(os.tmpdir(), `lens-jc-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  const pngPath = path.join(os.tmpdir(), `lens-jc-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  fs.writeFileSync(jobJsonPath, JSON.stringify(jobData), 'utf8');

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$raw = [System.IO.File]::ReadAllText('${jobJsonPath.replace(/'/g, "''")}')
$job = $raw | ConvertFrom-Json
$wMm = [double]$job.widthMm
$hMm = [double]$job.heightMm
if ($wMm -lt 20) { $wMm = 80 }
if ($hMm -lt 10) { $hMm = 25 }
$dpi = 203.0
$wPx = [int]([Math]::Round($wMm / 25.4 * $dpi) -band -bnot 7)
if ($wPx -lt 16) { $wPx = 16 }
$hPx = [int][Math]::Round($hMm / 25.4 * $dpi)
if ($hPx -lt 16) { $hPx = 16 }
$bmp = New-Object System.Drawing.Bitmap($wPx, $hPx)
$bmp.SetResolution($dpi, $dpi)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
$g.Clear([System.Drawing.Color]::White)

$stapleMm = 15.0
$padY = [Math]::Max(0.5, $hMm * 0.05)
$qrSize = [Math]::Max(8.0, $hMm - (2.0 * $padY))
$qrX = $stapleMm
$qrY = ($hMm - $qrSize) / 2.0
if ($job.qrPath -and (Test-Path $job.qrPath)) {
  $qrImg = [System.Drawing.Image]::FromFile($job.qrPath)
  $g.DrawImage($qrImg, [float]$qrX, [float]$qrY, [float]$qrSize, [float]$qrSize)
  $qrImg.Dispose()
}
$divX = $qrX + $qrSize + 1.0
$penDiv = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 0.35)
$g.DrawLine($penDiv, [float]$divX, [float]$padY, [float]$divX, [float]($hMm - $padY))
$penDiv.Dispose()
$textX = $divX + 1.3
$maxTextW = [Math]::Max(8.0, $wMm - $textX - 1.0)
$lineH = ($hMm - (2.0 * $padY)) / 7.0
$orderSize = [Math]::Max(1.3, $lineH * 0.72)
$bodySize = [Math]::Max(1.05, $lineH * 0.58)
$fontOrder = New-Object System.Drawing.Font("Arial", [float]$orderSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
$fontBody = New-Object System.Drawing.Font("Arial", [float]$bodySize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Millimeter)
$brush = [System.Drawing.Brushes]::Black
$sf = New-Object System.Drawing.StringFormat
$sf.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
$sf.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap
$sf.LineAlignment = [System.Drawing.StringAlignment]::Center
$lines = @(
  $job.orderNo,
  ("Cust: " + $job.customerName),
  ("Lens: " + $job.lensName),
  ("Category: " + $job.categoryName),
  ("Type: " + $job.lensType),
  ("Ref: " + $job.customerRefNo),
  ("Date: " + $job.orderDate)
)
for ($i = 0; $i -lt $lines.Count; $i++) {
  $font = if ($i -eq 0) { $fontOrder } else { $fontBody }
  $yLine = $padY + ($i * $lineH)
  $rect = New-Object System.Drawing.RectangleF([float]$textX, [float]$yLine, [float]$maxTextW, [float]$lineH)
  $g.DrawString([string]$lines[$i], $font, $brush, $rect, $sf)
}
$fontOrder.Dispose()
$fontBody.Dispose()
$sf.Dispose()
$g.Dispose()
$bmp.Save('${pngPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
`;

  try {
    await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 15000 });
    return fs.readFileSync(pngPath);
  } catch (err) {
    const msg = err.stderr || err.stdout || err.message;
    throw new Error(`Job card image error: ${String(msg).trim()}`);
  } finally {
    try { fs.unlinkSync(jobJsonPath); } catch (_) {}
    try { fs.unlinkSync(pngPath); } catch (_) {}
  }
}

module.exports = {
  listPrinters,
  checkPrinterStatus,
  sendRawBytes,
  printGdiDocument,
  renderJobCardPng,
  isNetworkTarget,
  parseNetworkTarget,
  sendTcpRaw,
};
