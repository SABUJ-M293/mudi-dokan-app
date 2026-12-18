import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, Upload, X } from 'lucide-react';
import { Language } from '../types';
import { compressImageFileToDataUrl } from '../utils/customerMeta';

interface Props {
  lang: Language;
  title?: string;
  customerName?: string;
  initialPhoto?: string;
  forceCameraOnOpen?: boolean;
  onSave: (photoDataUrl: string) => void;
  onClose: () => void;
}

export const CustomerPhotoModal: React.FC<Props> = ({
  lang,
  title,
  customerName,
  initialPhoto,
  forceCameraOnOpen = false,
  onSave,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>(forceCameraOnOpen ? '' : initialPhoto || '');

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCamera();
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          lang === 'bn'
            ? 'সরাসরি ক্যামেরা চালু না হলে এখানে ট্যাপ করে ছবি তুলুন বা গ্যালারি থেকে দিন।'
            : 'Tap here to open device camera or pick a photo.'
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 640 }, height: { ideal: 640 } },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError(
          lang === 'bn'
            ? 'এখানে ট্যাপ করে মোবাইল ক্যামেরা বা ল্যাপটপ থেকে ছবি নির্বাচন করুন।'
            : 'Tap here to open mobile camera or upload from laptop.'
        );
      }
    },
    [lang, stopCamera]
  );

  useEffect(() => {
    if (!initialPhoto || forceCameraOnOpen) {
      startCamera(facingMode);
    }
    return () => {
      stopCamera();
    };
  }, [facingMode, forceCameraOnOpen, initialPhoto, startCamera, stopCamera]);

  const handleCaptureSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const maxSize = 240;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const size = Math.min(vw, vh);
    const sx = Math.max(0, Math.round((vw - size) / 2));
    const sy = Math.max(0, Math.round((vh - size) / 2));

    const canvas = document.createElement('canvas');
    canvas.width = maxSize;
    canvas.height = maxSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, maxSize, maxSize);
    ctx.drawImage(video, sx, sy, size, size, 0, 0, maxSize, maxSize);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.74);
    setPreviewUrl(dataUrl);
    stopCamera();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file, 240, 0.74);
      setPreviewUrl(compressed);
      stopCamera();
    } catch {
      // ignore invalid file
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>{title || (lang === 'bn' ? 'কাস্টমারের ছবি তুলুন / শনাক্তকরণ' : 'Customer Photo Capture')}</span>
            </h3>
            {customerName && (
              <p className="text-xs text-slate-500 mt-0.5">{customerName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative w-full aspect-square max-w-[260px] mx-auto rounded-2xl overflow-hidden bg-slate-900 border-2 border-emerald-200 flex items-center justify-center">
            {previewUrl ? (
              <img src={previewUrl} alt="Customer preview" className="w-full h-full object-cover" />
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                />
                {!cameraActive && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full h-full p-5 text-center text-sm text-slate-100 hover:bg-slate-800/80 flex flex-col items-center justify-center gap-2.5 transition-colors"
                  >
                    <div className="w-14 h-14 rounded-full bg-emerald-600/20 border border-emerald-400/50 flex items-center justify-center">
                      <Camera className="w-7 h-7 text-emerald-300" />
                    </div>
                    <div className="font-bold leading-snug">
                      {cameraError ||
                        (lang === 'bn' ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting camera...')}
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">
                      {lang === 'bn' ? 'ক্যামেরা / ফাইল খুলুন' : 'Open Camera / File'}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex flex-wrap items-center justify-center gap-2">
            {!previewUrl && cameraActive && (
              <>
                <button
                  type="button"
                  onClick={handleCaptureSnapshot}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                >
                  <Camera className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'ছবি তুলুন' : 'Capture Photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ক্যামেরা ঘোরান' : 'Flip'}</span>
                </button>
              </>
            )}

            {previewUrl && (
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl('');
                  startCamera(facingMode);
                }}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'আবার তুলুন' : 'Retake'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] px-3.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ফাইল / মোবাইল ক্যামেরা' : 'Upload / Camera'}</span>
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
            >
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!previewUrl}
              onClick={() => {
                if (!previewUrl) return;
                stopCamera();
                onSave(previewUrl);
              }}
              className="min-h-[40px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{lang === 'bn' ? 'ছবি সেভ করুন' : 'Use Photo'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
