import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import { Language } from '../types';
import { APP_VERSION } from '../version';

interface Props {
  lang: Language;
}

export const AppUpdateManager: React.FC<Props> = ({ lang }) => {
  const [remoteVersion, setRemoteVersion] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, r) {
      if (r) {
        setSwRegistration(r);
      }
    },
    onRegisterError(err) {
      console.error('SW registration error:', err);
    },
  });

  const checkForUpdates = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < 2 * 60 * 1000) {
        return;
      }
      lastCheckAtRef.current = now;

      try {
        const res = await fetch(`/version.json?t=${now}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        });
        if (res.ok) {
          const data = (await res.json()) as { version?: number };
          if (typeof data.version === 'number' && data.version > APP_VERSION) {
            setRemoteVersion(data.version);
            setDismissed(false);
          }
        }
      } catch {
        // Ignore transient offline/network errors
      }

      if (swRegistration) {
        try {
          await swRegistration.update();
        } catch {
          // Ignore transient SW check errors
        }
      }
    },
    [swRegistration]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      checkForUpdates(true);
    }, 1500);

    const interval = setInterval(() => checkForUpdates(false), 3 * 60 * 1000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates(false);
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [checkForUpdates]);

  const hasUpdate = (needRefresh || (remoteVersion !== null && remoteVersion > APP_VERSION)) && !dismissed;
  if (!hasUpdate) return null;

  const targetVersionLabel =
    remoteVersion && remoteVersion > APP_VERSION ? remoteVersion : APP_VERSION;

  const handleApplyUpdate = async () => {
    if (updating) return;
    setUpdating(true);
    try {
      // Clear ONLY static HTTP/Workbox asset caches; Firestore IndexedDB & Auth sessions remain 100% untouched.
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
      if (needRefresh) {
        await updateServiceWorker(true);
      } else if (swRegistration?.waiting) {
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch {
      // Proceed to reload cleanly
    }
    window.location.reload();
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-emerald-200 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold leading-tight">
                {lang === 'bn' ? 'অ্যাপের নতুন আপডেট এসেছে!' : 'New App Update Available!'}
              </h3>
              <p className="text-[11px] text-emerald-100 font-medium tabular-nums">
                {lang === 'bn'
                  ? `ভার্সন ${targetVersionLabel} এখন লাইভ রয়েছে`
                  : `Version ${targetVersionLabel} is ready`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setDismissed(true);
              setNeedRefresh(false);
            }}
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-white"
            aria-label="Close update dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            {lang === 'bn'
              ? 'মা-বাবার দোয়া জেনারেল স্টোর অ্যাপে নতুন আপডেট ও সংশোধন যুক্ত হয়েছে। আপডেট নিলে পুরাতন ভার্সন পরিবর্তন হয়ে নতুন ভার্সন চালু হবে।'
              : 'A new update with latest improvements is ready for Ma-Babar Doya General Store.'}
          </p>

          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-900">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {lang === 'bn'
                ? 'নিশ্চিন্ত থাকুন: আপনার পূর্বের কোনো দোকান হিসাব, বাকি খাতা, স্টক, ভাউচার বা লগইন ডাটা নষ্ট হবে না বা সরে যাবে না—সব ডাটা সম্পূর্ণ অক্ষত থাকবে।'
                : 'Your existing store accounts, due khata, inventory, vouchers, and login data stay 100% safe and untouched.'}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleApplyUpdate}
              disabled={updating}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              <RefreshCw className={`w-4 h-4 ${updating ? 'animate-spin' : ''}`} />
              <span>
                {updating
                  ? lang === 'bn'
                    ? 'আপডেট হচ্ছে...'
                    : 'Updating...'
                  : lang === 'bn'
                  ? 'এখনই আপডেট করুন'
                  : 'Update Now'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDismissed(true);
                setNeedRefresh(false);
              }}
              disabled={updating}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              {lang === 'bn' ? 'পরে আপডেট করবো' : 'Later'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
