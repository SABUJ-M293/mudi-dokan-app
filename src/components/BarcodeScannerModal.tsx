import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, ImagePlus, Keyboard, ScanBarcode, X } from 'lucide-react';
import { Language } from '../types';
import { normalizeScannedBarcodeText } from '../utils/productMeta';

interface Props {
  lang: Language;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<Props> = ({ lang, onDetected, onClose }) => {
  const rawId = useId();
  const regionId = `qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  const stopScanner = async () => {
    const inst = scannerRef.current;
    if (!inst) return;
    try {
      if (inst.isScanning) {
        await inst.stop();
      }
      inst.clear();
    } catch {
      // ignore cleanup error
    } finally {
      scannerRef.current = null;
      setCameraActive(false);
    }
  };

  useEffect(() => {
    let mounted = true;

    const startCamera = async () => {
      try {
        const html5Qr = new Html5Qrcode(regionId, {
          verbose: false,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.CODABAR,
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.DATA_MATRIX,
            Html5QrcodeSupportedFormats.PDF_417,
          ],
        });
        scannerRef.current = html5Qr;

        await html5Qr.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: { width: 250, height: 140 },
          },
          (decodedText) => {
            if (!mounted || handledRef.current) return;
            const clean = normalizeScannedBarcodeText(decodedText);
            if (clean) {
              handledRef.current = true;
              stopScanner().then(() => {
                onDetectedRef.current(clean);
              });
            }
          },
          () => {
            // ignore frame decode misses
          }
        );

        if (mounted) {
          setCameraActive(true);
          setCameraError(null);
        }
      } catch (err) {
        if (!mounted) return;
        const msg = err instanceof Error ? err.message : String(err);
        setCameraActive(false);
        setCameraError(
          msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')
            ? lang === 'bn'
              ? 'ক্যামেরা পারমিশন পাওয়া যায়নি। নিচে বারকোড ছবি আপলোড করুন অথবা স্ক্যানার/কীবোর্ড দিয়ে দিন।'
              : 'Camera permission denied. Upload barcode photo or scan via USB scanner below.'
            : lang === 'bn'
            ? 'লাইভ ক্যামেরা চালু করা যায়নি। ইউএসবি স্ক্যানার বা বারকোডের ছবি দিয়ে স্ক্যান করুন।'
            : 'Camera unavailable here. Use USB scanner or upload barcode image.'
        );
      }
    };

    startCamera();

    return () => {
      mounted = false;
      stopScanner();
    };
  }, [regionId, lang]);

  const handleFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await stopScanner();
      const tempScanner = new Html5Qrcode(regionId, { verbose: false });
      const decoded = await tempScanner.scanFile(file, true);
      tempScanner.clear();
      const clean = normalizeScannedBarcodeText(decoded);
      if (clean) {
        onDetected(clean);
      }
    } catch {
      setCameraError(
        lang === 'bn'
          ? 'ছবিতে স্পষ্ট বারকোড পাওয়া যায়নি। পরিষ্কার ছবি দিন বা নিচে কোড লিখুন।'
          : 'No clear barcode detected in image. Try another photo or type barcode.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeScannedBarcodeText(manualCode);
    if (!clean) return;
    stopScanner().then(() => {
      onDetected(clean);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        stopScanner().then(onClose);
      }}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#14323A] to-[#184453] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-5 h-5" />
            <h3 className="text-sm font-bold">
              {lang === 'bn' ? 'বারকোড / QR স্ক্যানার (বাংলা ও ইংরেজি)' : 'Barcode / QR Scanner'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => stopScanner().then(onClose)}
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 relative min-h-[210px] flex items-center justify-center">
            <div id={regionId} className="w-full" />
            {!cameraActive && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white text-xs gap-2 p-4 text-center">
                <Camera className="w-6 h-6 text-emerald-400" />
                <span>{lang === 'bn' ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting camera...'}</span>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 font-medium">
              {cameraError}
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileScan}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#184453]/10 hover:bg-[#184453]/15 border border-[#184453]/25 text-[#184453] text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'ক্যামেরা / গ্যালারি থেকে বারকোড ছবি স্ক্যান' : 'Scan from Photo / Camera'}</span>
            </button>
          </div>

          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-200 space-y-2">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {lang === 'bn'
                  ? 'USB/ব্লুটুথ স্ক্যানার দিয়ে স্ক্যান করুন বা কোড লিখুন (বাংলা/EN)'
                  : 'Scan with USB scanner or type code (Bangla/EN)'}
              </span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                autoFocus
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={lang === 'bn' ? '8941100101011 বা বাংলা/EN কোড' : '8941100101011 or text'}
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#184453]/30"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[#184453] hover:bg-[#14323A] text-white text-xs font-bold whitespace-nowrap"
              >
                {lang === 'bn' ? 'যোগ করুন' : 'Match'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
