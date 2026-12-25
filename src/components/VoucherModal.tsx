import React, { useRef, useState } from 'react';
import { Copy, Download, MessageSquare, Printer, Share2, X } from 'lucide-react';
import { Language, StoreConfig } from '../types';
import { formatMoney } from '../i18n';
import { renderVoucherCanvasBlob, shareVoucherImageOnWhatsApp } from '../utils/exportUtils';
import { StoreMemoHeader } from './StoreMemoHeader';
import { PrinterSelectModal } from './PrinterSelectModal';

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
  totalLedgerDue?: number;
  timeStr?: string;
  paymentEntries?: { date: string; time?: string; method: string; amount: number }[];
}

interface Props {
  voucher: PrintableVoucher;
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>;
  lang: Language;
  onClose: () => void;
  onToast: (msg: string) => void;
}

function buildDefaultVoucherSms(
  voucher: PrintableVoucher,
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>,
  lang: Language
): string {
  const shopName = lang === 'bn' ? store.name : store.nameEn || store.name;
  if (lang === 'bn') {
    const duePart = voucher.due > 0 ? `, বাকি: ${formatMoney(voucher.due)}` : '';
    const ledgerPart =
      typeof voucher.totalLedgerDue === 'number' && voucher.totalLedgerDue > 0
        ? `, সর্বমোট বাকি পাওনা: ${formatMoney(voucher.totalLedgerDue)}`
        : '';
    return `${shopName}\nআমাদের দোকান থেকে কেনাকাটা করার জন্য ধন্যবাদ।\nভাউচার নং: ${voucher.invoiceNo}\nআপনার মোট বিল: ${formatMoney(voucher.total)}, পরিশোধ: ${formatMoney(voucher.paid)}${duePart}${ledgerPart}।`;
  }
  const duePart = voucher.due > 0 ? `, Due: ${formatMoney(voucher.due)}` : '';
  const ledgerPart =
    typeof voucher.totalLedgerDue === 'number' && voucher.totalLedgerDue > 0
      ? `, Total Ledger Due: ${formatMoney(voucher.totalLedgerDue)}`
      : '';
  return `${shopName}\nThank you for shopping with us.\nInvoice: ${voucher.invoiceNo}\nTotal Bill: ${formatMoney(voucher.total)}, Paid: ${formatMoney(voucher.paid)}${duePart}${ledgerPart}.`;
}

