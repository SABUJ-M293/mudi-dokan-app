import { Language } from '../types';

export type PaperSize = 'voucher' | '80mm' | '58mm' | 'a4';

const PAPER_STORAGE_KEY = 'pos_preferred_paper_size';
const BT_PRINTER_STORAGE_KEY = 'pos_bt_printer_name';

export function getSavedPaperSize(fallback: PaperSize = 'voucher'): PaperSize {
  try {
    const val = localStorage.getItem(PAPER_STORAGE_KEY);
    if (val === 'voucher' || val === '80mm' || val === '58mm' || val === 'a4') return val;
  } catch {
    // ignore
  }
  return fallback;
}

export function savePaperSize(size: PaperSize): void {
  try {
    localStorage.setItem(PAPER_STORAGE_KEY, size);
  } catch {
    // ignore
  }
}

export function getSavedBtPrinterName(): string {
  try {
    return localStorage.getItem(BT_PRINTER_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveBtPrinterName(name: string): void {
  try {
    localStorage.setItem(BT_PRINTER_STORAGE_KEY, name);
  } catch {
    // ignore
  }
}

export function isRunningInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw, window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeImageDataUrl(raw: string): boolean {
  return /^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,/i.test(raw.trim());
}

function sanitizeClonedPrintTree(root: HTMLElement): void {
  const blockedTags = 'script, iframe, object, embed, applet, base, meta, link, form';
  root.querySelectorAll(blockedTags).forEach((el) => el.remove());

  const elements: Element[] = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const el of elements) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();

      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action' || name === 'formaction') {
        if (!val || val.startsWith('#')) continue;
        if (name === 'src' && isSafeImageDataUrl(val)) continue;
        if (name === 'href' && /^(mailto:|tel:)/i.test(val)) continue;
        if (!isSafeHttpUrl(val)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }
}

const dataUrlCache = new Map<string, string>();

async function toDataUrlIfPossible(src: string): Promise<string> {
  const trimmed = src.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return isSafeImageDataUrl(trimmed) ? trimmed : '';
  }
  if (!isSafeHttpUrl(trimmed)) return '';

  const cached = dataUrlCache.get(trimmed);
  if (cached) return cached;

  try {
    const absUrl = new URL(trimmed, window.location.href).href;
    const res = await fetch(absUrl);
    if (!res.ok) return absUrl;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.type.toLowerCase().includes('svg')) {
      return absUrl;
    }
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const out = typeof reader.result === 'string' ? reader.result : absUrl;
        resolve(isSafeImageDataUrl(out) ? out : absUrl);
      };
      reader.onerror = () => resolve(absUrl);
      reader.readAsDataURL(blob);
    });
    dataUrlCache.set(trimmed, dataUrl);
    return dataUrl;
  } catch {
    try {
      const absUrl = new URL(trimmed, window.location.href).href;
      return isSafeHttpUrl(absUrl) ? absUrl : '';
    } catch {
      return '';
    }
  }
}

