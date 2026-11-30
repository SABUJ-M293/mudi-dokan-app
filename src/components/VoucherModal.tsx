import React from 'react';
import { Download, Printer, Share2, X } from 'lucide-react';
import { Language, StoreConfig } from '../types';
import { formatMoney, formatPhoneForWA } from '../i18n';
import { renderVoucherCanvasBlob } from '../utils/exportUtils';
import { StoreMemoHeader } from './StoreMemoHeader';
import { formatMemoPhones, STORE_BRAND } from '../constants/storeBranding';

export interface PrintableVoucher {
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
  items: {
    name: string;
    unit: string;
    qty: number;
    price: number;
    itemDiscount?: number;
    total: number;
  }[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  due: number;
}

interface Props {
  voucher: PrintableVoucher;
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>;
  lang: Language;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const VoucherModal: React.FC<Props> = ({ voucher, store, lang, onClose, onToast }) => {
  const storeTitle = lang === 'bn' ? store.name : store.nameEn || store.name;
  const isCredit = voucher.voucherType === 'credit';

  const handleDownloadPng = async () => {
    const blob = await renderVoucherCanvasBlob(voucher, store, lang);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voucher-${voucher.invoiceNo}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'ভাউচার ছবি (PNG) ডাউনলোড হয়েছে' : 'Voucher PNG downloaded');
  };

  const buildWhatsappText = () => {
    const lines = [
      `*${storeTitle}* (${lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn})`,
      `${store.address || STORE_BRAND.addressBn}`,
      `${formatMemoPhones(store.phone, lang)}`,
      `${isCredit ? (lang === 'bn' ? 'বাকি ভাউচার' : 'Credit Voucher') : lang === 'bn' ? 'নগদ ক্যাশ মেমো' : 'Cash Memo'}`,
      `${lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}: ${voucher.invoiceNo}`,
      `${lang === 'bn' ? 'তারিখ' : 'Date'}: ${voucher.date}`,
      voucher.customerSerialNo
        ? `${lang === 'bn' ? 'ট্র্যাকিং/সিরিয়াল নং' : 'Serial No'}: ${voucher.customerSerialNo}`
        : null,
      `${lang === 'bn' ? 'কাস্টমার' : 'Customer'}: ${voucher.customerName}`,
      voucher.customerPhone ? `${lang === 'bn' ? 'মোবাইল' : 'Mobile'}: ${voucher.customerPhone}` : null,
      voucher.customerAddress ? `${lang === 'bn' ? 'ঠিকানা' : 'Address'}: ${voucher.customerAddress}` : null,
      `----------------`,
      ...voucher.items.map(
        (i) =>
          `${i.name} (${i.qty} ${i.unit} x ${i.price}${i.itemDiscount ? ` - ছাড় ${i.itemDiscount}` : ''}) = ${formatMoney(i.total)}`
      ),
      `----------------`,
      `${lang === 'bn' ? 'উপ-মোট' : 'Subtotal'}: ${formatMoney(voucher.subtotal)}`,
      voucher.discount > 0 ? `${lang === 'bn' ? 'মোট ছাড়' : 'Discount'}: -${formatMoney(voucher.discount)}` : null,
      `*${lang === 'bn' ? 'সর্বমোট' : 'Grand Total'}: ${formatMoney(voucher.total)}*`,
      `${lang === 'bn' ? 'জমা' : 'Paid'}: ${formatMoney(voucher.paid)}`,
      voucher.due > 0 ? `*${lang === 'bn' ? 'বাকি' : 'Due'}: ${formatMoney(voucher.due)}*` : null,
      '',
      lang === 'bn' ? 'ধন্যবাদ!' : 'Thank you!',
    ].filter(Boolean);
    return lines.join('\n');
  };

  const handleShareWhatsapp = async () => {
    const blob = await renderVoucherCanvasBlob(voucher, store, lang);
    const text = buildWhatsappText();

    // If browser supports native Web Share with image files (most mobile browsers), share the PNG directly to WhatsApp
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
      } catch {
        // Fallback to download + WhatsApp link below
      }
    }

    // Desktop fallback: download PNG image and open WhatsApp text message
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

