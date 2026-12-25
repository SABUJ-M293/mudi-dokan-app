import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  ExternalLink,
  FileText,
  Printer,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { Language } from '../types';
import {
  buildStandalonePrintHtml,
  getSavedBtPrinterName,
  getSavedPaperSize,
  isRunningInsideIframe,
  isWebBluetoothSupported,
  PaperSize,
  printViaBluetoothPrinter,
  printViaHiddenIframe,
  renderElementToPngFallback,
  savePaperSize,
} from '../utils/printUtils';

interface Props {
  open: boolean;
  onClose: () => void;
  getSourceElement: () => HTMLElement | null;
  title: string;
  defaultPaperSize?: PaperSize;
  lang: Language;
  onRenderPngBlob?: () => Promise<Blob | null>;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const PrinterSelectModal: React.FC<Props> = ({
  open,
  onClose,
  getSourceElement,
  title,
  defaultPaperSize,
  lang,
  onRenderPngBlob,
  onToast,
}) => {
  const [paperSize, setPaperSize] = useState<PaperSize>(() =>
    defaultPaperSize === 'a4' ? 'a4' : getSavedPaperSize(defaultPaperSize || 'voucher')
  );
  const [iframePrintHtml, setIframePrintHtml] = useState<string>('');
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [preparing, setPreparing] = useState(false);
  const [systemPrinting, setSystemPrinting] = useState(false);
  const [iframeFallbackVisible, setIframeFallbackVisible] = useState(false);
  const [btPrinting, setBtPrinting] = useState(false);
  const [sharePrinting, setSharePrinting] = useState(false);
  const [savedBtName, setSavedBtName] = useState(() => getSavedBtPrinterName());

  const inIframe = isRunningInsideIframe();
  const btSupported = isWebBluetoothSupported();

  useEffect(() => {
    if (open) {
      setPaperSize(defaultPaperSize === 'a4' ? 'a4' : getSavedPaperSize(defaultPaperSize || 'voucher'));
    }
  }, [open, defaultPaperSize]);

  useEffect(() => {
    if (!open) {
      setIframeFallbackVisible(false);
      return;
    }

    let cancelled = false;
    let createdUrl = '';

    const prepare = async () => {
      setPreparing(true);
      try {
        const el = getSourceElement();
        if (!el) return;
        const [tabHtml, directHtml] = await Promise.all([
          buildStandalonePrintHtml({
            sourceEl: el,
            title,
            paperSize,
            lang,
            autoTriggerPrint: true,
          }),
          buildStandalonePrintHtml({
            sourceEl: el,
            title,
            paperSize,
            lang,
            autoTriggerPrint: false,
          }),
        ]);
        if (cancelled) return;
        setIframePrintHtml(directHtml);
        const blob = new Blob([tabHtml], { type: 'text/html;charset=utf-8' });
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      } finally {
        if (!cancelled) setPreparing(false);
      }
    };

    void prepare();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
      setBlobUrl('');
    };
  }, [open, paperSize, title, lang, getSourceElement]);

  if (!open) return null;

  const handleChangePaper = (next: PaperSize) => {
    setPaperSize(next);
    if (defaultPaperSize !== 'a4') {
      savePaperSize(next);
    }
  };

  const handleDirectSystemPrint = async () => {
    if (systemPrinting) return;
    setSystemPrinting(true);
    try {
      let html = iframePrintHtml;
      if (!html) {
        const el = getSourceElement();
        if (!el) {
          onToast(lang === 'bn' ? 'প্রিন্টের তথ্য পাওয়া যায়নি' : 'Nothing to print', 'warning');
          return;
        }
        html = await buildStandalonePrintHtml({
          sourceEl: el,
          title,
          paperSize,
          lang,
          autoTriggerPrint: false,
        });
      }
      const res = await printViaHiddenIframe(html);
      if (res === 'blocked') {
        setIframeFallbackVisible(true);
        onToast(
          lang === 'bn'
            ? 'এই উইন্ডো থেকে সরাসরি প্রিন্ট ব্লক করা আছে — নিচের "প্রিন্ট পেজ খুলুন" বাটনে ক্লিক করুন'
            : 'Direct print blocked here — click "Open Print Tab" below',
          'warning'
        );
      }
    } finally {
      setSystemPrinting(false);
    }
  };