function sanitizeInlineCss(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

function collectDocumentStylesHtml(): string {
  const inlineCssParts: string[] = [];
  const externalLinks: string[] = [];

  try {
    Array.from(document.styleSheets).forEach((sheet) => {
      try {
        const rules = sheet.cssRules;
        if (rules && rules.length > 0) {
          const cssText = Array.from(rules)
            .filter((r) => {
              // Exclude parent app's @media print rules (which hide body * except #voucher-print-area)
              if (typeof CSSMediaRule !== 'undefined' && r instanceof CSSMediaRule) {
                const cond = (r.conditionText || r.media?.mediaText || '').toLowerCase();
                if (cond.includes('print')) return false;
              }
              return true;
            })
            .map((r) => r.cssText)
            .join('\n');
          inlineCssParts.push(sanitizeInlineCss(cssText));
          return;
        }
      } catch {
        // Cross-origin stylesheet (e.g. Google Fonts)
      }
      if (sheet.href && isSafeHttpUrl(sheet.href)) {
        externalLinks.push(`<link rel="stylesheet" href="${escapeHtmlAttr(sheet.href)}" />`);
      }
    });
  } catch {
    // Fallback to raw style tags (skip any @media print hiding block via override below)
    document.querySelectorAll('style').forEach((s) => inlineCssParts.push(sanitizeInlineCss(s.innerHTML)));
    document.querySelectorAll('link[rel="stylesheet"]').forEach((l) => {
      const href = (l as HTMLLinkElement).href;
      if (href && isSafeHttpUrl(href)) {
        externalLinks.push(`<link rel="stylesheet" href="${escapeHtmlAttr(href)}" />`);
      }
    });
  }

  return `${externalLinks.join('\n')}\n<style>\n${inlineCssParts.join('\n')}\n</style>`;
}

function getPageCssForSize(paperSize: PaperSize): string {
  if (paperSize === '58mm') {
    return '@page { size: 58mm auto; margin: 1.5mm; }';
  }
  if (paperSize === '80mm') {
    return '@page { size: 80mm auto; margin: 2mm; }';
  }
  if (paperSize === 'a4') {
    return '@page { size: A4 portrait; margin: 10mm; }';
  }
  // 'voucher': keep printer's own loaded paper size (A4 or custom cut voucher sheet) with neat 5mm margin
  return '@page { margin: 5mm; }';
}

export async function buildStandalonePrintHtml(options: {
  sourceEl: HTMLElement;
  title: string;
  paperSize: PaperSize;
  lang: Language;
  autoTriggerPrint?: boolean;
}): Promise<string> {
  const { sourceEl, title, paperSize, lang, autoTriggerPrint = true } = options;

  const clone = sourceEl.cloneNode(true) as HTMLElement;
  // Remove id to avoid collisions and sanitize cloned markup before rendering
  clone.removeAttribute('id');
  sanitizeClonedPrintTree(clone);

  // Inline local images as base64 data URLs so blob tabs & iframes render logos reliably
  const imgs = Array.from(clone.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const rawSrc = img.getAttribute('src') || img.src;
      if (rawSrc) {
        const resolved = await toDataUrlIfPossible(rawSrc);
        if (resolved) {
          img.setAttribute('src', resolved);
        } else {
          img.removeAttribute('src');
        }
      }
    })
  );

  // Strip horizontal scroll containers so tables fit cleanly in print
  clone.querySelectorAll('.overflow-x-auto').forEach((el) => {
    el.classList.remove('overflow-x-auto');
  });

  const pageCss = getPageCssForSize(paperSize);
  const stylesHtml = collectDocumentStylesHtml();

  const btnPrintLabel = lang === 'bn' ? 'প্রিন্টার সিলেক্ট ও প্রিন্ট করুন' : 'Select Printer & Print';
  const btnCloseLabel = lang === 'bn' ? 'বন্ধ করুন' : 'Close';
  const hintLabel =
    lang === 'bn'
      ? 'উপর থেকে প্রিন্টারের মাপ (ভাউচার মাপ / 80mm / 58mm / A4) বেছে নিয়ে প্রিন্ট বাটনে চাপ দিন।'
      : 'Choose your printer size above (Voucher / 80mm / 58mm / A4) and click Print.';

  const sizeButtonsHtml = (
    [
      { id: 'voucher', label: lang === 'bn' ? 'ভাউচার মাপ (HP/A4)' : 'Voucher (90mm)' },
      { id: '80mm', label: '80mm POS' },
      { id: '58mm', label: '58mm POS' },
      { id: 'a4', label: lang === 'bn' ? 'A4 ফুল' : 'A4 Full' },
    ] as const
  )
    .map(
      (b) =>
        `<button type="button" data-size-btn="${b.id}" class="size-switch-btn${
          b.id === paperSize ? ' active' : ''
        }" onclick="window.__setPrintPaperSize('${b.id}')">${escapeHtmlAttr(b.label)}</button>`
    )
    .join('');

  const sizeSwitchScript = `<script>
    window.__setPrintPaperSize = function(sz) {
      var pageRules = {
        voucher: '@page { margin: 5mm; }',
        '80mm': '@page { size: 80mm auto; margin: 2mm; }',
        '58mm': '@page { size: 58mm auto; margin: 1.5mm; }',
        a4: '@page { size: A4 portrait; margin: 10mm; }'
      };
      var dyn = document.getElementById('dynamic-page-style');
      if (dyn && pageRules[sz]) dyn.textContent = pageRules[sz];
      var sheet = document.getElementById('print-sheet-root');
      if (sheet) sheet.setAttribute('data-paper-size', sz);
      var btns = document.querySelectorAll('[data-size-btn]');
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].getAttribute('data-size-btn') === sz) btns[i].classList.add('active');
        else btns[i].classList.remove('active');
      }
      try { localStorage.setItem('pos_preferred_paper_size', sz); } catch (e) {}
    };
  </script>`;

  const autoScript = autoTriggerPrint
    ? `<script>
        (function() {
          var printed = false;
          function triggerPrint() {
            if (printed) return;
            printed = true;
            try {
              window.focus();
              window.print();
            } catch (e) {}
          }
          function waitImagesAndPrint() {
            var imgs = Array.prototype.slice.call(document.images || []);
            var pending = imgs.map(function(im) {
              if (im.complete) return Promise.resolve();
              return new Promise(function(res) {
                im.addEventListener('load', res, { once: true });
                im.addEventListener('error', res, { once: true });
                setTimeout(res, 1200);
              });
            });
            Promise.all(pending).then(function() {
              if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(function() {
                  setTimeout(triggerPrint, 220);
                }).catch(function() {
                  setTimeout(triggerPrint, 300);
                });
              } else {
                setTimeout(triggerPrint, 300);
              }
            });
          }
          if (document.readyState === 'complete') {
            waitImagesAndPrint();
          } else {
            window.addEventListener('load', waitImagesAndPrint);
          }
        })();
      </script>`
    : '';

  return `<!doctype html>
<html lang="${lang === 'bn' ? 'bn' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlAttr(title)}</title>
  ${stylesHtml}
  <style id="dynamic-page-style">${pageCss}</style>
  <style>
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      box-sizing: border-box;
    }
    html, body {
      background: #f1f5f9;
      margin: 0;
      padding: 0;
      color: #0f172a;
      font-family: 'Plus Jakarta Sans', 'Hind Siliguri', system-ui, -apple-system, sans-serif;
    }
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 9999;
      background: #0f172a;
      color: #ffffff;
      padding: 10px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.25);
    }
    .print-toolbar-sizes {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .size-switch-btn {
      background: rgba(255, 255, 255, 0.1);
      color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .size-switch-btn.active {
      background: #10b981;
      color: #ffffff;
      border-color: #34d399;
    }
    .print-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .print-btn-primary {
      background: #10b981;
      color: #ffffff;
      border: none;
      border-radius: 10px;
      padding: 9px 15px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .print-btn-primary:hover {
      background: #059669;
    }
    .print-btn-close {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.24);
      border-radius: 10px;
      padding: 9px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .print-hint {
      font-size: 11px;
      color: #cbd5e1;
      margin-top: 2px;
    }
    .print-sheet-wrapper {
      padding: 20px 12px 40px;
      display: flex;
      justify-content: center;
    }
    .print-sheet {
      background: transparent;
      margin: 0 auto;
    }
    .print-sheet > div {
      max-width: 100% !important;
      width: 100% !important;
      margin: 0 auto !important;
      background: #ffffff !important;
      border: 1.25px solid #94a3b8 !important;
      border-radius: 12px !important;
      overflow: hidden !important;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
      box-decoration-break: clone;
      -webkit-box-decoration-break: clone;
    }
    /* Size 1: Exact Voucher Size (~90mm / 340px) — ideal for HP 402 / A4 or custom cut voucher paper */
    .print-sheet[data-paper-size="voucher"] {
      width: 90mm;
      max-width: 100%;
      font-size: 11px;
    }
    /* Size 2: 80mm Thermal POS Roll (73mm printable width so all 4 borders print cleanly) */
    .print-sheet[data-paper-size="80mm"] {
      width: 73mm;
      max-width: 73mm;
      font-size: 9.5px;
    }
    .print-sheet[data-paper-size="80mm"] > div {
      border: 1px solid #94a3b8 !important;
      border-radius: 10px !important;
    }
    .print-sheet[data-paper-size="80mm"] > div > div:last-child {
      padding: 8px !important;
    }
    .print-sheet[data-paper-size="80mm"] table th,
    .print-sheet[data-paper-size="80mm"] table td {
      padding: 3px 2px !important;
      font-size: 9px !important;
    }
    /* Size 3: 58mm Mini Thermal POS Roll (52mm printable width so all 4 borders print cleanly) */
    .print-sheet[data-paper-size="58mm"] {
      width: 52mm;
      max-width: 52mm;
      font-size: 8px;
    }
    .print-sheet[data-paper-size="58mm"] > div {
      border: 1px solid #94a3b8 !important;
      border-radius: 8px !important;
    }
    .print-sheet[data-paper-size="58mm"] > div > div:last-child {
      padding: 5px !important;
    }
    .print-sheet[data-paper-size="58mm"] img {
      max-width: 28px !important;
      max-height: 28px !important;
    }
    .print-sheet[data-paper-size="58mm"] table th,
    .print-sheet[data-paper-size="58mm"] table td {
      padding: 2px 1.5px !important;
      font-size: 7.5px !important;
    }
    /* Size 4: Full A4 Portrait Width (188mm printable area with full light rounded border) */
    .print-sheet[data-paper-size="a4"] {
      width: 100%;
      max-width: 188mm;
      font-size: 12px;
    }
    @media print {
      html, body {
        background: #ffffff !important;
        margin: 0 !important;
        padding: 0 !important;
        width: auto !important;
        height: auto !important;
      }
      body,
      body *,
      .print-sheet-wrapper,
      .print-sheet,
      .print-sheet * {
        visibility: visible !important;
      }
      .no-print,
      .no-print * {
        display: none !important;
        visibility: hidden !important;
      }
      .print-sheet-wrapper {
        padding: 0 !important;
        margin: 0 !important;
        display: block !important;
      }
      .print-sheet {
        margin: 0 auto !important;
        background: transparent !important;
        box-shadow: none !important;
      }
      .print-sheet > div {
        background: #ffffff !important;
        border: 1.25px solid #94a3b8 !important;
        border-radius: 12px !important;
        overflow: hidden !important;
        box-shadow: none !important;
        box-decoration-break: clone;
        -webkit-box-decoration-break: clone;
      }
      .print-sheet[data-paper-size="80mm"] > div {
        border: 1px solid #94a3b8 !important;
        border-radius: 10px !important;
      }
      .print-sheet[data-paper-size="58mm"] > div {
        border: 1px solid #94a3b8 !important;
        border-radius: 8px !important;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar no-print">
    <div>
      <div style="font-size: 13.5px; font-weight: 700;">${escapeHtmlAttr(title)}</div>
      <div class="print-hint">${escapeHtmlAttr(hintLabel)}</div>
    </div>
    <div class="print-toolbar-sizes">${sizeButtonsHtml}</div>
    <div class="print-toolbar-actions">
      <button type="button" class="print-btn-primary" onclick="window.focus(); window.print();">${escapeHtmlAttr(btnPrintLabel)}</button>
      <button type="button" class="print-btn-close" onclick="window.close();">${escapeHtmlAttr(btnCloseLabel)}</button>
    </div>
  </div>
  <div class="print-sheet-wrapper">
    <div id="print-sheet-root" class="print-sheet" data-paper-size="${paperSize}">
      ${clone.outerHTML}
    </div>
  </div>
  ${sizeSwitchScript}
  ${autoScript}
</body>
</html>`;
}