    onToast(
      lang === 'bn'
        ? 'ভাউচার ছবি ডাউনলোড হয়েছে এবং WhatsApp খোলা হচ্ছে (ছবিটি অ্যাটাচ করুন)'
        : 'Voucher PNG downloaded & opening WhatsApp'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${isCredit ? 'bg-red-600' : 'bg-emerald-600'}`} />
            <h3 className="text-sm font-bold text-slate-900">
              {isCredit
                ? lang === 'bn'
                  ? 'বাকি ভাউচার (Credit Memo)'
                  : 'Credit Voucher'
                : lang === 'bn'
                ? 'নগদ ক্যাশ মেমো (Cash Memo)'
                : 'Cash Memo'}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div id="voucher-print-area" className="bg-white border border-slate-200 rounded-xl overflow-hidden text-xs text-slate-900">
            <div className={`h-2 w-full ${isCredit ? 'bg-red-600' : 'bg-emerald-600'}`} />
            <div className="p-5 space-y-3">
              <StoreMemoHeader
                store={store}
                lang={lang}
                accentTone={isCredit ? 'red' : 'emerald'}
                memoLabel={
                  isCredit
                    ? lang === 'bn'
                      ? 'বাকি হিসাব ভাউচার'
                      : 'CREDIT INVOICE'
                    : lang === 'bn'
                    ? 'নগদ ক্যাশ মেমো'
                    : 'CASH MEMO'
                }
              />

              <div className="flex flex-wrap justify-between gap-3 text-[11px] text-slate-600">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div>
                    <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}:</span>{' '}
                    <span className="font-mono font-bold text-slate-900">{voucher.invoiceNo}</span>
                  </div>
                  {voucher.customerSerialNo && (
                    <div>
                      <span className="font-semibold text-slate-800">
                        {lang === 'bn' ? 'ট্র্যাকিং নং' : 'Serial No'}:
                      </span>{' '}
                      <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono font-bold text-[10px] text-slate-900">
                        {voucher.customerSerialNo}
                      </span>
                    </div>
                  )}
                  <div className="break-words">
                    <span className="font-semibold text-slate-800">{lang === 'bn' ? 'কাস্টমার' : 'Customer'}:</span>{' '}
                    <span className="font-bold text-slate-900">{voucher.customerName}</span>
                  </div>
                  {voucher.customerPhone && (
                    <div className="tabular-nums">
                      <span className="font-semibold text-slate-800">{lang === 'bn' ? 'মোবাইল' : 'Mobile'}:</span>{' '}
                      {voucher.customerPhone}
                    </div>
                  )}
                  {voucher.customerAddress && (
                    <div className="break-words">
                      <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ঠিকানা' : 'Address'}:</span>{' '}
                      {voucher.customerAddress}
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="tabular-nums whitespace-nowrap">
                    <span className="font-semibold text-slate-800">{lang === 'bn' ? 'তারিখ' : 'Date'}:</span> {voucher.date}
                  </div>
                  <div>
                    {voucher.paymentMethod === 'mobile'
                      ? voucher.mobileInfo || 'bKash/Nagad'
                      : voucher.paymentMethod === 'due'
                      ? lang === 'bn'
                        ? 'বাকি (Due)'
                        : 'Due'
                      : lang === 'bn'
                      ? 'নগদ (Cash)'
                      : 'Cash'}
                  </div>
                  {voucher.salesmanName && (
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {lang === 'bn' ? 'সেলসম্যান' : 'Salesman'}: {voucher.salesmanName}
                    </div>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse border-t border-b border-dashed border-slate-300">
                  <thead>
                    <tr className="text-[11px] font-semibold text-slate-700 border-b border-slate-200">
                      <th className="py-1.5 pr-2 text-left">{lang === 'bn' ? 'পণ্য' : 'Item'}</th>
                      <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</th>
                      <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'দর' : 'Price'}</th>
                      <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'ছাড়' : 'Disc'}</th>
                      <th className="py-1.5 pl-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'মোট' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {voucher.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 pr-2 font-medium text-slate-900 break-words">{item.name}</td>
                        <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">
                          {item.qty} {item.unit}
                        </td>
                        <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(item.price)}</td>
                        <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap text-slate-500">
                          {item.itemDiscount ? formatMoney(item.itemDiscount) : '—'}
                        </td>
                        <td className="py-1.5 pl-1.5 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(item.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-slate-600">
                  <span>{lang === 'bn' ? 'উপ-মোট' : 'Subtotal'}</span>
                  <span className="tabular-nums">{formatMoney(voucher.subtotal)}</span>
                </div>
                {voucher.discount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>{lang === 'bn' ? 'মোট ছাড়' : 'Total Discount'}</span>
                    <span className="tabular-nums">-{formatMoney(voucher.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-1">
                  <span>{lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total'}</span>
                  <span className="tabular-nums">{formatMoney(voucher.total)}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>{lang === 'bn' ? 'জমা / পরিশোধ' : 'Paid'}</span>
                  <span className="tabular-nums">{formatMoney(voucher.paid)}</span>
                </div>
                {voucher.due > 0 && (
                  <div className="flex justify-between text-red-600 font-bold">
                    <span>{lang === 'bn' ? 'বাকি (পাওনা)' : 'Due Balance'}</span>
                    <span className="tabular-nums">{formatMoney(voucher.due)}</span>
                  </div>
                )}
              </div>

              <div className="text-center pt-3 border-t border-dashed border-slate-300 text-[11px] text-slate-500">
                <div>{lang === 'bn' ? 'আমাদের দোকান থেকে কেনাকাটার জন্য ধন্যবাদ!' : 'Thank you for shopping with us!'}</div>
                <div className="mt-1 text-[10px] text-slate-400">App Developed by SABUJ MAHMUD</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              onClick={() => window.print()}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>{lang === 'bn' ? 'প্রিন্ট / PDF সেভ' : 'Print / Save PDF'}</span>
            </button>
            <button
              onClick={handleDownloadPng}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              <span>{lang === 'bn' ? 'ছবি ডাউনলোড' : 'Save Image'}</span>
            </button>
            <button
              onClick={handleShareWhatsapp}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              <span>{lang === 'bn' ? 'WhatsApp ছবি' : 'WhatsApp'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
