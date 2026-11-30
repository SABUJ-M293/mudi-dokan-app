import { CashboxEntry, Customer, CustomerPayment, Language, Purchase, Sale, StoreConfig } from '../types';
import { formatMoney, getTodayISO } from '../i18n';
import { formatMemoPhones, STORE_BRAND } from '../constants/storeBranding';

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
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
  rows.push([lang === 'bn' ? '=== বিক্রয় তালিকা (Sales) ===' : '=== Sales Vouchers ===']);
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
  rows.push([lang === 'bn' ? '=== ক্রয় তালিকা (Purchases) ===' : '=== Purchases ===']);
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
  rows.push([lang === 'bn' ? '=== ক্যাশ বক্স লেনদেন (Cash Box) ===' : '=== Cash Box ===']);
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
  rows.push([lang === 'bn' ? '=== তারিখ-ভিত্তিক বাজার ও ভাউচার ===' : '=== Date-wise Purchases & Vouchers ===']);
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
  rows.push([lang === 'bn' ? '=== বাকি জমা / পেলাম ইতিহাস ===' : '=== Payment History (Pelam) ===']);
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

export async function renderVoucherCanvasBlob(
  sale: {
    invoiceNo: string;
    date: string;
    voucherType: 'cash' | 'credit';
    customerName: string;
    customerPhone?: string;
    customerAddress?: string;
    customerSerialNo?: string;
    paymentMethod: string;
    mobileInfo?: string;
    items: { name: string; unit: string; qty: number; price: number; itemDiscount?: number; total: number }[];
    subtotal: number;
    discount: number;
    total: number;
    paid: number;
    due: number;
  },
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>,
  lang: Language
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const width = 720;
  const lineHeight = 36;
  const extraCustLines = (sale.customerAddress ? 24 : 0) + (sale.customerSerialNo ? 22 : 0);
  const headerH = 290 + extraCustLines;
  const tableHeaderH = 42;
  const itemsH = sale.items.length * lineHeight + 20;
  const summaryH = 190 + (sale.discount > 0 ? 30 : 0) + (sale.due > 0 ? 30 : 0);
  const footerH = 92;
  const totalHeight = headerH + tableHeaderH + itemsH + summaryH + footerH;

  canvas.width = width;
  canvas.height = totalHeight;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);

  // Colored top banner bar
  ctx.fillStyle = sale.voucherType === 'credit' ? '#DC2626' : '#059669';
  ctx.fillRect(0, 0, width, 16);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 24, width - 24, totalHeight - 36);

  try {
    const logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = STORE_BRAND.logoUrl;
    });
    if (logoImg) {
      ctx.drawImage(logoImg, 44, 54, 72, 72);
    }
  } catch {
    // Ignore logo load error
  }

  const storeTitle = lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn;
  let y = 52;

  ctx.fillStyle = '#475569';
  ctx.font = '13px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(lang === 'bn' ? STORE_BRAND.bismillahBn : STORE_BRAND.bismillahEn, width / 2, y);
  y += 28;

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(storeTitle, width / 2 + 24, y);
  y += 24;

  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 15px "Hind Siliguri", sans-serif';
  ctx.fillText(lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn, width / 2 + 24, y);
  y += 24;

  ctx.fillStyle = '#475569';
  ctx.font = '13px "Hind Siliguri", sans-serif';
  const tagline = lang === 'bn' ? STORE_BRAND.taglineBn : STORE_BRAND.taglineEn;
  const tagSplitIdx = tagline.lastIndexOf(' ', 66);
  if (tagline.length > 68 && tagSplitIdx > 20) {
    ctx.fillText(tagline.slice(0, tagSplitIdx), width / 2, y);
    y += 18;
    ctx.fillText(tagline.slice(tagSplitIdx + 1), width / 2, y);
  } else {
    ctx.fillText(tagline, width / 2, y);
  }
  y += 22;

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
  ctx.fillText(store.address || STORE_BRAND.addressBn, width / 2, y);
  y += 20;
  ctx.fillStyle = '#0F172A';
  ctx.fillText(formatMemoPhones(store.phone, lang), width / 2, y);
  y += 24;

  // Voucher badge text
  ctx.fillStyle = sale.voucherType === 'credit' ? '#DC2626' : '#059669';
  ctx.font = 'bold 16px "Hind Siliguri", sans-serif';
  const badgeText =
    sale.voucherType === 'credit'
      ? lang === 'bn'
        ? '— বাকি হিসাব ভাউচার (Credit Memo) —'
        : '— CREDIT VOUCHER —'
      : lang === 'bn'
      ? '— নগদ ক্যাশ মেমো (Cash Memo) —'
      : '— CASH MEMO —';
  ctx.fillText(badgeText, width / 2, y);
  y += 20;

  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(36, y);
  ctx.lineTo(width - 36, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 30;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 16px "Hind Siliguri", sans-serif';
  ctx.fillText(`${lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}: ${sale.invoiceNo}`, 36, y);
  ctx.textAlign = 'right';
  ctx.fillText(`${lang === 'bn' ? 'তারিখ' : 'Date'}: ${sale.date}`, width - 36, y);
  y += 26;

  ctx.textAlign = 'left';
  ctx.font = '16px "Hind Siliguri", sans-serif';
  ctx.fillStyle = '#334155';
  if (sale.customerSerialNo) {
    ctx.fillText(
      `${lang === 'bn' ? 'ট্র্যাকিং/সিরিয়াল নং' : 'Serial No'}: ${sale.customerSerialNo}`,
      36,
      y
    );
    y += 22;
  }
  ctx.fillText(
    `${lang === 'bn' ? 'কাস্টমার' : 'Customer'}: ${sale.customerName}${sale.customerPhone ? ` · ${lang === 'bn' ? 'মোবাইল' : 'Mobile'}: ${sale.customerPhone}` : ''}`,
    36,
    y
  );
  y += 24;
  if (sale.customerAddress) {
    const cleanAddr = sale.customerAddress.length > 68 ? sale.customerAddress.slice(0, 67) + '…' : sale.customerAddress;
    ctx.fillText(`${lang === 'bn' ? 'ঠিকানা' : 'Address'}: ${cleanAddr}`, 36, y);
    y += 24;
  }

  // Table header
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(36, y, width - 72, 38);
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 15px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(lang === 'bn' ? 'পণ্য' : 'Item', 46, y + 24);
  ctx.textAlign = 'right';
  ctx.fillText(lang === 'bn' ? 'পরিমাণ' : 'Qty', 400, y + 24);
  ctx.fillText(lang === 'bn' ? 'দর' : 'Price', 505, y + 24);
  ctx.fillText(lang === 'bn' ? 'ছাড়' : 'Disc', 585, y + 24);
  ctx.fillText(lang === 'bn' ? 'মোট' : 'Total', width - 46, y + 24);
  y += 52;

  ctx.font = '15px "Hind Siliguri", sans-serif';
  sale.items.forEach((item) => {
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'left';
    const shortName = item.name.length > 26 ? item.name.slice(0, 25) + '…' : item.name;
    ctx.fillText(shortName, 46, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.fillText(`${item.qty} ${item.unit}`, 400, y);
    ctx.fillText(formatMoney(item.price), 505, y);
    ctx.fillText(item.itemDiscount ? formatMoney(item.itemDiscount) : '—', 585, y);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px "Hind Siliguri", sans-serif';
    ctx.fillText(formatMoney(item.total), width - 46, y);
    ctx.font = '15px "Hind Siliguri", sans-serif';
    y += lineHeight;
  });

  y += 10;
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(36, y);
  ctx.lineTo(width - 36, y);
  ctx.stroke();
  y += 28;

  const drawRow = (label: string, val: string, color = '#334155', bold = false) => {
    ctx.font = `${bold ? 'bold 19px' : '16px'} "Hind Siliguri", sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(label, 350, y);
    ctx.textAlign = 'right';
    ctx.fillText(val, width - 46, y);
    y += 30;
  };

  drawRow(lang === 'bn' ? 'উপ-মোট' : 'Subtotal', formatMoney(sale.subtotal));
  if (sale.discount > 0) drawRow(lang === 'bn' ? 'মোট ছাড়' : 'Total Discount', '-' + formatMoney(sale.discount));
  drawRow(lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total', formatMoney(sale.total), '#0F172A', true);
  drawRow(lang === 'bn' ? 'জমা / পরিশোধ' : 'Paid', formatMoney(sale.paid), '#059669', true);
  if (sale.due > 0) drawRow(lang === 'bn' ? 'বাকি (পাওনা)' : 'Due Balance', formatMoney(sale.due), '#DC2626', true);

  y += 14;
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(36, y);
  ctx.lineTo(width - 36, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 30;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '15px "Hind Siliguri", sans-serif';
  ctx.fillText(lang === 'bn' ? 'আমাদের দোকান থেকে কেনাকাটার জন্য ধন্যবাদ!' : 'Thank you for shopping with us!', width / 2, y);
  y += 22;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '12px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('App Developed by SABUJ MAHMUD', width / 2, y);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}