  const handleBluetoothPrint = async () => {
    if (btPrinting) return;
    if (!btSupported) {
      onToast(
        lang === 'bn'
          ? 'এই ব্রাউজারে ব্লুটুথ প্রিন্টার সাপোর্ট নেই। সিস্টেম প্রিন্টার অথবা মোবাইল প্রিন্ট অ্যাপ ব্যবহার করুন।'
          : 'Bluetooth printing requires Chrome/Android. Use System Printer or Mobile Print.',
        'warning'
      );
      return;
    }

    setBtPrinting(true);
    try {
      let pngBlob: Blob | null = null;
      if (onRenderPngBlob) {
        pngBlob = await onRenderPngBlob();
      }
      if (!pngBlob) {
        const el = getSourceElement();
        if (el) pngBlob = await renderElementToPngFallback(el);
      }
      if (!pngBlob) {
        onToast(lang === 'bn' ? 'প্রিন্ট ছবি তৈরি করা যায়নি' : 'Could not render print image', 'error');
        return;
      }

      const btWidth: '58mm' | '80mm' = paperSize === '58mm' ? '58mm' : '80mm';
      const { printerName } = await printViaBluetoothPrinter({
        pngBlob,
        paperSize: btWidth,
        lang,
      });
      setSavedBtName(printerName);
      onToast(
        lang === 'bn'
          ? `${printerName} প্রিন্টারে ভাউচার প্রিন্ট পাঠানো হয়েছে`
          : `Sent to Bluetooth printer: ${printerName}`
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('cancel') || msg.toLowerCase().includes('user cancelled')) {
        return;
      }
      onToast(
        msg ||
          (lang === 'bn'
            ? 'ব্লুটুথ প্রিন্টারের সাথে সংযোগ হয়নি। প্রিন্টার চালু আছে কিনা দেখুন।'
            : 'Could not connect to Bluetooth printer.'),
        'warning'
      );
    } finally {
      setBtPrinting(false);
    }
  };

