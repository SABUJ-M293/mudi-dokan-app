import { CashboxEntry, Customer, CustomerPayment, Language, Purchase, Sale, StoreConfig } from '../types';
import { formatMoney, formatPhoneForWA, getTodayISO } from '../i18n';
import { formatMemoPhones, STORE_BRAND } from '../constants/storeBranding';

function csvCell(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return `"${val}"`;
  }
  let s = String(val ?? '');
  if (/^[\t\r]*[=+\-@]/.test(s) || /^[\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadCsvFile(filename: string, rows: unknown[][]): void {
  const csvContent = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportDailyBookExcel(
  sales: Sale[],
  purchases: Purchase[],
  cashbox: CashboxEntry[],
  storeName: string,
  lang: Language
): void {
  const rows: unknown[][] = [];
  rows.push([storeName, lang === 'bn' ? 'দৈনিক ক্রয়-বিক্রয় ও ক্যাশ হিসাব' : 'Daily Sales, Purchase & Cash Report', getTodayISO(0)]);
  rows.push([]);
  rows.push([lang === 'bn' ? '[ বিক্রয় তালিকা (Sales) ]' : '[ Sales Vouchers ]']);
  rows.push([
    lang === 'bn' ? 'তারিখ' : 'Date',
    lang === 'bn' ? 'ভাউচার নং' : 'Invoice No',
    lang === 'bn' ? 'ভাউচার ধরন' : 'Type',
    lang === 'bn' ? 'কাস্টমার' : 'Customer',
    lang === 'bn' ? 'মোবাইল' : 'Phone',
    lang === 'bn' ? 'পণ্য সমূহ' : 'Items',
    lang === 'bn' ? 'উপ-মোট' : 'Subtotal',
    lang === 'bn' ? 'ছাড়' : 'Discount',
    lang === 'bn' ? 'মোট বিল' : 'Total',
    lang === 'bn' ? 'জমা' : 'Paid',
    lang === 'bn' ? 'বাকি' : 'Due',
    lang === 'bn' ? 'মাধ্যম' : 'Method',
  ]);

  sales.forEach((s) => {
    const itemsDesc = s.items
      .map((i) => `${i.name} (${i.qty} ${i.unit} x ${i.price}${i.itemDiscount ? ` - ছাড় ${i.itemDiscount}` : ''})`)
      .join(' | ');
    rows.push([
      s.date,
      s.invoiceNo,
      s.voucherType === 'cash' ? (lang === 'bn' ? 'নগদ ভাউচার' : 'Cash') : (lang === 'bn' ? 'বাকি ভাউচার' : 'Credit'),
      s.customerName,
      s.customerPhone || '',
      itemsDesc,
      s.subtotal,
      s.discount,
      s.total,
      s.paid,
      s.due,
      s.paymentMethod,
    ]);
  });

  rows.push([]);
  rows.push([lang === 'bn' ? '[ ক্রয় তালিকা (Purchases) ]' : '[ Purchases ]']);
  rows.push([
    lang === 'bn' ? 'তারিখ' : 'Date',
    lang === 'bn' ? 'সাপ্লায়ার' : 'Supplier',
    lang === 'bn' ? 'কোম্পানি' : 'Company',
    lang === 'bn' ? 'মোবাইল' : 'Phone',
    lang === 'bn' ? 'পণ্য বিবরণ' : 'Items',
    lang === 'bn' ? 'মোট টাকা' : 'Total',
    lang === 'bn' ? 'পরিশোধিত' : 'Paid',
    lang === 'bn' ? 'বাকি' : 'Due',
  ]);
  purchases.forEach((p) => {
    rows.push([p.date, p.supplierName, p.company, p.phone, p.items, p.totalAmount, p.paidAmount, p.dueAmount]);
  });

  rows.push([]);
  rows.push([lang === 'bn' ? '[ ক্যাশ বক্স লেনদেন (Cash Box) ]' : '[ Cash Box ]']);
  rows.push([
    lang === 'bn' ? 'তারিখ' : 'Date',
    lang === 'bn' ? 'ধরন' : 'Type',
    lang === 'bn' ? 'খাত' : 'Category',
    lang === 'bn' ? 'টাকা' : 'Amount',
    lang === 'bn' ? 'নোট' : 'Note',
  ]);
  cashbox.forEach((c) => {
    rows.push([c.date, c.type === 'in' ? 'Cash In' : 'Cash Out', c.category, c.amount, c.note || '']);
  });

  downloadCsvFile(`daily-khata-${getTodayISO(0)}.csv`, rows);
}

export function exportCustomerExcel(
  customer: Customer,
  sales: Sale[],
  payments: CustomerPayment[],
  storeName: string,
  lang: Language,
  serialNo?: string
): void {
  const rows: unknown[][] = [];
  rows.push([storeName, lang === 'bn' ? 'কাস্টমার বাকি ও বাজার হিসাব' : 'Customer Ledger & Market History']);
  rows.push([
    lang === 'bn' ? 'সিরিয়াল / ট্র্যাকিং নং' : 'Tracking Serial',
    serialNo || customer.serialNo || '—',
    lang === 'bn' ? 'কাস্টমারের নাম' : 'Customer Name',
    customer.name,
    lang === 'bn' ? 'মোবাইল' : 'Phone',
    customer.phone,
    lang === 'bn' ? 'ঠিকানা' : 'Address',
    customer.address || '—',
  ]);
  rows.push([
    lang === 'bn' ? 'মোট কেনাকাটা' : 'Total Purchased',
    customer.totalPurchased,
    lang === 'bn' ? 'মোট জমা (পেলাম)' : 'Total Paid',
    customer.totalPaid,
    lang === 'bn' ? 'বর্তমান বাকি' : 'Current Due',
    customer.due,
  ]);
  rows.push([]);
  rows.push([lang === 'bn' ? '[ তারিখ-ভিত্তিক বাজার ও ভাউচার ]' : '[ Date-wise Purchases & Vouchers ]']);
  rows.push([
    lang === 'bn' ? 'তারিখ' : 'Date',
    lang === 'bn' ? 'ভাউচার নং' : 'Invoice',
    lang === 'bn' ? 'পণ্যের নাম' : 'Product',
    lang === 'bn' ? 'পরিমাণ ও একক' : 'Qty & Unit',
    lang === 'bn' ? 'দর' : 'Price',
    lang === 'bn' ? 'আইটেম ছাড়' : 'Item Discount',
    lang === 'bn' ? 'লাইন মোট' : 'Line Total',
    lang === 'bn' ? 'ভাউচার মোট' : 'Invoice Total',
    lang === 'bn' ? 'জমা' : 'Paid',
    lang === 'bn' ? 'বাকি' : 'Due',
  ]);

  const custSales = sales
    .filter((s) => s.customerId === customer.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  custSales.forEach((s) => {
    s.items.forEach((item, idx) => {
      rows.push([
        s.date,
        s.invoiceNo,
        item.name,
        `${item.qty} ${item.unit}`,
        item.price,
        item.itemDiscount || 0,
        item.total,
        idx === 0 ? s.total : '',
        idx === 0 ? s.paid : '',
        idx === 0 ? s.due : '',
      ]);
    });
  });

  rows.push([]);
  rows.push([lang === 'bn' ? '[ বাকি জমা / পেলাম ইতিহাস ]' : '[ Payment History (Pelam) ]']);
  rows.push([
    lang === 'bn' ? 'তারিখ' : 'Date',
    lang === 'bn' ? 'ধরন' : 'Type',
    lang === 'bn' ? 'মাধ্যম' : 'Method',
    lang === 'bn' ? 'পরিমাণ' : 'Amount',
    lang === 'bn' ? 'নোট' : 'Note',
  ]);
  payments
    .filter((p) => p.customerId === customer.id)
    .forEach((p) => {
      rows.push([p.date, p.paymentType, p.method, p.amount, p.note || '']);
    });

  const safeName = customer.name.replace(/[^\w\u0980-\u09FF-]+/g, '_');
  downloadCsvFile(`customer-${safeName}-${getTodayISO(0)}.csv`, rows);
}

export interface VoucherRenderInput {
  invoiceNo: string;
  date: string;
  voucherType: 'cash' | 'credit';
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerSerialNo?: string;
  paymentMethod: string;
  mobileInfo?: string;
  salesmanName?: string;
  items: { name: string; unit: string; qty: number; price: number; itemDiscount?: number; total: number }[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  due: number;
  totalLedgerDue?: number;
  timeStr?: string;
  paymentEntries?: { date: string; time?: string; method: string; amount: number }[];
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  bgColor: string
) {
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

export async function renderVoucherCanvasBlob(
  sale: VoucherRenderInput,
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>,
  lang: Language
): Promise<Blob | null> {
  const width = 560; // 80mm POS thermal proportion @ high DPI
  const padX = 28;
  const contentW = width - padX * 2;
  const isCredit = sale.voucherType === 'credit';

  // Measure dynamic item row heights first using an offscreen context
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;

  mCtx.font = '600 15px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
  const itemWrappedLines = sale.items.map((item) => {
    const lines = wrapTextLines(mCtx, item.name, 162);
    return lines.length > 0 ? lines : [item.name];
  });
  const itemsBlockH = itemWrappedLines.reduce((sum, lines) => sum + Math.max(30, lines.length * 20 + 10), 0);

  mCtx.font = '12px "Hind Siliguri", sans-serif';
  const tagline = lang === 'bn' ? STORE_BRAND.taglineBn : STORE_BRAND.taglineEn;
  const taglineLines = wrapTextLines(mCtx, tagline, contentW - 10);
  const addressText = store.address || (lang === 'bn' ? STORE_BRAND.addressBn : STORE_BRAND.addressEn);
  const addressLines = wrapTextLines(mCtx, addressText, contentW - 10);

  const rawTitle = lang === 'bn' ? store.name : store.nameEn || store.name;
  const branchSuffixMatch = rawTitle.match(/—\s*(.+)$/);
  const branchSuffix = branchSuffixMatch ? branchSuffixMatch[1].trim() : '';

  const custMetaLinesCount =
    2 +
    (sale.customerSerialNo ? 1 : 0) +
    (sale.customerPhone ? 1 : 0) +
    (sale.customerAddress ? 1 : 0);
  const rightMetaLinesCount = 2 + (sale.timeStr ? 1 : 0) + (sale.salesmanName ? 1 : 0);
  const metaH = Math.max(custMetaLinesCount, rightMetaLinesCount) * 21 + 16;

  const headerH = 165 + taglineLines.length * 16 + addressLines.length * 17;
  const tableHeaderH = 34;
  const paymentLogCount = sale.paymentEntries?.length ? sale.paymentEntries.length + 1 : 0;
  const summaryLines =
    3 +
    (sale.discount > 0 ? 1 : 0) +
    (sale.due > 0 ? 1 : 0) +
    (typeof sale.totalLedgerDue === 'number' ? 1 : 0);
  const summaryH = summaryLines * 26 + paymentLogCount * 19 + 34;
  const footerH = 74;

  const totalHeight = headerH + metaH + tableHeaderH + itemsBlockH + summaryH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Clean paper white background & matching rounded light border on all 4 sides
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);

  const frameInset = 4;
  const frameX = frameInset;
  const frameY = frameInset;
  const frameW = width - frameInset * 2;
  const frameH = totalHeight - frameInset * 2;
  const frameRadius = 14;

  // Clip top accent bar cleanly inside the rounded card border
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(frameX, frameY, frameW, frameH, frameRadius);
  ctx.clip();
  ctx.fillStyle = isCredit ? '#DC2626' : '#059669';
  ctx.fillRect(frameX, frameY, frameW, 10);
  ctx.restore();

  // Light subtle rounded border all around (clearly visible on both color, B&W laser & thermal POS)
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(frameX, frameY, frameW, frameH, frameRadius);
  ctx.stroke();

  let y = 38;

  // 1. Bismillah
  ctx.fillStyle = '#475569';
  ctx.font = '600 12px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(lang === 'bn' ? STORE_BRAND.bismillahBn : STORE_BRAND.bismillahEn, width / 2, y);
  y += 14;

  // 2. Memo Label Pill
  const memoLabel = isCredit
    ? lang === 'bn'
      ? 'বাকি হিসাব ভাউচার'
      : 'CREDIT INVOICE'
    : lang === 'bn'
    ? 'নগদ ক্যাশ মেমো'
    : 'CASH MEMO';
  const pillW = 166;
  const pillH = 24;
  drawPill(ctx, (width - pillW) / 2, y, pillW, pillH, 12, isCredit ? '#881337' : '#065F46');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 12px "Hind Siliguri", sans-serif';
  ctx.fillText(memoLabel, width / 2, y + 16);
  y += pillH + 14;

  // 3. Logo + Store Name + Proprietor Pill (Side-by-side centered matching StoreMemoHeader)
  const logoSize = 48;
  const mainTitle = lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn;
  const displayTitle =
    rawTitle.includes(STORE_BRAND.nameBn) || rawTitle.includes(STORE_BRAND.nameEn) ? mainTitle : rawTitle;
  ctx.font = '800 20px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
  const titleW = ctx.measureText(displayTitle).width;
  const blockW = Math.min(contentW, logoSize + 12 + Math.max(titleW, 210));
  const blockStartX = (width - blockW) / 2;

  try {
    const logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = STORE_BRAND.logoUrl;
    });
    if (logoImg) {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(blockStartX, y, logoSize, logoSize);
      ctx.drawImage(logoImg, blockStartX + 2, y + 2, logoSize - 4, logoSize - 4);
    }
  } catch {
    // ignore logo load failures
  }

  const textStartX = blockStartX + logoSize + 12;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 19px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(displayTitle, textStartX, y + 20);

  const propText = lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn;
  ctx.font = 'bold 11px "Hind Siliguri", sans-serif';
  const propPillW = ctx.measureText(propText).width + 16;
  drawPill(ctx, textStartX, y + 27, propPillW, 19, 9, '#0F172A');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(propText, textStartX + 8, y + 40);

  if (branchSuffix) {
    ctx.fillStyle = '#065F46';
    ctx.font = 'bold 11px "Hind Siliguri", sans-serif';
    ctx.fillText(`· ${branchSuffix}`, textStartX + propPillW + 6, y + 40);
  }
  y += logoSize + 16;

  // 4. Tagline, Address, Phones
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '12px "Hind Siliguri", sans-serif';
  taglineLines.forEach((ln) => {
    ctx.fillText(ln, width / 2, y);
    y += 16;
  });

  ctx.fillStyle = '#334155';
  ctx.font = '600 12.5px "Hind Siliguri", sans-serif';
  addressLines.forEach((ln) => {
    ctx.fillText(ln, width / 2, y);
    y += 17;
  });

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13px "Hind Siliguri", sans-serif';
  ctx.fillText(formatMemoPhones(store.phone, lang), width / 2, y);
  y += 14;

  // Dashed Header Divider
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 22;

  // 5. Invoice & Customer Metadata Row (2 columns matching DOM preview)
  const metaStartY = y;
  ctx.textAlign = 'left';
  ctx.font = '13px "Hind Siliguri", sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(`${lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}: ${sale.invoiceNo}`, padX, y);
  y += 20;

  if (sale.customerSerialNo) {
    ctx.fillText(`${lang === 'bn' ? 'ট্র্যাকিং নং' : 'Serial'}: #${sale.customerSerialNo}`, padX, y);
    y += 20;
  }

  ctx.font = 'bold 13px "Hind Siliguri", sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.fillText(`${lang === 'bn' ? 'কাস্টমার' : 'Customer'}: ${sale.customerName}`, padX, y);
  y += 20;

  ctx.font = '13px "Hind Siliguri", sans-serif';
  ctx.fillStyle = '#334155';
  if (sale.customerPhone) {
    ctx.fillText(`${lang === 'bn' ? 'মোবাইল' : 'Mobile'}: ${sale.customerPhone}`, padX, y);
    y += 20;
  }
  if (sale.customerAddress) {
    const cleanAddr = sale.customerAddress.length > 44 ? sale.customerAddress.slice(0, 43) + '…' : sale.customerAddress;
    ctx.fillText(`${lang === 'bn' ? 'ঠিকানা' : 'Address'}: ${cleanAddr}`, padX, y);
    y += 20;
  }

  // Right column metadata
  let ry = metaStartY;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#334155';
  ctx.font = '13px "Hind Siliguri", sans-serif';
  ctx.fillText(`${lang === 'bn' ? 'তারিখ' : 'Date'}: ${sale.date}`, width - padX, ry);
  ry += 20;
  if (sale.timeStr) {
    ctx.font = '12px "Hind Siliguri", sans-serif';
    ctx.fillText(`${lang === 'bn' ? 'সময়' : 'Time'}: ${sale.timeStr}`, width - padX, ry);
    ry += 20;
  }
  ctx.font = '13px "Hind Siliguri", sans-serif';
  const methodLabel =
    sale.paymentMethod === 'mobile'
      ? sale.mobileInfo || 'bKash/Nagad'
      : sale.paymentMethod === 'due'
      ? lang === 'bn'
        ? 'বাকি (Due)'
        : 'Due'
      : lang === 'bn'
      ? 'নগদ (Cash)'
      : 'Cash';
  ctx.fillText(methodLabel, width - padX, ry);
  ry += 20;
  if (sale.salesmanName) {
    ctx.font = '11.5px "Hind Siliguri", sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.fillText(`${lang === 'bn' ? 'সেলসম্যান' : 'Salesman'}: ${sale.salesmanName}`, width - padX, ry);
    ry += 20;
  }

  y = Math.max(y, ry) + 6;

  // 6. Items Table Header (dashed grid matching VoucherModal, with ক্র.মি. serial column)
  const tableTopY = y;
  const slDividerX = padX + 36;
  const colDividers = [padX, padX + 212, padX + 286, padX + 358, padX + 423, width - padX];

  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(padX + 1, y + 1, width - padX * 2 - 2, tableHeaderH - 2);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 12px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(lang === 'bn' ? 'ক্র.মি.' : 'SL', padX + 18, y + 22);
  ctx.font = 'bold 13px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(lang === 'bn' ? 'পণ্য' : 'Item', padX + 42, y + 22);
  ctx.textAlign = 'right';
  ctx.fillText(lang === 'bn' ? 'পরিমাণ' : 'Qty', padX + 280, y + 22);
  ctx.fillText(lang === 'bn' ? 'দর' : 'Price', padX + 352, y + 22);
  ctx.fillText(lang === 'bn' ? 'ছাড়' : 'Disc', padX + 417, y + 22);
  ctx.fillText(lang === 'bn' ? 'মোট' : 'Total', width - padX - 6, y + 22);

  y += tableHeaderH;
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.setLineDash([]);

  // 7. Items Rows
  sale.items.forEach((item, idx) => {
    const lines = itemWrappedLines[idx];
    const rowH = Math.max(30, lines.length * 20 + 10);
    const baseline = y + 20;

    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = '600 12.5px "Hind Siliguri", sans-serif';
    ctx.fillText(String(idx + 1), padX + 18, baseline);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 13.5px "Hind Siliguri", sans-serif';
    lines.forEach((ln, li) => {
      ctx.fillText(ln, padX + 42, baseline + li * 20);
    });

    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.font = '13px "Hind Siliguri", sans-serif';
    ctx.fillText(`${item.qty} ${item.unit}`, padX + 280, baseline);
    ctx.fillText(formatMoney(item.price), padX + 352, baseline);
    ctx.fillStyle = '#64748B';
    ctx.fillText(item.itemDiscount ? formatMoney(item.itemDiscount) : '—', padX + 417, baseline);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 13.5px "Hind Siliguri", sans-serif';
    ctx.fillText(formatMoney(item.total), width - padX - 6, baseline);

    y += rowH;
    if (idx < sale.items.length - 1) {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });

  const itemsEndY = y;

  // Dashed divider between items and summary rows
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 22;

  // 8. Summary Totals (with continuous vertical column dividers)
  const drawSummaryRow = (label: string, val: string, color = '#475569', bold = false, fontSize = 14) => {
    ctx.font = `${bold ? '800' : '600'} ${fontSize}px "Hind Siliguri", sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(label, padX + 6, y);
    ctx.textAlign = 'right';
    ctx.fillText(val, width - padX - 6, y);
    y += 24;
  };

  drawSummaryRow(lang === 'bn' ? 'উপ-মোট' : 'Subtotal', formatMoney(sale.subtotal));
  if (sale.discount > 0) {
    drawSummaryRow(lang === 'bn' ? 'মোট ছাড়' : 'Total Discount', '-' + formatMoney(sale.discount));
  }

  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(padX, y - 12);
  ctx.lineTo(width - padX, y - 12);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 4;

  drawSummaryRow(lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total', formatMoney(sale.total), '#0F172A', true, 16);
  drawSummaryRow(lang === 'bn' ? 'জমা / পরিশোধ' : 'Paid', formatMoney(sale.paid), '#047857', true, 14);
  if (sale.due > 0) {
    drawSummaryRow(
      typeof sale.totalLedgerDue === 'number'
        ? lang === 'bn'
          ? 'এই ভাউচারে বাকি'
          : 'Invoice Due'
        : lang === 'bn'
        ? 'বাকি (পাওনা)'
        : 'Due Balance',
      formatMoney(sale.due),
      '#DC2626',
      true,
      14
    );
  }
  if (typeof sale.totalLedgerDue === 'number') {
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.moveTo(padX, y - 12);
    ctx.lineTo(width - padX, y - 12);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 4;
    drawSummaryRow(
      lang === 'bn' ? 'সর্বমোট পাওনা (খাতা)' : 'Total Ledger Due',
      formatMoney(sale.totalLedgerDue),
      '#881337',
      true,
      15
    );
  }

  const tableBottomY = y - 10;
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, tableBottomY);
  ctx.lineTo(width - padX, tableBottomY);
  ctx.stroke();
  colDividers.forEach((x) => {
    ctx.beginPath();
    ctx.moveTo(x, tableTopY);
    ctx.lineTo(x, tableBottomY);
    ctx.stroke();
  });
  ctx.beginPath();
  ctx.moveTo(slDividerX, tableTopY);
  ctx.lineTo(slDividerX, itemsEndY);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 6;
  if (sale.paymentEntries && sale.paymentEntries.length > 0) {
    ctx.font = 'bold 11.5px "Hind Siliguri", sans-serif';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.fillText(lang === 'bn' ? 'জমা / পরিশোধ বিবরণ:' : 'Payment History:', padX, y);
    y += 18;
    sale.paymentEntries.forEach((pe) => {
      ctx.font = '11.5px "Hind Siliguri", sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'left';
      ctx.fillText(`${pe.date}${pe.time ? ` · ${pe.time}` : ''} (${pe.method})`, padX, y);
      ctx.fillStyle = '#047857';
      ctx.textAlign = 'right';
      ctx.fillText(formatMoney(pe.amount), width - padX, y);
      y += 18;
    });
  }

  // 9. Footer
  y += 8;
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 24;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '13px "Hind Siliguri", sans-serif';
  ctx.fillText(
    lang === 'bn' ? 'আমাদের দোকান থেকে কেনাকাটার জন্য ধন্যবাদ!' : 'Thank you for shopping with us!',
    width / 2,
    y
  );
  y += 18;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('App Developed by SABUJ MAHMUD', width / 2, y);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export async function shareVoucherImageOnWhatsApp(
  voucher: VoucherRenderInput,
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>,
  lang: Language,
  onToast?: (msg: string) => void
): Promise<void> {
  const storeTitle = lang === 'bn' ? store.name : store.nameEn || store.name;
  const isCredit = voucher.voucherType === 'credit';
  const blob = await renderVoucherCanvasBlob(voucher, store, lang);

  const summaryLines = [
    `*${storeTitle}* (${lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn})`,
    `${isCredit ? (lang === 'bn' ? 'বাকি হিসাব ভাউচার' : 'Credit Voucher') : lang === 'bn' ? 'নগদ ক্যাশ মেমো' : 'Cash Memo'}`,
    `${lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}: ${voucher.invoiceNo} | ${lang === 'bn' ? 'তারিখ' : 'Date'}: ${voucher.date}${voucher.timeStr ? ` (${voucher.timeStr})` : ''}`,
    `${lang === 'bn' ? 'কাস্টমার' : 'Customer'}: ${voucher.customerName}${voucher.customerPhone ? ` (${voucher.customerPhone})` : ''}`,
    `----------------`,
    `*${lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total'}: ${formatMoney(voucher.total)}*`,
    `${lang === 'bn' ? 'জমা' : 'Paid'}: ${formatMoney(voucher.paid)}`,
    voucher.due > 0 ? `*${lang === 'bn' ? 'বাকি' : 'Due'}: ${formatMoney(voucher.due)}*` : null,
    typeof voucher.totalLedgerDue === 'number'
      ? `*${lang === 'bn' ? 'সর্বমোট পাওনা (খাতা)' : 'Total Ledger Due'}: ${formatMoney(voucher.totalLedgerDue)}*`
      : null,
  ].filter(Boolean);
  const text = summaryLines.join('\n');

  if (blob && typeof navigator !== 'undefined' && 'share' in navigator && 'canShare' in navigator) {
    const file = new File([blob], `voucher-${voucher.invoiceNo}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${storeTitle} - ${voucher.invoiceNo}`,
          text,
          files: [file],
        });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
  }

  if (blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voucher-${voucher.invoiceNo}.png`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const waPhone = formatPhoneForWA(voucher.customerPhone);
  const waHref = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  const link = document.createElement('a');
  link.href = waHref;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();

  onToast?.(
    lang === 'bn'
      ? 'ভাউচার ছবি (PNG) ডাউনলোড হয়েছে এবং WhatsApp খোলা হচ্ছে — ছবিটি সেন্ড করুন'
      : 'Voucher PNG downloaded & opening WhatsApp — attach the image'
  );
}
