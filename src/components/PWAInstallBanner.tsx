import React, { useState } from 'react';
import { Download, Monitor, Smartphone, WifiOff, X } from 'lucide-react';
import { Language } from '../types';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { STORE_BRAND } from '../constants/storeBranding';

export const PWAInstallButton: React.FC<{ lang: Language; compact?: boolean }> = ({ lang, compact }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showModal, setShowModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  // Keep compact header buttons uncluttered when native install prompt is unavailable on non-iOS browsers
  if (compact && !isInstallable && !isIOS) {
    return null;
  }

  const handlePrimaryInstall = async () => {
    if (isInstallable) {
      await install();
      setShowModal(false);
    } else {
      setShowModal(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className={`flex items-center justify-center gap-2 rounded-xl bg-[#184453] hover:bg-[#14323A] text-white border border-white/25 font-bold shadow-xs transition-colors whitespace-nowrap ${
          compact ? 'min-h-[34px] px-2.5 text-[11px]' : 'w-full min-h-[42px] px-3 text-xs'
        }`}
      >
        <img
          src={STORE_BRAND.logoUrl}
          alt={STORE_BRAND.nameBn}
          className={`rounded-md bg-white object-contain p-0.5 shrink-0 ${compact ? 'w-5 h-5' : 'w-6 h-6'}`}
        />
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>
          {lang === 'bn'
            ? isIOS
              ? 'হোম স্ক্রিনে রাখুন'
              : 'অ্যাপ ডাউনলোড'
            : isIOS
            ? 'Add to Home'
            : 'Install App'}
        </span>
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-5 shadow-2xl space-y-4 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={STORE_BRAND.logoUrl}
                  alt={STORE_BRAND.nameBn}
                  className="w-16 h-16 rounded-2xl bg-white p-1 object-contain border border-emerald-200 shadow-sm shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                    {lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn}
                  </h3>
                  <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                    {lang === 'bn' ? 'মোবাইল ও পিসি অ্যাপ ডাউনলোড' : 'Mobile & PC App Install'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {lang === 'bn' ? 'অটো আপডেট ও লাইভ হিসাব সাপোর্ট' : 'Auto-update & live sync enabled'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstallable ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 leading-relaxed">
                  {lang === 'bn'
                    ? 'এক ক্লিকেই আপনার মোবাইল বা কম্পিউটারে এই লোগোসহ অ্যাপটি ইনস্টল হয়ে যাবে এবং সব হিসাব অটো আপডেট হবে।'
                    : 'Install the app with this icon on your phone or PC in one tap with automatic updates.'}
                </div>
                <button
                  type="button"
                  onClick={handlePrimaryInstall}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'এখনই ইনস্টল করুন' : 'Install Now'}</span>
                </button>
              </div>
            ) : isIOS ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 leading-relaxed space-y-1.5">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-emerald-600" />
                    <span>{lang === 'bn' ? 'আইফোন / আইপ্যাডে ইনস্টল করার নিয়ম' : 'Install on iPhone / iPad'}</span>
                  </div>
                  {lang === 'bn' ? (
                    <p>
                      ১. সাফারি ব্রাউজারের নিচের <strong>Share</strong> বাটনে চাপ দিন।
                      <br />
                      ২. স্ক্রল করে <strong>Add to Home Screen</strong> সিলেক্ট করে <strong>Add</strong> দিন।
                    </p>
                  ) : (
                    <p>
                      1. Tap the <strong>Share</strong> button in Safari toolbar.
                      <br />
                      2. Scroll down and tap <strong>Add to Home Screen</strong>.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="w-full min-h-[40px] rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'বুঝেছি' : 'Got it'}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 leading-relaxed space-y-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-emerald-600" />
                    <span>{lang === 'bn' ? 'অ্যান্ড্রয়েড মোবাইলে ইনস্টল:' : 'On Android Mobile:'}</span>
                  </div>
                  <p>
                    {lang === 'bn'
                      ? 'Chrome ব্রাউজারের ডান উপরের (⋮) মেনুতে ক্লিক করে "Install app" অথবা "Add to Home screen" চাপুন।'
                      : 'Open Chrome menu (⋮) and tap "Install app" or "Add to Home screen".'}
                  </p>
                  <div className="font-bold text-slate-900 flex items-center gap-1.5 pt-1 border-t border-slate-200">
                    <Monitor className="w-4 h-4 text-emerald-600" />
                    <span>{lang === 'bn' ? 'কম্পিউটার / পিসিতে ইনস্টল:' : 'On PC / Desktop:'}</span>
                  </div>
                  <p>
                    {lang === 'bn'
                      ? 'Chrome বা Edge-এর অ্যাড্রেস বারের ডান পাশের ইনস্টল (⬇) আইকনে ক্লিক করে "Install" চাপুন।'
                      : 'Click the Install (⬇) icon on the right side of the Chrome or Edge address bar.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="w-full min-h-[40px] rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'বুঝেছি' : 'Got it'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC<{ lang: Language }> = ({ lang }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      <span>
        {lang === 'bn'
          ? 'অফলাইন মোড — সংরক্ষিত ডাটা দেখাচ্ছে'
          : 'Offline Mode — Cached data active'}
      </span>
    </div>
  );
};