export const VoucherModal: React.FC<Props> = ({ voucher, store, lang, onClose, onToast }) => {
  const isCredit = voucher.voucherType === 'credit';
  const printAreaRef = useRef<HTMLDivElement>(null);
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [showSmsBox, setShowSmsBox] = useState(false);
  const [smsPhone, setSmsPhone] = useState(voucher.customerPhone || '');
  const [smsText, setSmsText] = useState(() => buildDefaultVoucherSms(voucher, store, lang));
  const cleanSmsPhone = smsPhone.trim().replace(/\s+/g, '');
  const smsHref = cleanSmsPhone
    ? `sms:${encodeURIComponent(cleanSmsPhone)}?body=${encodeURIComponent(smsText)}`
    : `sms:?body=${encodeURIComponent(smsText)}`;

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

  const handleShareWhatsapp = async () => {
    await shareVoucherImageOnWhatsApp(voucher, store, lang, onToast);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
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
          <div id="voucher-print-area" ref={printAreaRef} className="w-full max-w-[340px] mx-auto bg-white border border-slate-300 rounded-xl overflow-hidden text-[11px] text-slate-900 shadow-xs">
            <div className={`h-2 w-full ${isCredit ? 'bg-red-600' : 'bg-emerald-600'}`} />
            <div className="p-4 space-y-2.5">
              <StoreMemoHeader
                store={store}
                lang={lang}
                compact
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
                  {voucher.timeStr && (
                    <div className="tabular-nums whitespace-nowrap text-[10px] text-slate-700">
                      <span className="font-semibold text-slate-800">{lang === 'bn' ? 'সময়' : 'Time'}:</span> {voucher.timeStr}
                    </div>
                  )}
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
                <table className="w-full border-collapse border border-dashed border-slate-300">
                  <thead>
                    <tr className="text-[10.5px] font-bold text-slate-700 bg-slate-50/70 border-b border-dashed border-slate-300">
                      <th className="py-1.5 px-1 text-center whitespace-nowrap border-r border-dashed border-slate-300 w-7">{lang === 'bn' ? 'ক্র.মি.' : 'SL'}</th>
                      <th className="py-1.5 px-1.5 text-left border-r border-dashed border-slate-300">{lang === 'bn' ? 'পণ্য' : 'Item'}</th>
                      <th className="py-1.5 px-1 text-right whitespace-nowrap border-r border-dashed border-slate-300">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</th>
                      <th className="py-1.5 px-1 text-right whitespace-nowrap border-r border-dashed border-slate-300">{lang === 'bn' ? 'দর' : 'Price'}</th>
                      <th className="py-1.5 px-1 text-right whitespace-nowrap border-r border-dashed border-slate-300">{lang === 'bn' ? 'ছাড়' : 'Disc'}</th>
                      <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'মোট' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {voucher.items.map((item, idx) => (
                      <tr key={idx} className="border-b border-dashed border-slate-200">
                        <td className="py-1.5 px-1 text-center font-semibold text-slate-600 tabular-nums border-r border-dashed border-slate-300">{idx + 1}</td>
                        <td className="py-1.5 px-1.5 font-medium text-slate-900 break-words border-r border-dashed border-slate-300">{item.name}</td>
                        <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap border-r border-dashed border-slate-300">
                          {item.qty} {item.unit}
                        </td>
                        <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap border-r border-dashed border-slate-300">{formatMoney(item.price)}</td>
                        <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap text-slate-500 border-r border-dashed border-slate-300">
                          {item.itemDiscount ? formatMoney(item.itemDiscount) : '—'}
                        </td>
                        <td className="py-1.5 px-1.5 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(item.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-dashed border-slate-300">
                    <tr className="text-slate-600">
                      <td colSpan={2} className="py-1 px-1.5 border-r border-dashed border-slate-300">{lang === 'bn' ? 'উপ-মোট' : 'Subtotal'}</td>
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="py-1 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(voucher.subtotal)}</td>
                    </tr>
                    {voucher.discount > 0 && (
                      <tr className="text-slate-600">
                        <td colSpan={2} className="py-1 px-1.5 border-r border-dashed border-slate-300">{lang === 'bn' ? 'মোট ছাড়' : 'Total Discount'}</td>
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="py-1 px-1.5 text-right tabular-nums whitespace-nowrap">-{formatMoney(voucher.discount)}</td>
                      </tr>
                    )}
                    <tr className="text-xs font-extrabold text-slate-900 border-t border-dashed border-slate-300 bg-slate-50/60">
                      <td colSpan={2} className="py-1.5 px-1.5 border-r border-dashed border-slate-300">{lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total'}</td>
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(voucher.total)}</td>
                    </tr>
                    <tr className="text-emerald-700 font-bold">
                      <td colSpan={2} className="py-1 px-1.5 border-r border-dashed border-slate-300">{lang === 'bn' ? 'জমা / পরিশোধ' : 'Paid'}</td>
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="border-r border-dashed border-slate-300" />
                      <td className="py-1 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(voucher.paid)}</td>
                    </tr>
                    {voucher.due > 0 && (
                      <tr className="text-red-600 font-bold">
                        <td colSpan={2} className="py-1 px-1.5 border-r border-dashed border-slate-300">
                          {typeof voucher.totalLedgerDue === 'number'
                            ? lang === 'bn'
                              ? 'এই ভাউচারে বাকি'
                              : 'Invoice Due'
                            : lang === 'bn'
                            ? 'বাকি (পাওনা)'
                            : 'Due Balance'}
                        </td>
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="py-1 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(voucher.due)}</td>
                      </tr>
                    )}
                    {typeof voucher.totalLedgerDue === 'number' && (
                      <tr className="text-[11px] font-extrabold text-rose-900 border-t border-dashed border-slate-300">
                        <td colSpan={2} className="py-1.5 px-1.5 border-r border-dashed border-slate-300">{lang === 'bn' ? 'সর্বমোট পাওনা (খাতা)' : 'Total Ledger Due'}</td>
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="border-r border-dashed border-slate-300" />
                        <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(voucher.totalLedgerDue)}</td>
                      </tr>
                    )}
                  </tfoot>
                </table>
              </div>

              <div className="space-y-1 pt-0.5">
                {voucher.paymentEntries && voucher.paymentEntries.length > 0 && (
                  <div className="mt-1.5 pt-1.5 border-t border-dashed border-slate-200 space-y-0.5 text-[10px] text-slate-600">
                    <div className="font-bold text-slate-700">
                      {lang === 'bn' ? 'জমা / পরিশোধ বিবরণ:' : 'Payment History:'}
                    </div>
                    {voucher.paymentEntries.map((pe, idx) => (
                      <div key={idx} className="flex justify-between gap-2 tabular-nums">
                        <span className="truncate">
                          {pe.date}{pe.time ? ` · ${pe.time}` : ''} ({pe.method})
                        </span>
                        <span className="font-semibold text-emerald-700 shrink-0">{formatMoney(pe.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="text-center pt-3 border-t border-dashed border-slate-300 text-[11px] text-slate-500">
                <div>{lang === 'bn' ? 'আমাদের দোকান থেকে কেনাকাটার জন্য ধন্যবাদ!' : 'Thank you for shopping with us!'}</div>
                <div className="mt-1 text-[10px] text-slate-400">App Developed by SABUJ MAHMUD</div>
              </div>
            </div>
          </div>

          {showSmsBox && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-sky-900">
                  {lang === 'bn' ? 'কাস্টমারকে SMS পাঠান (ঐচ্ছিক)' : 'Send SMS to Customer (Optional)'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowSmsBox(false)}
                  className="w-6 h-6 rounded-md hover:bg-sky-100 text-sky-700 flex items-center justify-center text-xs"
                  aria-label="Close SMS"
                >
                  ✕
                </button>
              </div>
              <input
                type="tel"
                value={smsPhone}
                onChange={(e) => setSmsPhone(e.target.value)}
                placeholder={lang === 'bn' ? 'মোবাইল নম্বর লিখুন (যেমন 017XXXXXXXX)' : 'Mobile number (e.g. 017XXXXXXXX)'}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-sky-200 bg-white text-xs text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-400/30"
              />
              <textarea
                rows={3}
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-sky-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-400/30"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(smsText);
                    onToast(lang === 'bn' ? 'SMS মেসেজ কপি হয়েছে' : 'SMS text copied!');
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                </button>
                <a
                  href={smsHref}
                  onClick={() => {
                    onToast(lang === 'bn' ? 'SMS অ্যাপ চালু হচ্ছে...' : 'Opening SMS app...');
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'SMS পাঠান' : 'Send SMS'}</span>
                </a>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setShowPrinterModal(true)}
              className="min-h-[44px] px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'প্রিন্ট / প্রিন্টার সিলেক্ট' : 'Print'}</span>
            </button>
            <button
              onClick={handleDownloadPng}
              className="min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'ছবি ডাউনলোড' : 'Save Image'}</span>
            </button>
            <button
              onClick={handleShareWhatsapp}
              className="min-h-[44px] px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'WhatsApp ছবি' : 'WhatsApp'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSmsBox((v) => !v)}
              className={`min-h-[44px] px-2.5 py-2 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 ${
                showSmsBox ? 'bg-sky-700 ring-2 ring-sky-300' : 'bg-sky-600 hover:bg-sky-700'
              }`}
            >
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'SMS মেসেজ' : 'SMS'}</span>
            </button>
          </div>
        </div>
      </div>

      <PrinterSelectModal
        open={showPrinterModal}
        onClose={() => setShowPrinterModal(false)}
        getSourceElement={() => printAreaRef.current}
        title={`${voucher.invoiceNo} — ${voucher.customerName}`}
        defaultPaperSize="voucher"
        lang={lang}
        onRenderPngBlob={() => renderVoucherCanvasBlob(voucher, store, lang)}
        onToast={(msg) => onToast(msg)}
      />
    </div>
  );
};