export async function printViaHiddenIframe(html: string): Promise<'opened' | 'blocked'> {
  return new Promise((resolve) => {
    const existing = document.getElementById('pos-hidden-print-frame');
    if (existing) existing.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'pos-hidden-print-frame';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = '900px';
    iframe.style.height = '1200px';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';

    let settled = false;
    let beforePrintFired = false;

    const cleanupLater = () => {
      setTimeout(() => {
        iframe.remove();
      }, 60_000);
    };

    iframe.onload = () => {
      const win = iframe.contentWindow;
      if (!win) {
        if (!settled) {
          settled = true;
          resolve('blocked');
        }
        return;
      }

      const handleBeforePrint = () => {
        beforePrintFired = true;
        if (!settled) {
          settled = true;
          resolve('opened');
        }
      };

      const handleAfterPrint = () => {
        cleanupLater();
      };

      win.addEventListener('beforeprint', handleBeforePrint);
      win.addEventListener('afterprint', handleAfterPrint);

      const trigger = () => {
        try {
          win.focus();
          win.print();
        } catch {
          if (!settled) {
            settled = true;
            resolve('blocked');
          }
          return;
        }

        // If browser silently suppresses window.print() (e.g. sandboxed iframe or restricted WebView),
        // beforeprint will NOT fire within ~650ms.
        setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(beforePrintFired ? 'opened' : 'blocked');
          }
          if (beforePrintFired) {
            cleanupLater();
          }
        }, 650);
      };

      const doc = win.document;
      const imgs = Array.from(doc.images || []);
      const imgPromises = imgs.map((im) =>
        im.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              im.addEventListener('load', () => res(), { once: true });
              im.addEventListener('error', () => res(), { once: true });
              setTimeout(res, 1200);
            })
      );

      Promise.all(imgPromises).then(() => {
        if (doc.fonts && doc.fonts.ready) {
          doc.fonts.ready.then(() => setTimeout(trigger, 150)).catch(() => setTimeout(trigger, 200));
        } else {
          setTimeout(trigger, 200);
        }
      });
    };

    document.body.appendChild(iframe);
    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!frameDoc) {
      iframe.remove();
      resolve('blocked');
      return;
    }
    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();
  });
}

