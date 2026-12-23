import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, ShieldCheck, X } from 'lucide-react';
import { Language } from '../types';
import { APP_VERSION } from '../version';
import { STORE_BRAND } from '../constants/storeBranding';
import { AUTO_UPDATE_GUARD_KEY, applyAppUpdateNow } from '../utils/appUpdater';

interface Props {
  lang: Language;
  onUpdateAvailableChange?: (version: number | null) => void;
}

function isUserTypingInForm(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (active.isContentEditable) return true;
  return false;
}

export const AppUpdateManager: React.FC<Props> = ({ lang, onUpdateAvailableChange }) => {
  const [remoteVersion, setRemoteVersion] = useState<number | null>(null);
  const [updating, setUpdating] = useState(false);
  const [waitingForIdle, setWaitingForIdle] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const applyingRef = useRef<boolean>(false);

  const {
    needRefresh: [needRefresh],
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

  const applyUpdateSafely = useCallback(
    async (targetVersion: number) => {
      if (applyingRef.current) return;
      applyingRef.current = true;
      setUpdating(true);
      try {
        if (needRefresh) {
          try {
            sessionStorage.setItem(AUTO_UPDATE_GUARD_KEY, `${targetVersion}`);
          } catch {
            // ignore
          }
          if ('caches' in window) {
            const keys = await window.caches.keys();
            await Promise.all(keys.map((key) => window.caches.delete(key)));
          }
          await updateServiceWorker(true);
          window.location.reload();
          return;
        }
      } catch {
        // fallback to shared helper
      }
      await applyAppUpdateNow(targetVersion);
    },
    [needRefresh, updateServiceWorker]
  );

  const checkForUpdates = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < 45 * 1000) {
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
    }, 900);

    const interval = setInterval(() => checkForUpdates(false), 60 * 1000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates(false);
      }
    };
    const onOnline = () => {
      checkForUpdates(true);
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('online', onOnline);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [checkForUpdates]);

  // Listen for new Service Worker taking control (autoUpdate)
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (applyingRef.current || dismissed) return;
      const guardKey = `sw_${APP_VERSION}`;
      try {
        if (sessionStorage.getItem(AUTO_UPDATE_GUARD_KEY) === guardKey) return;
        sessionStorage.setItem(AUTO_UPDATE_GUARD_KEY, guardKey);
      } catch {
        // Ignore
      }
      if (!isUserTypingInForm()) {
        applyingRef.current = true;
        setUpdating(true);
        window.setTimeout(() => {
          window.location.reload();
        }, 900);
      } else {
        setRemoteVersion((prev) => prev ?? APP_VERSION + 1);
      }
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, [dismissed]);

  const hasUpdate = needRefresh || (remoteVersion !== null && remoteVersion > APP_VERSION);
  const targetVersion =
    remoteVersion && remoteVersion > APP_VERSION ? remoteVersion : APP_VERSION + 1;

  // Report available update to parent so Settings button shows a clear badge if user dismisses
  useEffect(() => {
    onUpdateAvailableChange?.(hasUpdate ? targetVersion : null);
  }, [hasUpdate, targetVersion, onUpdateAvailableChange]);

  // Automatically apply update without disturbing active typing (unless user dismissed to update later from Settings)
  useEffect(() => {
    if (!hasUpdate || applyingRef.current || dismissed) return;

    let alreadyAttempted = false;
    try {
      alreadyAttempted = sessionStorage.getItem(AUTO_UPDATE_GUARD_KEY) === `${targetVersion}`;
    } catch {
      alreadyAttempted = false;
    }
    if (alreadyAttempted) {
      setWaitingForIdle(true);
      return;
    }

    let autoTimer: number | null = null;
    const scheduleAutoApply = () => {
      if (applyingRef.current || dismissed) return;
      if (isUserTypingInForm()) {
        setWaitingForIdle(true);
        return;
      }
      setWaitingForIdle(false);
      if (autoTimer !== null) window.clearTimeout(autoTimer);
      autoTimer = window.setTimeout(() => {
        if (isUserTypingInForm() || dismissed) {
          setWaitingForIdle(true);
          return;
        }
        void applyUpdateSafely(targetVersion);
      }, 2500);
    };

    scheduleAutoApply();

    const onFocusOut = () => {
      window.setTimeout(scheduleAutoApply, 400);
    };
    document.addEventListener('focusout', onFocusOut);

    return () => {
      if (autoTimer !== null) window.clearTimeout(autoTimer);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [hasUpdate, targetVersion, dismissed, applyUpdateSafely]);

  if ((!hasUpdate || dismissed) && !updating) return null;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-1.5rem)] max-w-md pointer-events-auto">
      <div className="rounded-2xl bg-[#184453] text-white border border-emerald-400/40 shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={STORE_BRAND.logoUrl}
            alt={STORE_BRAND.nameBn}
            className="w-9 h-9 rounded-xl bg-white p-0.5 object-contain shrink-0"
          />
          <div className="min-w-0">
            <div className="text-xs font-bold leading-tight flex items-center gap-1.5">
              <RefreshCw
                className={`w-3.5 h-3.5 text-emerald-300 shrink-0 ${
                  updating || !waitingForIdle ? 'animate-spin' : ''
                }`}
              />
              <span className="truncate">
                {updating
                  ? lang === 'bn'
                    ? 'নতুন ভার্সন আপডেট হচ্ছে...'
                    : 'Updating to latest version...'
                  : !waitingForIdle
                  ? lang === 'bn'
                    ? `নতুন ভার্সন (v${targetVersion}) অটো আপডেট হচ্ছে...`
                    : `Auto-updating to v${targetVersion}...`
                  : lang === 'bn'
                  ? `নতুন আপডেট (v${targetVersion}) প্রস্তুত!`
                  : `New update (v${targetVersion}) ready!`}
              </span>
            </div>
            <div className="text-[11px] text-emerald-100/90 flex items-center gap-1 mt-0.5 truncate">
              <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" />
              <span className="truncate">
                {lang === 'bn'
                  ? 'সব হিসাব নিরাপদ · পরে সেটিংস থেকেও আপডেট করা যাবে'
                  : 'All data safe · Also available in Settings'}
              </span>
            </div>
          </div>
        </div>
        {!updating && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void applyUpdateSafely(targetVersion)}
              className="min-h-[32px] px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold whitespace-nowrap transition-colors"
            >
              {lang === 'bn' ? 'আপডেট' : 'Update'}
            </button>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="w-7 h-7 rounded-lg hover:bg-white/15 text-emerald-100 flex items-center justify-center"
              title={lang === 'bn' ? 'পরে সেটিংস থেকে আপডেট করুন' : 'Update later from Settings'}
              aria-label="Later"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