  const handleMobileSharePrint = async () => {
    if (sharePrinting) return;
    setSharePrinting(true);
    try {
      let pngBlob: Blob | null = null;
      if (onRenderPngBlob) {
        pngBlob = await onRenderPngBlob();
      }
      if (!pngBlob) {
        const el = getSourceElement();
        if (el) pngBlob = await renderElementToPngFallback(el);
      }
      if (!pngBlob) {
        onToast(lang === 'bn' ? 'ভাউচার ছবি তৈরি করা যায়নি' : 'Failed to prepare voucher image', 'error');
        return;
      }

      const safeTitle = title.replace(/[^\w\u0980-\u09FF-]+/g, '_');
      const file = new File([pngBlob], `${safeTitle}.png`, { type: 'image/png' });

      if (typeof navigator !== 'undefined' && 'share' in navigator && 'canShare' in navigator) {
        try {
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({
              title,
              files: [file],
            });
            return;
          }
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
        }
      }

      const url = URL.createObjectURL(pngBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeTitle}.png`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(
        lang === 'bn'
          ? 'প্রিন্ট উপযোগী ভাউচার ছবি ডাউনলোড হয়েছে — আপনার প্রিন্টার অ্যাপ থেকে প্রিন্ট করুন'
          : 'Print-ready PNG saved — open with your printer app'
      );
    } finally {
      setSharePrinting(false);
    }
  };

  const paperOptions: {
    id: PaperSize;
    bn: string;
    en: string;
    descBn: string;
    descEn: string;
    hintBn: string;
    hintEn: string;
  }[] = [
    {
      id: 'voucher',
      bn: 'ভাউচার মাপ',
      en: 'Voucher Size',
      descBn: 'HP / A4 / কাটা পেপার',
      descEn: 'HP / A4 / Cut Paper',
      hintBn: 'বর্তমান ভাউচারের মাপেই (৯০ মি.মি.) প্রিন্ট হবে — A4 বা কাটা ভাউচার পেপারে পুরো পেজ নষ্ট না হয়ে সঠিক সাইজে আসবে।',
      hintEn: 'Prints at exact compact voucher width (90mm) on A4 or cut voucher paper without stretching.',
    },
    {
      id: '80mm',
      bn: '80mm POS রোল',
      en: '80mm POS Roll',
      descBn: 'স্ট্যান্ডার্ড থার্মাল রোল',
      descEn: 'Standard Thermal Roll',
      hintBn: '80mm POS থার্মাল রোল স্টিকার/পেপারের মাপে অটো সাইজ হয়ে প্রিন্ট হবে।',
      hintEn: 'Automatically formats to fit 80mm thermal POS receipt roll.',
    },
    {
      id: '58mm',
      bn: '58mm মিনি রোল',
      en: '58mm Mini Roll',
      descBn: 'পকেট / ছোট ব্লুটুথ POS',
      descEn: 'Mini / Pocket POS',
      hintBn: '58mm ছোট থার্মাল রোল প্রিন্টারের মাপে অটো সাইজ হয়ে প্রিন্ট হবে।',
      hintEn: 'Automatically formats to fit 58mm compact thermal roll.',
    },
    {
      id: 'a4',
      bn: 'A4 ফুল পেজ',
      en: 'A4 Full Page',
      descBn: 'বড় রিপোর্ট / PDF',
      descEn: 'Full Report / PDF',
      hintBn: 'বড় হিসাব, কাস্টমার লেজার বা সম্পূর্ণ A4 পেজে প্রিন্ট/PDF করার জন্য।',
      hintEn: 'Full-width A4 layout for reports, ledgers, or PDF.',
    },
  ];
  const activePaperOption = paperOptions.find((o) => o.id === paperSize) || paperOptions[0];

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold truncate">
                {lang === 'bn' ? 'প্রিন্টার সিলেক্ট ও প্রিন্ট' : 'Select Printer & Print'}
              </h3>
              <p className="text-[11px] text-slate-300 truncate">{title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300 shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Paper Size Selector */}
          <div>
            <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              <span>{lang === 'bn' ? '১. প্রিন্টার ও কাগজের মাপ (Paper Size) নির্বাচন করুন:' : '1. Select Printer & Paper Size:'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {paperOptions.map((opt) => {
                const active = paperSize === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleChangePaper(opt.id)}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-emerald-50 border-emerald-600 ring-1 ring-emerald-600'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-xs font-extrabold ${active ? 'text-emerald-900' : 'text-slate-900'}`}>
                        {lang === 'bn' ? opt.bn : opt.en}
                      </span>
                      {active && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">
                      {lang === 'bn' ? opt.descBn : opt.descEn}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200/80 rounded-lg px-2.5 py-1.5 leading-snug">
              {lang === 'bn' ? activePaperOption.hintBn : activePaperOption.hintEn}
            </p>
          </div>

          {/* Printer Selection Options */}
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-700">
              {lang === 'bn' ? '২. আপনার প্রিন্টার সিলেক্ট করুন:' : '2. Choose Printer:'}
            </div>

            {/* Option 1: System Printer Selection Dialog (USB / Wi-Fi / Android Print Service / PDF) */}
            {inIframe && blobUrl ? (
              <a
                href={blobUrl}
                target="_blank"
                rel="noopener"
                onClick={() => {
                  onToast(
                    lang === 'bn'
                      ? 'প্রিন্টার সিলেক্ট পেজ খোলা হচ্ছে — প্রিন্টার বেছে প্রিন্ট করুন'
                      : 'Opening printer selection page...'
                  );
                }}
                className="w-full p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-between gap-3 transition-colors shadow-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 text-left">
                    <div className="text-xs sm:text-sm font-extrabold">
                      {lang === 'bn'
                        ? 'সিস্টেম প্রিন্টার সিলেক্ট ও প্রিন্ট করুন'
                        : 'Select System Printer & Print'}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      {lang === 'bn'
                        ? 'USB / Wi-Fi / লোকাল প্রিন্টার অথবা PDF সেভ সিলেক্ট অপশন খুলবে'
                        : 'Opens USB / Wi-Fi / OS printer picker or Save as PDF'}
                    </div>
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-emerald-300 shrink-0" />
              </a>
            ) : (
              <button
                type="button"
                disabled={preparing || systemPrinting}
                onClick={handleDirectSystemPrint}
                className="w-full p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white flex items-center justify-between gap-3 transition-colors shadow-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 text-left">
                    <div className="text-xs sm:text-sm font-extrabold">
                      {systemPrinting || preparing
                        ? lang === 'bn'
                          ? 'প্রিন্টার লিস্ট প্রস্তুত হচ্ছে...'
                          : 'Preparing printer dialog...'
                        : lang === 'bn'
                        ? 'সিস্টেম প্রিন্টার সিলেক্ট ও প্রিন্ট করুন'
                        : 'Select System Printer & Print'}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      {lang === 'bn'
                        ? 'USB / Wi-Fi / মোবাইল প্রিন্ট সার্ভিস / PDF প্রিন্টার সিলেক্ট করুন'
                        : 'Choose USB / Wi-Fi / Android Print Service / Save as PDF'}
                    </div>
                  </div>
                </div>
              </button>
            )}

            {/* Direct standalone print tab fallback if browser blocked hidden iframe print */}
            {!inIframe && blobUrl && (
              <div
                className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                  iframeFallbackVisible
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <span className="text-[11px] font-medium">
                  {iframeFallbackVisible
                    ? lang === 'bn'
                      ? 'প্রিন্ট ডায়ালগ না আসলে এখানে ক্লিক করুন:'
                      : 'Printer dialog blocked? Open print page:'
                    : lang === 'bn'
                    ? 'অথবা আলাদা ট্যাবে প্রিন্টার সিলেক্ট খুলুন:'
                    : 'Or open print dialog in new tab:'}
                </span>
                <a
                  href={blobUrl}
                  target="_blank"
                  rel="noopener"
                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'প্রিন্ট পেজ খুলুন' : 'Open Print Tab'}</span>
                </a>
              </div>
            )}