// =========================================================================
// Web Bluetooth ESC/POS Thermal Printer (58mm = 384px, 80mm = 576px)
// Converts PNG voucher blob into 1-bit monochrome GS v 0 raster bitmap
// so Bangla fonts, logos, and tables print crystal-clear on any POS printer!
// =========================================================================

interface BleCharacteristicLike {
  properties: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValue: (data: BufferSource) => Promise<void>;
}

interface BleServiceLike {
  getCharacteristics: () => Promise<BleCharacteristicLike[]>;
}

interface BleGattServerLike {
  connected: boolean;
  connect: () => Promise<BleGattServerLike>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BleServiceLike[]>;
}

interface BleDeviceLike {
  name?: string;
  gatt?: BleGattServerLike;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<BleDeviceLike>;
  };
}

const POS_BLE_SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

export function isWebBluetoothSupported(): boolean {
  const nav = navigator as NavigatorWithBluetooth;
  return typeof navigator !== 'undefined' && Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

async function blobToEscPosRaster(pngBlob: Blob, targetWidthDots: number): Promise<Uint8Array> {
  const imgUrl = URL.createObjectURL(pngBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = imgUrl;
    });

    const widthPx = Math.ceil(targetWidthDots / 8) * 8; // Multiple of 8
    const scale = widthPx / img.width;
    const heightPx = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);

    const imgData = ctx.getImageData(0, 0, widthPx, heightPx).data;
    const widthBytes = widthPx / 8;

    // Split tall receipts into 255-dot-high GS v 0 raster slices for max compatibility
    const sliceMaxH = 200;
    const chunks: Uint8Array[] = [];

    // ESC @ (Initialize printer)
    chunks.push(new Uint8Array([0x1b, 0x40]));

    for (let yStart = 0; yStart < heightPx; yStart += sliceMaxH) {
      const sliceH = Math.min(sliceMaxH, heightPx - yStart);
      const header = new Uint8Array([
        0x1d,
        0x76,
        0x30,
        0x00,
        widthBytes & 0xff,
        (widthBytes >> 8) & 0xff,
        sliceH & 0xff,
        (sliceH >> 8) & 0xff,
      ]);
      const data = new Uint8Array(widthBytes * sliceH);

      for (let y = 0; y < sliceH; y++) {
        const srcY = yStart + y;
        for (let xb = 0; xb < widthBytes; xb++) {
          let byteVal = 0;
          for (let bit = 0; bit < 8; bit++) {
            const x = xb * 8 + bit;
            const idx = (srcY * widthPx + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];
            const a = imgData[idx + 3];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            // Threshold dark pixels as black dots
            if (a > 80 && lum < 175) {
              byteVal |= 1 << (7 - bit);
            }
          }
          data[y * widthBytes + xb] = byteVal;
        }
      }

      chunks.push(header);
      chunks.push(data);
    }

    // Feed 4 lines & partial cut (safe across printers even without auto-cutter)
    chunks.push(new Uint8Array([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]));

    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    const result = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      result.set(c, offset);
      offset += c.length;
    }
    return result;
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export async function printViaBluetoothPrinter(options: {
  pngBlob: Blob;
  paperSize: '58mm' | '80mm';
  lang: Language;
}): Promise<{ printerName: string }> {
  const { pngBlob, paperSize, lang } = options;
  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth) {
    throw new Error(
      lang === 'bn'
        ? 'এই ব্রাউজারে ব্লুটুথ প্রিন্টার সাপোর্ট নেই (Chrome / Android ব্যবহার করুন)।'
        : 'Web Bluetooth is not supported in this browser.'
    );
  }

  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: POS_BLE_SERVICE_UUIDS,
  });

  if (!device.gatt) {
    throw new Error(
      lang === 'bn' ? 'সিলেক্ট করা ডিভাইসে GATT প্রিন্ট সাপোর্ট নেই।' : 'Selected device does not support GATT printing.'
    );
  }

  const server = await device.gatt.connect();
  try {
    const services = await server.getPrimaryServices();
    let writableChar: BleCharacteristicLike | null = null;

    for (const svc of services) {
      try {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.writeWithoutResponse || ch.properties.write) {
            writableChar = ch;
            break;
          }
        }
        if (writableChar) break;
      } catch {
        // skip unreadable service
      }
    }

    if (!writableChar) {
      throw new Error(
        lang === 'bn'
          ? 'প্রিন্টারের প্রিন্ট চ্যানেল পাওয়া যায়নি। সিস্টেম প্রিন্টার বা RawBT অ্যাপ দিয়ে প্রিন্ট করুন।'
          : 'No writable print characteristic found on this device.'
      );
    }

    const widthDots = paperSize === '58mm' ? 384 : 576;
    const escPosBytes = await blobToEscPosRaster(pngBlob, widthDots);

    // Send in 100-byte BLE packets with gentle pacing
    const chunkSize = 100;
    for (let i = 0; i < escPosBytes.length; i += chunkSize) {
      const slice = escPosBytes.slice(i, i + chunkSize);
      if (writableChar.properties.writeWithoutResponse && writableChar.writeValueWithoutResponse) {
        await writableChar.writeValueWithoutResponse(slice);
      } else {
        await writableChar.writeValue(slice);
      }
      await new Promise((r) => setTimeout(r, 14));
    }

    const printerName = device.name || 'Bluetooth POS Printer';
    saveBtPrinterName(printerName);
    return { printerName };
  } finally {
    try {
      if (server.connected) server.disconnect();
    } catch {
      // ignore
    }
  }
}

export async function renderElementToPngFallback(sourceEl: HTMLElement): Promise<Blob | null> {
  // SVG foreignObject fallback when a custom printable view does not supply a Canvas renderer
  try {
    const rect = sourceEl.getBoundingClientRect();
    const w = Math.max(340, Math.round(rect.width || 540));
    const h = Math.max(200, Math.round(rect.height || 600));
    const clone = sourceEl.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    sanitizeClonedPrintTree(clone);

    const imgs = Array.from(clone.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        const rawSrc = img.getAttribute('src') || img.src;
        if (rawSrc) {
          const resolved = await toDataUrlIfPossible(rawSrc);
          if (resolved) {
            img.setAttribute('src', resolved);
          } else {
            img.removeAttribute('src');
          }
        }
      })
    );

    const styles = collectDocumentStylesHtml();
    const xhtml = new XMLSerializer().serializeToString(clone);
    const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}">
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml" style="background:#ffffff;width:${w}px;font-family:'Hind Siliguri','Plus Jakarta Sans',sans-serif;">
          ${styles}
          ${xhtml}
        </div>
      </foreignObject>
    </svg>`;

    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('SVG render failed'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
