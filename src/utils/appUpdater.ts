import { APP_VERSION } from '../version';

export const AUTO_UPDATE_GUARD_KEY = 'mudi_auto_updated_ver';

export interface RemoteVersionCheckResult {
  latestVersion: number;
  hasUpdate: boolean;
  swWaiting: boolean;
  error?: boolean;
}

/**
 * Checks /version.json (bypassing HTTP cache) and nudges the active Service Worker
 * to check for a newer bundle without touching Firestore or Auth data.
 */
export async function checkRemoteAppVersion(): Promise<RemoteVersionCheckResult> {
  let latestVersion = APP_VERSION;
  let swWaiting = false;
  let hadNetworkError = false;

  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (res.ok) {
      const data = (await res.json()) as { version?: number };
      if (typeof data.version === 'number' && Number.isFinite(data.version)) {
        latestVersion = data.version;
      }
    } else {
      hadNetworkError = true;
    }
  } catch {
    hadNetworkError = true;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update();
        if (reg.waiting || reg.installing) {
          swWaiting = true;
        }
      }
    }
  } catch {
    // Ignore transient SW update errors
  }

  return {
    latestVersion,
    hasUpdate: latestVersion > APP_VERSION || swWaiting,
    swWaiting,
    error: hadNetworkError && !swWaiting,
  };
}

/**
 * Safely clears ONLY static HTTP/Workbox asset caches, activates any waiting Service Worker,
 * and reloads the app into the newest version. Firestore IndexedDB, localStorage & Auth stay 100% intact.
 */
export async function applyAppUpdateNow(targetVersion?: number): Promise<void> {
  try {
    if (targetVersion) {
      sessionStorage.setItem(AUTO_UPDATE_GUARD_KEY, `${targetVersion}`);
    } else {
      sessionStorage.removeItem(AUTO_UPDATE_GUARD_KEY);
    }
  } catch {
    // Ignore sessionStorage restrictions
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Proceed even if Cache API is restricted
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => {});
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    }
  } catch {
    // Proceed to reload cleanly
  }

  window.location.reload();
}