            {/* Option 2: Direct Web Bluetooth POS Thermal Printer */}
            <button
              type="button"
              disabled={btPrinting}
              onClick={handleBluetoothPrint}
              className="w-full p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/80 disabled:opacity-60 text-slate-900 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Bluetooth className="w-5 h-5" />
                </div>
                <div className="min-w-0 text-left">
                  <div className="text-xs sm:text-sm font-extrabold text-indigo-950">
                    {btPrinting
                      ? lang === 'bn'
                        ? 'ব্লুটুথ প্রিন্টারে পাঠানো হচ্ছে...'
                        : 'Printing via Bluetooth...'
                      : lang === 'bn'
                      ? 'ব্লুটুথ থার্মাল প্রিন্টার সিলেক্ট করুন'
                      : 'Select Bluetooth POS Printer'}
                  </div>
                  <div className="text-[11px] text-indigo-700 mt-0.5 truncate">
                    {savedBtName
                      ? lang === 'bn'
                        ? `সর্বশেষ প্রিন্টার: ${savedBtName} (পুনরায় সিলেক্ট করতে ক্লিক করুন)`
                        : `Last: ${savedBtName} (Click to select & print)`
                      : lang === 'bn'
                      ? '58mm / 80mm ব্লুটুথ POS প্রিন্টারে সরাসরি বাংলা রসিদ প্রিন্ট'
                      : 'Direct 58mm / 80mm thermal BLE printing'}
                  </div>
                </div>
              </div>
            </button>

            {/* Option 3: Mobile Print App / RawBT / Share Sheet */}
            <button
              type="button"
              disabled={sharePrinting}
              onClick={handleMobileSharePrint}
              className="w-full p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-900 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div className="min-w-0 text-left">
                  <div className="text-xs sm:text-sm font-bold text-slate-900">
                    {sharePrinting
                      ? lang === 'bn'
                        ? 'ভাউচার তৈরি হচ্ছে...'
                        : 'Preparing...'
                      : lang === 'bn'
                      ? 'মোবাইল প্রিন্ট অ্যাপ / RawBT / শেয়ার'
                      : 'Mobile Print App / RawBT / Share'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {lang === 'bn'
                      ? 'RawBT, Epson, HP, Canon বা ফোনের প্রিন্ট অ্যাপে পাঠান'
                      : 'Send to RawBT or phone printer service'}
                  </div>
                </div>
              </div>
              <Share2 className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
