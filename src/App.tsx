import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart3,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  Package,
  QrCode,
  Receipt,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShoppingCart,
  StickyNote,
  Store,
  Users,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import {
  auth,
  createUserWithEmailAndPassword,
  db,
  handleFirestoreError,
  OperationType,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from './firebase';
import { bnToEnDigits } from './utils/numberInput';
import { resolveCustomerIdentity } from './utils/customerMeta';
import {
  applySharedMetaFromNotes,
  backfillLocalPhotosToCloud,
  backfillPurchasesFeedToCloud,
  extractCoOwnerEmailsFromNotes,
  extractSharedPurchasesFromNotes,
  syncUserPresencePingNote,
} from './utils/customerArchive';
import {
  isDummySeedStaffEmail,
  isDummySeedStaffId,
  purgeDummyStaffFromBranch,
  syncBranchAccessLists,
} from './data/seedStore';
import {
  ApprovalRequest,
  BranchSnapshot,
  BusinessNote,
  CapitalLog,
  CashboxEntry,
  Customer,
  CustomerPayment,
  Language,
  OwnerFinance,
  Product,
  Purchase,
  Sale,
  StaffMember,
  StoreConfig,
  Supplier,
  TabId,
  UserProfile,
  UserRole,
} from './types';
import { TEXT } from './i18n';
import { AuthScreen, LoginBranchScope, RegisterPayload } from './components/AuthScreen';
import type { PrintableVoucher } from './components/VoucherModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallBanner';
import { AppUpdateManager } from './components/AppUpdateManager';
import { AppFooter } from './components/AppFooter';
import { APP_VERSION, COPYRIGHT_YEAR } from './version';
import { STORE_BRAND } from './constants/storeBranding';

const CustomerPortalView = lazy(() =>
  import('./components/CustomerPortalView').then((m) => ({ default: m.CustomerPortalView }))
);
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const MultiBranchOverview = lazy(() =>
  import('./components/MultiBranchOverview').then((m) => ({ default: m.MultiBranchOverview }))
);
const PosView = lazy(() => import('./components/PosView').then((m) => ({ default: m.PosView })));
const CustomersView = lazy(() =>
  import('./components/CustomersView').then((m) => ({ default: m.CustomersView }))
);
const CashboxView = lazy(() =>
  import('./components/CashboxView').then((m) => ({ default: m.CashboxView }))
);
const InventoryView = lazy(() =>
  import('./components/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const NotesView = lazy(() =>
  import('./components/NotesView').then((m) => ({ default: m.NotesView }))
);
const QrAndSyncView = lazy(() =>
  import('./components/QrAndSyncView').then((m) => ({ default: m.QrAndSyncView }))
);
const OwnerCapitalView = lazy(() =>
  import('./components/OwnerCapitalView').then((m) => ({ default: m.OwnerCapitalView }))
);
const StaffAndBranchesView = lazy(() =>
  import('./components/StaffAndBranchesView').then((m) => ({ default: m.StaffAndBranchesView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const VoucherModal = lazy(() =>
  import('./components/VoucherModal').then((m) => ({ default: m.VoucherModal }))
);
const StoreSettingsModal = lazy(() =>
  import('./components/StoreSettingsModal').then((m) => ({ default: m.StoreSettingsModal }))
);

const ViewFallback: React.FC<{ lang: Language }> = ({ lang }) => (
  <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-xs font-semibold text-slate-500">
    <span className="w-6 h-6 rounded-full border-2 border-[#184453] border-t-transparent animate-spin" />
    <span>{lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}</span>
  </div>
);

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'warning' | 'error';
}

const emptySnapshot = (store: StoreConfig): BranchSnapshot => ({
  store,
  staff: [],
  products: [],
  customers: [],
  payments: [],
  sales: [],
  suppliers: [],
  purchases: [],
  cashbox: [],
  notes: [],
  ownerFinance: null,
  capitalLogs: [],
});

function formatAuthError(err: unknown, lang: Language): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return lang === 'bn' ? 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার দেখুন।' : 'Invalid email or password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return lang === 'bn' ? 'এই জিমেইল দিয়ে আগেই একাউন্ট তৈরি করা আছে। অনুগ্রহ করে লগইন করুন।' : 'This Gmail is already registered. Please sign in.';
  }
  if (raw.includes('auth/weak-password')) {
    return lang === 'bn' ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'Password must be at least 6 characters.';
  }
  if (raw.includes('auth/invalid-email')) {
    return lang === 'bn' ? 'সঠিক জিমেইল ঠিকানা লিখুন।' : 'Please enter a valid Gmail address.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return lang === 'bn'
      ? 'Firebase Console থেকে Email/Password সাইন-ইন মেথড চালু করুন।'
      : 'Please enable Email/Password sign-in in Firebase Console.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return lang === 'bn' ? 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' : 'Too many attempts. Please try again later.';
  }
  return raw;
}

function extractAuthErrorCode(err: unknown): string | null {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) return 'operation-not-allowed';
  if (raw.includes('auth/email-already-in-use')) return 'email-already-in-use';
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'invalid-credential';
  }
  return null;
}

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('mudi_lang');
    return saved === 'en' ? 'en' : 'bn';
  });

  const [portalShopId, setPortalShopId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'customer' && params.get('shop')) {
      return params.get('shop');
    }
    return null;
  });

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [myApprovalRequest, setMyApprovalRequest] = useState<ApprovalRequest | null>(null);
  const [ownerApprovalRequests, setOwnerApprovalRequests] = useState<ApprovalRequest[]>([]);

  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [verifyCodeError, setVerifyCodeError] = useState<string | null>(null);

  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [branchDataMap, setBranchDataMap] = useState<Record<string, BranchSnapshot>>({});
  const [selectedStoreId, setSelectedStoreId] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [customerFilter, setCustomerFilter] = useState<'all' | 'temp_credit' | 'monthly_credit' | 'overdue'>('monthly_credit');
  const [customerFilterNonce, setCustomerFilterNonce] = useState(0);
  const [inventorySection, setInventorySection] = useState<'stock' | 'purchases'>('stock');
  const [inventorySectionNonce, setInventorySectionNonce] = useState(0);

  const [activeVoucher, setActiveVoucher] = useState<PrintableVoucher | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [pinSetupDismissed, setPinSetupDismissed] = useState(false);
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [showSetupPin, setShowSetupPin] = useState(false);
  const [savingSetupPin, setSavingSetupPin] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [appExited, setAppExited] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const registrationInProgressRef = useRef(false);
  const customerBackRef = useRef<(() => boolean) | null>(null);
  const allowingExitRef = useRef(false);
  const handleStepBackRef = useRef<() => void>(() => {});
  const pendingLoginScopeRef = useRef<LoginBranchScope | null>(null);
  const autoSyncedBranchSigRef = useRef<Record<string, string>>({});
  const branchViewMemoryRef = useRef<
    Record<string, { tab: TabId; customerFilter: 'all' | 'temp_credit' | 'monthly_credit' | 'overdue' }>
  >({});

  const handleSetLang = (next: Language) => {
    setLang(next);
    localStorage.setItem('mudi_lang', next);
    document.documentElement.lang = next;
  };

  const addToast = (message: string, type: 'success' | 'warning' | 'error' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  };

  const [slowSyncNotice, setSlowSyncNotice] = useState(false);
  const [metaSyncTick, setMetaSyncTick] = useState(0);
  const [pendingAppUpdateVersion, setPendingAppUpdateVersion] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const hydrateStoresNow = async (targetUser: User): Promise<StoreConfig[]> => {
    const uid = targetUser.uid;
    const emailLower = (targetUser.email || '').trim().toLowerCase();
    const queries = [getDocs(query(collection(db, 'stores'), where('ownerUid', '==', uid)))];
    if (emailLower) {
      queries.push(getDocs(query(collection(db, 'stores'), where('authorizedEmails', 'array-contains', emailLower))));
    }
    const snaps = await Promise.all(queries);
    const mergedMap = new Map<string, StoreConfig>();
    snaps.forEach((snap) => {
      snap.docs.forEach((d) => {
        const data = { id: d.id, ...(d.data() as Omit<StoreConfig, 'id'>) };
        if (
          (data.branchNumber === 1 || data.branchNumber === 2) &&
          !data.id.startsWith('branch_3_')
        ) {
          mergedMap.set(data.id, data);
        }
      });
    });
    const allValid = Array.from(mergedMap.values());
    const sharedOnly = allValid.filter((s) => s.ownerUid !== uid);
    const chosenStores = sharedOnly.length > 0 ? sharedOnly : allValid;
    const sorted = chosenStores.sort((a, b) => (a.branchNumber || 1) - (b.branchNumber || 1));
    if (sorted.length > 0) {
      setStores(sorted);
    }
    return sorted;
  };

  const runSeedForUser = async (targetUser: User, customOwnerPin?: string, role?: UserRole) => {
    setSeeding(true);
    setSeedError(null);
    try {
      const { ensureMultiBranchSeeded } = await import('./data/seedStore');
      await ensureMultiBranchSeeded(targetUser.uid, targetUser.email || '', customOwnerPin, role);
      localStorage.setItem(`mudi_seeded_v2_${targetUser.uid}`, '1');
      await hydrateStoresNow(targetUser);
    } catch (err) {
      console.error(err);
      setSeedError(err instanceof Error ? err.message : 'Database initialization failed');
    } finally {
      setSeeding(false);
    }
  };

  const syncSignedInUser = async (targetUser: User, customOwnerPin?: string) => {
    const fastCached = !customOwnerPin && localStorage.getItem(`mudi_seeded_v2_${targetUser.uid}`) === '1';
    if (!fastCached) {
      setSeeding(true);
    }
    setSeedError(null);
    try {
      if (fastCached) {
        // Live onSnapshot listeners hydrate instantly from IndexedDB persistent cache
        setSeeding(false);
        return;
      }

      const [profileSnap, reqSnap] = await Promise.all([
        getDoc(doc(db, 'users', targetUser.uid)),
        getDoc(doc(db, 'approvalRequests', targetUser.uid)),
      ]);
      const prof = profileSnap.exists() ? (profileSnap.data() as UserProfile) : null;
      const req = reqSnap.exists()
        ? ({ id: reqSnap.id, ...(reqSnap.data() as Omit<ApprovalRequest, 'id'>) } as ApprovalRequest)
        : null;
      setUserProfile(prof);
      setMyApprovalRequest(req);
      setProfileLoaded(true);

      const existingStores = await hydrateStoresNow(targetUser);
      const alreadyOnSharedStore = existingStores.some((s) => s.ownerUid !== targetUser.uid);
      const shouldSeedAsOwner =
        !alreadyOnSharedStore && (prof?.role === 'owner' || (!prof && !req));
      if (shouldSeedAsOwner) {
        await runSeedForUser(targetUser, customOwnerPin, prof?.role);
      } else {
        setSeeding(false);
      }
    } catch (err) {
      console.warn('Firestore profile state check:', err);
      setProfileLoaded(true);
      setSeeding(false);
      setSeedError(err instanceof Error ? err.message : 'Unable to connect to Firestore database');
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        const fastCached = localStorage.getItem(`mudi_seeded_v2_${nextUser.uid}`) === '1';
        setSeeding(!fastCached);
        setUser(nextUser);
        setAuthReady(true);
        if (!registrationInProgressRef.current) {
          await syncSignedInUser(nextUser);
        }
      } else {
        setUser(null);
        setAuthReady(true);
        setSeeding(false);
        setStores([]);
        setBranchDataMap({});
        setSeedError(null);
        setUserProfile(null);
        setProfileLoaded(false);
        setMyApprovalRequest(null);
        setOwnerApprovalRequests([]);
        setVerifyCodeInput('');
        setVerifyCodeError(null);
        setPinSetupDismissed(false);
        setSetupPin('');
        setSetupPinConfirm('');
        setShowSetupPin(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user || (!seeding && stores.length > 0)) {
      setSlowSyncNotice(false);
      return;
    }
    const timer = setTimeout(() => setSlowSyncNotice(true), 8000);
    return () => clearTimeout(timer);
  }, [user, seeding, stores.length]);

  useEffect(() => {
    if (!user || (!seedError && stores.length > 0)) return;
    const handleOnline = () => {
      void syncSignedInUser(user);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user, seedError, stores.length]);

  // Watch live changes to own user profile and own approval request (for real-time approval updates)
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          setUserProfile(snap.data() as UserProfile);
        }
        setProfileLoaded(true);
      },
      () => {}
    );
    const unsubReq = onSnapshot(
      doc(db, 'approvalRequests', user.uid),
      (snap) => {
        if (snap.exists()) {
          setMyApprovalRequest({ id: snap.id, ...(snap.data() as Omit<ApprovalRequest, 'id'>) });
        } else {
          setMyApprovalRequest(null);
        }
      },
      () => {}
    );
    return () => {
      unsubProfile();
      unsubReq();
    };
  }, [authReady, user]);

  // Watch all accessible stores (Owner OR assigned Manager/Salesman)
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const emailLower = (user.email || '').trim().toLowerCase();

    let ownedList: StoreConfig[] = [];
    let staffList: StoreConfig[] = [];

    const mergeAndSet = () => {
      const mergedMap = new Map<string, StoreConfig>();
      [...ownedList, ...staffList].forEach((s) => {
        if (
          (s.branchNumber === 1 || s.branchNumber === 2) &&
          !s.id.startsWith('branch_3_')
        ) {
          mergedMap.set(s.id, s);
        }
      });
      const allMerged = Array.from(mergedMap.values());
      const sharedOnly = allMerged.filter((s) => s.ownerUid !== uid);
      const chosen = sharedOnly.length > 0 ? sharedOnly : allMerged;
      const sorted = chosen.sort((a, b) => (a.branchNumber || 1) - (b.branchNumber || 1));
      setStores(sorted);
    };

    const unsubOwned = onSnapshot(
      query(collection(db, 'stores'), where('ownerUid', '==', uid)),
      (snap) => {
        ownedList = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoreConfig, 'id'>) }));
        setSeedError(null);
        if (ownedList.length > 0 && ownedList.every((s) => s.seeded)) {
          localStorage.setItem(`mudi_seeded_v2_${uid}`, '1');
          setSeeding(false);
        } else if (
          !snap.metadata.fromCache &&
          ownedList.length === 0 &&
          localStorage.getItem(`mudi_seeded_v2_${uid}`) === '1'
        ) {
          localStorage.removeItem(`mudi_seeded_v2_${uid}`);
        }
        mergeAndSet();
      },
      (err) => {
        console.warn('stores/owned listener permission/sync error:', err);
        setSeeding(false);
        setSeedError(err instanceof Error ? err.message : 'Missing or insufficient permissions');
      }
    );

    const unsubStaff = emailLower
      ? onSnapshot(
          query(collection(db, 'stores'), where('authorizedEmails', 'array-contains', emailLower)),
          (snap) => {
            staffList = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoreConfig, 'id'>) }));
            setSeedError(null);
            if (staffList.length > 0) {
              setSeeding(false);
            }
            mergeAndSet();
          },
          (err) => {
            console.warn('stores/staff listener permission/sync error:', err);
            setSeeding(false);
            setSeedError(err instanceof Error ? err.message : 'Missing or insufficient permissions');
          }
        )
      : () => {};

    return () => {
      unsubOwned();
      unsubStaff();
    };
  }, [authReady, user]);

  // Determine user's highest role for each store and overall (Primary Owner OR Live Co-Owner)
  const userEmailLower = (user?.email || '').trim().toLowerCase();
  const isUserCoOwnerOnStore = (st: StoreConfig) => {
    if (!userEmailLower) return false;
    if ((st.coOwnerEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower)) return true;
    const noteCoOwners = extractCoOwnerEmailsFromNotes(branchDataMap[st.id]?.notes || []);
    return noteCoOwners.includes(userEmailLower);
  };

  const ownedStores = useMemo(
    () => (user ? stores.filter((s) => s.ownerUid === user.uid || isUserCoOwnerOnStore(s)) : []),
    [stores, user, userEmailLower, branchDataMap]
  );
  const primaryOwnedStores = useMemo(
    () => (user ? stores.filter((s) => s.ownerUid === user.uid) : []),
    [stores, user]
  );

  // One-time idempotent purge of previously seeded dummy data on existing owned branches (keeps product names with 0 stock)
  const cleanStartRanRef = useRef(false);
  useEffect(() => {
    if (!authReady || !user || primaryOwnedStores.length === 0 || cleanStartRanRef.current) return;
    const anyPending = primaryOwnedStores.some(
      (st) => localStorage.getItem(`mudi_clean_start_v2_${st.id}`) !== '1'
    );
    if (!anyPending) {
      cleanStartRanRef.current = true;
      return;
    }
    cleanStartRanRef.current = true;
    void import('./data/seedStore')
      .then(({ ensureCleanStartForOwnedBranches }) =>
        ensureCleanStartForOwnedBranches(primaryOwnedStores, user.uid)
      )
      .catch((err) => {
        console.warn('Clean start background check skipped:', err);
      });
  }, [authReady, user, primaryOwnedStores]);

  const isOwnerAny = ownedStores.length > 0;
  const needsFirstPinSetup = Boolean(
    user &&
      primaryOwnedStores.length > 0 &&
      !seeding &&
      !pinSetupDismissed &&
      localStorage.getItem(`mudi_pin_configured_${user.uid}`) !== '1' &&
      primaryOwnedStores.every((s) => !s.ownerPin || s.ownerPin === '1234')
  );

  // Step-by-step Back / Backspace handler (Modals -> Customer Detail -> Home -> All Stores -> Exit Prompt)
  handleStepBackRef.current = () => {
    if (mobileSidebarOpen) {
      setMobileSidebarOpen(false);
      return;
    }
    if (needsFirstPinSetup) {
      setPinSetupDismissed(true);
      return;
    }
    if (activeVoucher) {
      setActiveVoucher(null);
      return;
    }
    if (showSettings) {
      setShowSettings(false);
      return;
    }
    if (showExitConfirm) {
      setShowExitConfirm(false);
      return;
    }
    if (activeTab === 'customers' && customerBackRef.current?.()) {
      return;
    }
    if (activeTab !== 'dashboard') {
      setActiveTab('dashboard');
      return;
    }
    if (isOwnerAny && selectedStoreId !== 'ALL') {
      setSelectedStoreId('ALL');
      return;
    }
    setShowExitConfirm(true);
  };

  useEffect(() => {
    const canTrapBack = Boolean(user && stores.length > 0 && !portalShopId && !appExited);
    if (!canTrapBack) return;

    const currentState = window.history.state as { mudiGuard?: boolean } | null;
    if (!currentState?.mudiGuard) {
      window.history.pushState({ mudiGuard: true }, '');
    }

    const onPopState = () => {
      if (allowingExitRef.current) return;
      window.history.pushState({ mudiGuard: true }, '');
      handleStepBackRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Backspace' && e.key !== 'BrowserBack') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      handleStepBackRef.current();
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [user, stores.length, portalShopId, appExited]);

  // Watch incoming Manager/Salesman approval notifications for the Owner
  useEffect(() => {
    if (!authReady || !user || !isOwnerAny || !userEmailLower) {
      setOwnerApprovalRequests([]);
      return;
    }
    const q = query(collection(db, 'approvalRequests'), where('ownerEmail', '==', userEmailLower));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ApprovalRequest, 'id'>) } as ApprovalRequest))
          .sort((a, b) => {
            if (a.status === b.status) return a.name.localeCompare(b.name);
            if (a.status === 'pending') return -1;
            if (b.status === 'pending') return 1;
            return 0;
          });
        setOwnerApprovalRequests(list);
      },
      (err) => {
        console.warn('approvalRequests/owner listener permission/sync error:', err);
      }
    );
    return () => unsub();
  }, [authReady, user, isOwnerAny, userEmailLower]);

  // Subscribe to subcollections for each accessible store based on role (Owner / Co-Owner / Manager / Salesman)
  const storeIdsKey = stores
    .map(
      (s) =>
        `${s.id}:${s.ownerUid}:${(s.coOwnerEmails || []).join(',')}:${(s.managerEmails || []).join(',')}:${(s.salesmanEmails || []).join(',')}`
    )
    .join('|');
  const coOwnerNotesSig = stores
    .map((s) =>
      extractCoOwnerEmailsFromNotes(branchDataMap[s.id]?.notes || []).includes(userEmailLower) ? '1' : '0'
    )
    .join('');

  useEffect(() => {
    if (!authReady || !user || stores.length === 0) return;

    const unsubs: (() => void)[] = [];
    const pendingPatches: Array<{
      storeId: string;
      store: StoreConfig;
      updater: (curr: BranchSnapshot) => BranchSnapshot;
    }> = [];
    let rafId = 0;

    const flushPatches = () => {
      rafId = 0;
      if (pendingPatches.length === 0) return;
      const batch = pendingPatches.splice(0, pendingPatches.length);
      setBranchDataMap((prev) => {
        const next: Record<string, BranchSnapshot> = { ...prev };
        batch.forEach(({ storeId, store: stObj, updater }) => {
          const curr = next[storeId] || emptySnapshot(stObj);
          next[storeId] = updater(curr);
        });
        return next;
      });
    };

    // Initialize map entries for all stores
    setBranchDataMap((prev) => {
      const next: Record<string, BranchSnapshot> = {};
      stores.forEach((s) => {
        next[s.id] = prev[s.id] ? { ...prev[s.id], store: s } : emptySnapshot(s);
      });
      return next;
    });

    stores.forEach((st) => {
      const storeId = st.id;
      const isPrimaryOwner = st.ownerUid === user.uid;
      const isCoOwner =
        (st.coOwnerEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower) ||
        extractCoOwnerEmailsFromNotes(branchDataMap[storeId]?.notes || []).includes(userEmailLower);
      const isStoreManager = (st.managerEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower);

      const patchBranch = (updater: (curr: BranchSnapshot) => BranchSnapshot) => {
        pendingPatches.push({ storeId, store: st, updater });
        if (!rafId) {
          rafId = requestAnimationFrame(flushPatches);
        }
      };

      const watchCol = <T extends { id: string }>(
        colName: string,
        fieldName: 'authorizedEmails' | 'managerEmails' | 'ownerEmails' | 'ownerUid',
        filterVal: string,
        apply: (curr: BranchSnapshot, list: T[]) => BranchSnapshot
      ) => {
        const q =
          fieldName === 'ownerUid'
            ? query(collection(db, 'stores', storeId, colName), where('ownerUid', '==', filterVal))
            : query(collection(db, 'stores', storeId, colName), where(fieldName, 'array-contains', filterVal));
        unsubs.push(
          onSnapshot(
            q,
            (snap) => {
              const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as T));
              if (colName === 'notes') {
                const changed = applySharedMetaFromNotes(storeId, list as unknown as BusinessNote[]);
                if (changed) {
                  setMetaSyncTick((n) => n + 1);
                }
              }
              patchBranch((curr) => apply(curr, list));
            },
            (err) => {
              console.warn(`Live listener warning (${storeId}/${colName}):`, err);
            }
          )
        );
      };

      // Shared branch collections (Primary Owner + Co-Owner + Manager + Salesman)
      const listField = isPrimaryOwner ? 'ownerUid' : 'authorizedEmails';
      const listVal = isPrimaryOwner ? user.uid : userEmailLower;

      watchCol<StaffMember>('staff', listField, listVal, (c, staff) => ({ ...c, staff }));
      watchCol<Product>('products', listField, listVal, (c, products) => ({ ...c, products }));
      watchCol<Customer>('customers', listField, listVal, (c, customers) => ({ ...c, customers }));
      watchCol<CustomerPayment>('customerPayments', listField, listVal, (c, payments) => ({ ...c, payments }));
      watchCol<Sale>('sales', listField, listVal, (c, sales) => ({ ...c, sales }));
      watchCol<CashboxEntry>('cashbox', listField, listVal, (c, cashbox) => ({ ...c, cashbox }));
      watchCol<BusinessNote>('notes', listField, listVal, (c, notes) => ({ ...c, notes }));

      // Owner + Co-Owner + Manager collections
      if (isPrimaryOwner || isCoOwner || isStoreManager) {
        const mgrField = isPrimaryOwner ? 'ownerUid' : 'managerEmails';
        watchCol<Supplier>('suppliers', mgrField, listVal, (c, suppliers) => ({ ...c, suppliers }));
        watchCol<Purchase>('purchases', mgrField, listVal, (c, purchases) => ({ ...c, purchases }));
      }

      // Owner & Co-Owner finance collections
      if (isPrimaryOwner || isCoOwner) {
        unsubs.push(
          onSnapshot(
            doc(db, 'stores', storeId, 'ownerFinance', 'summary'),
            (snap) => {
              if (snap.exists()) {
                patchBranch((c) => ({ ...c, ownerFinance: snap.data() as OwnerFinance }));
              }
            },
            (err) => {
              console.warn(`Owner finance listener warning (${storeId}):`, err);
            }
          )
        );
        watchCol<CapitalLog>(
          'capitalLogs',
          isPrimaryOwner ? 'ownerUid' : 'ownerEmails',
          isPrimaryOwner ? user.uid : userEmailLower,
          (c, capitalLogs) => ({ ...c, capitalLogs })
        );
      }
    });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, userEmailLower, storeIdsKey, coOwnerNotesSig]);

  // Keep selectedStoreId coherent with user role and preferred login branch scope
  useEffect(() => {
    if (stores.length === 0) return;
    if (!isOwnerAny) {
      pendingLoginScopeRef.current = null;
      const staffAssigned = stores.filter(
        (s) =>
          (s.managerEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower) ||
          (s.salesmanEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower)
      );
      const assignedStores =
        staffAssigned.length > 0
          ? staffAssigned
          : userProfile?.branchNumber === 1 || userProfile?.branchNumber === 2
          ? stores.filter((s) => s.branchNumber === userProfile.branchNumber)
          : stores;
      const targetList = assignedStores.length > 0 ? assignedStores : stores;
      if (!targetList.some((s) => s.id === selectedStoreId)) {
        setSelectedStoreId(targetList[0].id);
      }
      return;
    }

    if (pendingLoginScopeRef.current) {
      const desired = pendingLoginScopeRef.current;
      if (desired === 'ALL') {
        setSelectedStoreId('ALL');
        pendingLoginScopeRef.current = null;
        return;
      }
      const targetBranchNum = desired === '2' ? 2 : 1;
      const match = stores.find((s) => s.branchNumber === targetBranchNum);
      if (match) {
        setSelectedStoreId(match.id);
        pendingLoginScopeRef.current = null;
        return;
      }
    }

    if (selectedStoreId !== 'ALL' && !stores.some((s) => s.id === selectedStoreId)) {
      setSelectedStoreId('ALL');
    }
  }, [stores, isOwnerAny, selectedStoreId, userProfile?.branchNumber, userEmailLower]);

  // Auto-repair live per-branch authorizedEmails on customers, sales, payments, products & cashbox
  // whenever Owner/Co-Owner loads a branch whose docs miss an assigned manager/salesman/co-owner email.
  useEffect(() => {
    if (!authReady || !user || !isOwnerAny || stores.length === 0) return;

    stores.forEach((st) => {
      const canSyncBranch = st.ownerUid === user.uid || isUserCoOwnerOnStore(st);
      if (!canSyncBranch) return;
      const snap = branchDataMap[st.id];
      if (!snap) return;

      // Avoid wiping access lists if staff snapshot has not finished loading yet
      if (
        snap.staff.length === 0 &&
        ((st.managerEmails?.length || 0) > 0 || (st.salesmanEmails?.length || 0) > 0)
      ) {
        return;
      }

      const noteCoOwners = extractCoOwnerEmailsFromNotes(snap.notes || []);
      const coOwners = Array.from(
        new Set([
          ...(st.coOwnerEmails || []).map((e) => e.trim().toLowerCase()),
          ...noteCoOwners,
        ])
      ).filter((e) => e && !isDummySeedStaffEmail(e));

      const hasDummyStaff =
        snap.staff.some((m) => isDummySeedStaffId(m.id) || isDummySeedStaffEmail(m.email)) ||
        (st.managerEmails || []).some(isDummySeedStaffEmail) ||
        (st.salesmanEmails || []).some(isDummySeedStaffEmail) ||
        (st.authorizedEmails || []).some(isDummySeedStaffEmail);

      const realStaff = snap.staff.filter(
        (m) => !isDummySeedStaffId(m.id) && !isDummySeedStaffEmail(m.email)
      );

      const activeStaffEmails = realStaff
        .filter((m) => m.active)
        .map((m) => (m.email || '').trim().toLowerCase())
        .filter(Boolean);

      const expectedEmails = Array.from(
        new Set([
          (st.ownerEmail || '').trim().toLowerCase(),
          ...coOwners,
          ...activeStaffEmails,
        ])
      ).filter(Boolean);

      if (expectedEmails.length === 0) return;

      if (hasDummyStaff) {
        const dummySig = `${st.id}:purge_dummy:${realStaff.length}:${[...expectedEmails].sort().join(',')}`;
        if (autoSyncedBranchSigRef.current[dummySig] !== '1') {
          autoSyncedBranchSigRef.current[dummySig] = '1';
          void purgeDummyStaffFromBranch(st, snap.staff, coOwners);
          return;
        }
      }

      const storeAuthSet = new Set(
        (st.authorizedEmails || []).map((e) => (e || '').trim().toLowerCase()).filter(Boolean)
      );
      const storeNeedsSync =
        expectedEmails.some((e) => !storeAuthSet.has(e)) ||
        Array.from(storeAuthSet).some((e) => !expectedEmails.includes(e));

      const hasMissingOnCollection = <T extends { authorizedEmails?: string[] }>(docs: T[]) =>
        docs.some((d) => {
          const docAuth = new Set(
            (d.authorizedEmails || []).map((e) => (e || '').trim().toLowerCase()).filter(Boolean)
          );
          return expectedEmails.some((e) => !docAuth.has(e));
        });

      const subNeedsSync =
        hasMissingOnCollection(snap.customers) ||
        hasMissingOnCollection(snap.sales) ||
        hasMissingOnCollection(snap.payments) ||
        hasMissingOnCollection(snap.products) ||
        hasMissingOnCollection(snap.cashbox) ||
        hasMissingOnCollection(snap.notes);

      const activeManagerEmails = realStaff
        .filter((m) => m.active && m.role === 'manager')
        .map((m) => (m.email || '').trim().toLowerCase())
        .filter(Boolean);
      const expectedMgrEmails = Array.from(
        new Set([
          (st.ownerEmail || '').trim().toLowerCase(),
          ...coOwners,
          ...activeManagerEmails,
        ])
      ).filter(Boolean);
      const hasMissingOnMgrCollection = <T extends { managerEmails?: string[] }>(docs: T[]) =>
        docs.some((d) => {
          const docMgr = new Set(
            (d.managerEmails || []).map((e) => (e || '').trim().toLowerCase()).filter(Boolean)
          );
          return expectedMgrEmails.some((e) => !docMgr.has(e));
        });
      const mgrNeedsSync =
        hasMissingOnMgrCollection(snap.purchases) || hasMissingOnMgrCollection(snap.suppliers);

      if (!storeNeedsSync && !subNeedsSync && !mgrNeedsSync) return;

      const sig = `${st.id}:${[...expectedEmails].sort().join(',')}:${subNeedsSync ? 'sub' : 'store'}:${mgrNeedsSync ? 'mgr' : 'ok'}`;
      if (autoSyncedBranchSigRef.current[st.id] === sig) return;
      autoSyncedBranchSigRef.current[st.id] = sig;

      void syncBranchAccessLists(st.id, st.ownerUid, st.ownerEmail, realStaff, coOwners);
    });
  }, [authReady, user, isOwnerAny, stores, branchDataMap]);

  // Real-time authenticated user presence & App Version ping (feeds Owner's authentic user & update list)
  const presencePingedRef = useRef<Record<string, number>>({});
  const photoBackfilledStoreRef = useRef<Record<string, boolean>>({});
  const purchaseFeedBackfilledStoreRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!authReady || !user || !isOwnerAny || stores.length === 0) return;
    stores.forEach((st) => {
      const canBackfill = st.ownerUid === user.uid || isUserCoOwnerOnStore(st);
      if (!canBackfill) return;
      const snap = branchDataMap[st.id];
      if (!snap) return;
      if (!photoBackfilledStoreRef.current[st.id]) {
        photoBackfilledStoreRef.current[st.id] = true;
        void backfillLocalPhotosToCloud(st, snap.notes || []);
      }
      if (snap.purchases.length > 0) {
        const purSig = `${snap.purchases.length}`;
        if (purchaseFeedBackfilledStoreRef.current[st.id] !== purSig) {
          purchaseFeedBackfilledStoreRef.current[st.id] = purSig;
          void backfillPurchasesFeedToCloud(st, snap.purchases, snap.notes || []);
        }
      }
    });
  }, [authReady, user, isOwnerAny, stores, branchDataMap]);

  useEffect(() => {
    if (!authReady || !user || stores.length === 0) return;
    const emailLowerNow = (user.email || '').trim().toLowerCase();
    if (!emailLowerNow) return;

    const sendPings = () => {
      const now = Date.now();
      stores.forEach((st) => {
        const key = `${st.id}:${APP_VERSION}`;
        const last = presencePingedRef.current[key] || 0;
        if (now - last < 4 * 60 * 1000) return;
        presencePingedRef.current[key] = now;

        const isPrimary = st.ownerUid === user.uid;
        const isCo =
          (st.coOwnerEmails || []).some((e) => e.trim().toLowerCase() === emailLowerNow) ||
          extractCoOwnerEmailsFromNotes(branchDataMap[st.id]?.notes || []).includes(emailLowerNow);
        const isMgr = (st.managerEmails || []).some((e) => e.trim().toLowerCase() === emailLowerNow);
        const role = isPrimary ? 'owner' : isCo ? 'co_owner' : isMgr ? 'manager' : 'salesman';
        const displayName =
          userProfile?.name?.trim() ||
          user.displayName?.trim() ||
          (isPrimary
            ? lang === 'bn'
              ? 'প্রধান মালিক'
              : 'Primary Owner'
            : emailLowerNow.split('@')[0]);
        void syncUserPresencePingNote(st, {
          email: emailLowerNow,
          name: displayName,
          role,
          appVersion: APP_VERSION,
          branchNumber: st.branchNumber,
        });
      });
    };

    sendPings();
    const timer = window.setInterval(sendPings, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [authReady, user, stores, userProfile?.name, lang]);

  const handlePasswordLogin = async (
    emailInput: string,
    passwordInput: string,
    scope?: LoginBranchScope
  ) => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthInfo(null);
    const cleanEmail = emailInput.trim().toLowerCase();
    const resolvedScope: LoginBranchScope =
      scope === '1' || scope === '2' || scope === 'ALL' ? scope : 'ALL';
    pendingLoginScopeRef.current = resolvedScope;
    localStorage.setItem('mudi_last_login_scope', resolvedScope);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, passwordInput);
      localStorage.setItem('mudi_last_email', cleanEmail);
    } catch (err) {
      pendingLoginScopeRef.current = null;
      setAuthError(formatAuthError(err, lang));
      setAuthErrorCode(extractAuthErrorCode(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (payload: RegisterPayload) => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthInfo(null);
    registrationInProgressRef.current = true;

    const cleanEmail = payload.email.trim().toLowerCase();
    const cleanOwnerEmail = payload.ownerEmail.trim().toLowerCase();
    const cleanPin = bnToEnDigits((payload.ownerPin || '').trim());

    if (payload.role === 'owner' && (cleanPin.length < 4 || cleanPin.length > 12)) {
      registrationInProgressRef.current = false;
      setAuthLoading(false);
      setAuthError(
        lang === 'bn'
          ? 'মালিকের ব্যক্তিগত নিরাপত্তা পিন কমপক্ষে ৪ সংখ্যার দিন (সর্বোচ্চ ১২)।'
          : 'Please enter a 4-12 character private Owner PIN.'
      );
      return;
    }

    if (payload.role !== 'owner' && (!cleanOwnerEmail || !cleanOwnerEmail.includes('@'))) {
      registrationInProgressRef.current = false;
      setAuthLoading(false);
      setAuthError(
        lang === 'bn'
          ? 'ম্যানেজার বা সেলসম্যান হিসেবে রেজিস্টার করতে মালিকের সঠিক জিমেইল আইডি দিন।'
          : 'Please enter a valid Owner Gmail ID.'
      );
      return;
    }

    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, payload.password);
      await updateProfile(cred.user, { displayName: payload.name }).catch(() => {});

      const ts = serverTimestamp();
      const uid = cred.user.uid;
      const profileDoc: Record<string, unknown> = {
        uid,
        name: payload.name,
        phone: payload.phone,
        email: cleanEmail,
        role: payload.role,
        approved: payload.role === 'owner',
        createdAt: ts,
        updatedAt: ts,
      };
      if (payload.role !== 'owner') {
        profileDoc.branchNumber = payload.branchNumber;
        profileDoc.ownerEmail = cleanOwnerEmail;
      }

      await setDoc(doc(db, 'users', uid), profileDoc);

      if (payload.role !== 'owner') {
        await setDoc(doc(db, 'approvalRequests', uid), {
          uid,
          name: payload.name,
          phone: payload.phone,
          email: cleanEmail,
          role: payload.role,
          branchNumber: payload.branchNumber,
          ownerEmail: cleanOwnerEmail,
          ownerUid: '',
          storeId: '',
          status: 'pending',
          approvalCode: '',
          codeVerified: false,
          createdAt: ts,
          updatedAt: ts,
        });
      } else {
        localStorage.setItem(`mudi_pin_configured_${uid}`, '1');
      }

      await syncSignedInUser(cred.user, payload.role === 'owner' ? cleanPin : undefined);
      localStorage.setItem('mudi_last_email', cleanEmail);
    } catch (err) {
      setAuthError(formatAuthError(err, lang));
      setAuthErrorCode(extractAuthErrorCode(err));
      if (auth.currentUser) {
        setSeedError(err instanceof Error ? err.message : String(err));
        setSeeding(false);
      }
    } finally {
      registrationInProgressRef.current = false;
      setAuthLoading(false);
    }
  };

  const handleApproveAdminLogin = async (emailInput: string, passwordInput: string, approvalCodeInput: string) => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthInfo(null);
    const cleanEmail = emailInput.trim().toLowerCase();
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, passwordInput);
      localStorage.setItem('mudi_last_email', cleanEmail);
      const uid = cred.user.uid;
      const [profileSnap, reqSnap] = await Promise.all([
        getDoc(doc(db, 'users', uid)),
        getDoc(doc(db, 'approvalRequests', uid)),
      ]);

      const prof = profileSnap.exists() ? (profileSnap.data() as UserProfile) : null;
      const req = reqSnap.exists()
        ? ({ id: reqSnap.id, ...(reqSnap.data() as Omit<ApprovalRequest, 'id'>) } as ApprovalRequest)
        : null;

      if (req) {
        const cleanCode = approvalCodeInput.trim().toUpperCase();
        if (req.status === 'approved' && !req.codeVerified) {
          if (cleanCode && cleanCode === req.approvalCode.trim().toUpperCase()) {
            const ts = serverTimestamp();
            await updateDoc(doc(db, 'approvalRequests', uid), {
              codeVerified: true,
              updatedAt: ts,
            });
            await updateDoc(doc(db, 'users', uid), {
              approved: true,
              updatedAt: ts,
            });
          } else if (cleanCode) {
            setVerifyCodeError(
              lang === 'bn'
                ? 'অ্যাপ্রুভাল কোডটি মেলেনি। মালিকের দেওয়া সঠিক কোড দিন।'
                : 'Invalid approval code. Please check with the Owner.'
            );
          }
        }
      } else if (!prof || prof.role === 'owner') {
        setActiveTab('staff');
      }
    } catch (err) {
      setAuthError(formatAuthError(err, lang));
      setAuthErrorCode(extractAuthErrorCode(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetPassword = async (emailInput: string) => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthInfo(null);
    if (!emailInput || !emailInput.includes('@')) {
      setAuthError(
        lang === 'bn' ? 'রিসেট লিংক পেতে আগে আপনার জিমেইল আইডি লিখুন।' : 'Enter your Gmail ID first.'
      );
      return;
    }
    setAuthLoading(true);
    try {
      const cleanEmail = emailInput.trim().toLowerCase();
      await sendPasswordResetEmail(auth, cleanEmail);
      localStorage.setItem('mudi_last_email', cleanEmail);
      setAuthInfo(
        lang === 'bn'
          ? `${cleanEmail} ঠিকানায় পাসওয়ার্ড রিসেট/সেট লিংক পাঠানো হয়েছে। Gmail Inbox (না পেলে Spam ফোল্ডার) চেক করে নতুন পাসওয়ার্ড সেট করুন এবং সেই পাসওয়ার্ড দিয়ে লগইন করুন।`
          : `Password reset/set link sent to ${cleanEmail}. Check Inbox (or Spam), set a new password, then sign in on the Login tab.`
      );
    } catch (err) {
      setAuthError(formatAuthError(err, lang));
      setAuthErrorCode(extractAuthErrorCode(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyApprovalCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !myApprovalRequest || verifyingCode) return;
    const entered = verifyCodeInput.trim().toUpperCase();
    const expected = (myApprovalRequest.approvalCode || '').trim().toUpperCase();
    if (!entered || entered !== expected) {
      setVerifyCodeError(
        lang === 'bn' ? 'অ্যাপ্রুভাল কোড সঠিক নয়। মালিকের দেওয়া কোড দিন।' : 'Incorrect approval code.'
      );
      return;
    }
    setVerifyingCode(true);
    setVerifyCodeError(null);
    try {
      const ts = serverTimestamp();
      await updateDoc(doc(db, 'approvalRequests', user.uid), {
        codeVerified: true,
        updatedAt: ts,
      });
      await updateDoc(doc(db, 'users', user.uid), {
        approved: true,
        updatedAt: ts,
      });
      addToast(lang === 'bn' ? 'কোড ভেরিফাই সফল হয়েছে!' : 'Code verified successfully!');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `approvalRequests/${user.uid}`);
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleResubmitApproval = async () => {
    if (!user || !myApprovalRequest) return;
    try {
      await updateDoc(doc(db, 'approvalRequests', user.uid), {
        name: myApprovalRequest.name,
        phone: myApprovalRequest.phone,
        role: myApprovalRequest.role,
        branchNumber: myApprovalRequest.branchNumber,
        ownerEmail: myApprovalRequest.ownerEmail,
        ownerUid: '',
        storeId: '',
        status: 'pending',
        approvalCode: '',
        codeVerified: false,
        updatedAt: serverTimestamp(),
      });
      addToast(lang === 'bn' ? 'পুনরায় অনুমোদনের আবেদন পাঠানো হয়েছে' : 'Approval request re-sent');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `approvalRequests/${user.uid}`);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setStores([]);
    setBranchDataMap({});
    setSelectedStoreId('ALL');
    setActiveTab('dashboard');
    setUserProfile(null);
    setProfileLoaded(false);
    setMyApprovalRequest(null);
    setOwnerApprovalRequests([]);
    setPinSetupDismissed(false);
    setSetupPin('');
    setSetupPinConfirm('');
    setShowSetupPin(false);
  };

  const handleSaveInitialOwnerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || ownedStores.length === 0 || savingSetupPin) return;
    const cleanPin = bnToEnDigits(setupPin.trim());
    const cleanConfirm = bnToEnDigits(setupPinConfirm.trim());
    if (cleanPin.length < 4 || cleanPin.length > 12) {
      addToast(
        lang === 'bn' ? 'কমপক্ষে ৪ সংখ্যার প্রাইভেট পিন দিন (সর্বোচ্চ ১২)' : 'PIN must be 4–12 characters',
        'warning'
      );
      return;
    }
    if (cleanPin !== cleanConfirm) {
      addToast(lang === 'bn' ? 'দুই বার লেখা পিন মেলেনি' : 'PINs do not match', 'warning');
      return;
    }
    setSavingSetupPin(true);
    try {
      const batch = writeBatch(db);
      const ts = serverTimestamp();
      ownedStores.forEach((s) => {
        batch.update(doc(db, 'stores', s.id), { ownerPin: cleanPin, updatedAt: ts });
      });
      await batch.commit();
      localStorage.setItem(`mudi_pin_configured_${user.uid}`, '1');
      setSetupPin('');
      setSetupPinConfirm('');
      setPinSetupDismissed(true);
      addToast(lang === 'bn' ? 'মালিকের ব্যক্তিগত পিন সংরক্ষণ হয়েছে!' : 'Owner private PIN saved!');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${ownedStores[0].id}`);
    } finally {
      setSavingSetupPin(false);
    }
  };

  if (portalShopId) {
    return (
      <Suspense fallback={<ViewFallback lang={lang} />}>
        <CustomerPortalView
          shopId={portalShopId}
          lang={lang}
          onSetLang={handleSetLang}
          onExitPortal={() => {
            setPortalShopId(null);
            window.history.replaceState({}, '', '/');
          }}
        />
      </Suspense>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4 gap-3">
        <img
          src={STORE_BRAND.logoUrl}
          alt={STORE_BRAND.nameBn}
          className="w-20 h-20 rounded-2xl object-contain bg-white border border-[#184453]/20 p-1.5 shadow-sm"
        />
        <div className="text-sm font-bold text-[#184453]">
          {lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn}
        </div>
        <div className="text-xs font-semibold text-slate-500 flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-[#184453] border-t-transparent animate-spin" />
          <span>{lang === 'bn' ? 'অ্যাপ চালু হচ্ছে...' : 'Initializing...'}</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          lang={lang}
          onSetLang={handleSetLang}
          onPasswordLogin={handlePasswordLogin}
          onRegister={handleRegister}
          onApproveAdminLogin={handleApproveAdminLogin}
          onResetPassword={handleResetPassword}
          onClearMessages={() => {
            setAuthError(null);
            setAuthErrorCode(null);
            setAuthInfo(null);
          }}
          loading={authLoading}
          errorMsg={authError}
          errorCode={authErrorCode}
          infoMsg={authInfo}
        />
        <AppUpdateManager lang={lang} />
        <OfflineIndicator lang={lang} />
      </>
    );
  }

  // Staff Approval & Login Code Gate
  const isStaffBlockedByApproval =
    profileLoaded &&
    userProfile?.role !== 'owner' &&
    Boolean(myApprovalRequest) &&
    (myApprovalRequest?.status !== 'approved' || !myApprovalRequest?.codeVerified);

  if (isStaffBlockedByApproval && myApprovalRequest) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-100/70 via-white to-amber-100/60 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-md w-full space-y-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={STORE_BRAND.logoUrl}
                alt={STORE_BRAND.nameBn}
                className="w-9 h-9 rounded-xl bg-white p-0.5 object-contain border border-emerald-200 shrink-0"
              />
              <span className="text-sm font-bold text-slate-900 truncate">
                {lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn}
              </span>
            </div>
            <button
              onClick={handleSignOut}
              className="min-h-[34px] px-3 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600 flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'লগআউট' : 'Sign Out'}</span>
            </button>
          </div>

          {myApprovalRequest.status === 'pending' && (
            <div className="space-y-3 text-center py-2">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
                <Clock className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                {lang === 'bn' ? 'মালিকের অনুমোদনের অপেক্ষায়' : 'Waiting for Owner Approval'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? `মালিক (${myApprovalRequest.ownerEmail}) এর কাছে আপনার অনুমোদনের নোটিফিকেশন পাঠানো হয়েছে। মালিক অ্যাপ্রুভ করে আপনাকে একটি কোড দেবেন—সেটি দিয়ে আপনি শাখা ${myApprovalRequest.branchNumber}-এ লগইন করতে পারবেন।`
                  : `Notification sent to Owner (${myApprovalRequest.ownerEmail}). Once approved, you will receive a login code for Branch ${myApprovalRequest.branchNumber}.`}
              </p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1 text-left">
                <div><span className="font-semibold">{lang === 'bn' ? 'নাম:' : 'Name:'}</span> {myApprovalRequest.name}</div>
                <div><span className="font-semibold">{lang === 'bn' ? 'পদবি:' : 'Role:'}</span> {myApprovalRequest.role === 'co_owner' ? (lang === 'bn' ? 'সহ-মালিক (পার্টনার)' : 'Co-Owner') : myApprovalRequest.role === 'manager' ? (lang === 'bn' ? 'ম্যানেজার' : 'Manager') : lang === 'bn' ? 'সেলসম্যান' : 'Salesman'} ({lang === 'bn' ? `শাখা ${myApprovalRequest.branchNumber}` : `Branch ${myApprovalRequest.branchNumber}`})</div>
                <div><span className="font-semibold">{lang === 'bn' ? 'জিমেইল:' : 'Gmail:'}</span> <span className="font-mono">{myApprovalRequest.email}</span></div>
              </div>
            </div>
          )}

          {myApprovalRequest.status === 'rejected' && (
            <div className="space-y-4 text-center py-2">
              <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 mx-auto flex items-center justify-center">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                {lang === 'bn' ? 'আবেদনটি বাতিল করা হয়েছে' : 'Approval Request Rejected'}
              </h2>
              <p className="text-xs text-slate-600">
                {lang === 'bn'
                  ? 'মালিক আপনার আবেদনটি বাতিল করেছেন। কথা বলে আবার আবেদন পাঠাতে পারেন।'
                  : 'The Owner rejected this request. Contact the Owner or resubmit.'}
              </p>
              <button
                onClick={handleResubmitApproval}
                className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{lang === 'bn' ? 'পুনরায় আবেদন পাঠান' : 'Resubmit Request'}</span>
              </button>
            </div>
          )}

          {myApprovalRequest.status === 'approved' && !myApprovalRequest.codeVerified && (
            <form onSubmit={handleVerifyApprovalCode} className="space-y-4">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-bold text-slate-900">
                  {lang === 'bn' ? 'মালিক অনুমোদন দিয়েছেন!' : 'Approved by Owner!'}
                </h2>
                <p className="text-xs text-slate-600">
                  {lang === 'bn'
                    ? 'মালিকের কাছ থেকে পাওয়া অ্যাপ্রুভাল কোডটি নিচে লিখে আপনার শাখায় প্রবেশ করুন।'
                    : 'Enter the approval code provided by the Owner to access your branch.'}
                </p>
              </div>

              {verifyCodeError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {verifyCodeError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'অ্যাডমিন অ্যাপ্রুভাল কোড *' : 'Admin Approval Code *'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={verifyCodeInput}
                    onChange={(e) => setVerifyCodeInput(e.target.value.toUpperCase())}
                    placeholder="MS-4829"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-base font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={verifyingCode}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-sm font-bold"
              >
                {verifyingCode
                  ? lang === 'bn'
                    ? 'যাচাই হচ্ছে...'
                    : 'Verifying...'
                  : lang === 'bn'
                  ? 'কোড যাচাই ও প্রবেশ করুন'
                  : 'Verify Code & Enter Store'}
              </button>
            </form>
          )}
        </div>
        <AppUpdateManager lang={lang} />
      </div>
    );
  }

  if (seeding || stores.length === 0) {
    const isUnassignedStaff =
      profileLoaded && userProfile && userProfile.role !== 'owner' && stores.length === 0 && !seeding;
    const isPermissionError = Boolean(
      seedError &&
        (seedError.toLowerCase().includes('permission') ||
          seedError.toLowerCase().includes('insufficient'))
    );
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3 max-w-md w-full shadow-xs">
          {seedError && !seeding ? (
            <>
              <div className="text-sm font-bold text-red-600">
                {isPermissionError
                  ? lang === 'bn'
                    ? 'ডাটাবেজ পারমিশন (Firestore Rules) আপডেট প্রয়োজন'
                    : 'Firestore Rules Permission Needed'
                  : lang === 'bn'
                  ? 'দোকান ডাটাবেস লোড করতে সমস্যা হয়েছে'
                  : 'Unable to load store database'}
              </div>
              <div className="text-xs text-slate-600 leading-relaxed break-words">
                {isPermissionError
                  ? lang === 'bn'
                    ? 'আপনার mostofa-mudi-dokan-app প্রজেক্টের Firestore Rules-এ নতুন firestore.rules ফাইলটি এখনো Publish করা হয়নি। Firebase Console → Firestore → Rules ট্যাবে নতুন firestore.rules Publish করুন।'
                    : 'Please publish the updated firestore.rules in Firebase Console → Firestore → Rules.'
                  : lang === 'bn'
                  ? 'দয়া করে আপনার ইন্টারনেট সংযোগ দেখে আবার লগইন করুন।'
                  : 'Please check your connection and sign in again.'}
              </div>
              {isPermissionError && (
                <div className="pt-1">
                  <a
                    href="https://console.firebase.google.com/project/mostofa-mudi-dokan-app/firestore/rules"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                  >
                    <span>{lang === 'bn' ? 'Firebase Firestore Rules খুলুন' : 'Open Firestore Rules'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  onClick={() => syncSignedInUser(user)}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
                </button>
                <button
                  onClick={handleSignOut}
                  className="min-h-[38px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'লগআউট' : 'Sign Out'}
                </button>
              </div>
            </>
          ) : isUnassignedStaff ? (
            <>
              <div className="text-sm font-bold text-slate-900">
                {lang === 'bn' ? 'শাখায় যুক্ত হওয়ার অপেক্ষায়' : 'Awaiting Branch Assignment'}
              </div>
              <div className="text-xs text-slate-500">
                {lang === 'bn'
                  ? 'আপনার কোড যাচাই হয়েছে। মালিকের ড্যাশবোর্ডে আপনার শাখা সিঙ্ক না হলে মালিককে স্টাফ তালিকায় আপনার ইমেইল চেক করতে বলুন।'
                  : 'Your code is verified. Ask the Owner to check your branch assignment in Staff & Approvals.'}
              </div>
              <button
                onClick={handleSignOut}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                {lang === 'bn' ? 'লগআউট' : 'Sign Out'}
              </button>
            </>
          ) : (
            <div className="py-2 space-y-3">
              <img
                src={STORE_BRAND.logoUrl}
                alt={STORE_BRAND.nameBn}
                className="w-16 h-16 mx-auto rounded-2xl object-contain bg-white border border-[#184453]/25 p-1 shadow-xs"
              />
              <div className="text-sm font-bold text-[#184453]">
                {lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn}
              </div>
              <div className="flex items-center justify-center gap-2 text-xs text-[#184453] font-semibold">
                <span className="w-4 h-4 rounded-full border-2 border-[#184453] border-t-transparent animate-spin" />
                <span>{lang === 'bn' ? 'অ্যাকাউন্টে প্রবেশ করা হচ্ছে...' : 'Entering your store...'}</span>
              </div>
              {slowSyncNotice && (
                <div className="pt-2">
                  <button
                    onClick={handleSignOut}
                    className="min-h-[34px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    {lang === 'bn' ? 'লগআউট' : 'Sign Out'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <AppUpdateManager lang={lang} />
      </div>
    );
  }

  if (appExited) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-sm w-full text-center space-y-4 shadow-sm">
          <img
            src={STORE_BRAND.logoUrl}
            alt={STORE_BRAND.nameBn}
            className="w-14 h-14 mx-auto rounded-2xl object-contain bg-white border border-emerald-200 p-1"
          />
          <div className="space-y-1">
            <h2 className="text-base font-extrabold text-slate-900">
              {lang === 'bn' ? 'অ্যাপটি বন্ধ করা হয়েছে' : 'App Closed'}
            </h2>
            <p className="text-xs text-slate-500">
              {lang === 'bn'
                ? 'আপনি নিরাপদভাবে অ্যাপ থেকে বের হয়েছেন।'
                : 'You have safely exited the app.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              allowingExitRef.current = false;
              setAppExited(false);
            }}
            className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
          >
            {lang === 'bn' ? 'পুনরায় অ্যাপ চালু করুন' : 'Reopen App'}
          </button>
        </div>
      </div>
    );
  }

  const visibleStores: StoreConfig[] = (() => {
    if (isOwnerAny) return stores;
    const staffAssigned = stores.filter(
      (s) =>
        (s.managerEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower) ||
        (s.salesmanEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower)
    );
    if (staffAssigned.length > 0) return staffAssigned;
    if (userProfile?.branchNumber === 1 || userProfile?.branchNumber === 2) {
      const matched = stores.filter((s) => s.branchNumber === userProfile.branchNumber);
      if (matched.length > 0) return matched;
    }
    return stores;
  })();

  const branches: BranchSnapshot[] = visibleStores.map((s) => branchDataMap[s.id] || emptySnapshot(s));
  const activeBranchSnapshot: BranchSnapshot =
    (selectedStoreId !== 'ALL' ? branches.find((b) => b.store.id === selectedStoreId) : null) || branches[0];
  const store = activeBranchSnapshot.store;

  const isStorePrimaryOrCoOwner =
    store.ownerUid === user.uid || isUserCoOwnerOnStore(store);

  const liveActivePurchases: Purchase[] = (() => {
    const map = new Map<string, Purchase>();
    extractSharedPurchasesFromNotes(store.ownerUid, activeBranchSnapshot.notes).forEach((p) => {
      if (p.id) map.set(p.id, p);
    });
    activeBranchSnapshot.purchases.forEach((p) => {
      if (p.id) map.set(p.id, p);
    });
    return Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  })();

  const currentRole: UserRole =
    isStorePrimaryOrCoOwner
      ? 'owner'
      : (store.managerEmails || []).some((e) => e.trim().toLowerCase() === userEmailLower)
      ? 'manager'
      : 'salesman';

  const t = TEXT[lang];
  const allNavItems: { id: TabId; label: string; icon: React.ReactNode; roles: UserRole[] }[] = [
    { id: 'dashboard', label: t.navDashboard, icon: <Home className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'pos', label: t.navPos, icon: <ShoppingCart className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'customers', label: t.navCustomers, icon: <Users className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'cashbox', label: t.navCashbox, icon: <Wallet className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    {
      id: 'inventory',
      label: lang === 'bn' ? 'স্টক প্রোডাক্ট ও ক্রয়' : 'Stock & Purchases',
      icon: <Package className="w-4 h-4" />,
      roles: ['owner', 'manager', 'salesman'],
    },
    { id: 'notes', label: t.navNotes, icon: <StickyNote className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'staff', label: t.navStaff, icon: <UserCog className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'qr', label: t.navQr, icon: <QrCode className="w-4 h-4" />, roles: ['owner', 'manager'] },
    { id: 'expenses', label: t.navExpenses, icon: <Receipt className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'owner', label: t.navOwner, icon: <Lock className="w-4 h-4" />, roles: ['owner'] },
    { id: 'reports', label: t.navReports, icon: <BarChart3 className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
  ];

  const navItems = allNavItems.filter((item) => item.roles.includes(currentRole));

  const openCustomersWithFilter = (f: 'all' | 'temp_credit' | 'monthly_credit' | 'overdue') => {
    const targetStoreId = selectedStoreId === 'ALL' ? branches[0].store.id : selectedStoreId;
    branchViewMemoryRef.current[targetStoreId] = { tab: 'customers', customerFilter: f };
    setCustomerFilter(f);
    setCustomerFilterNonce((n) => n + 1);
    setActiveTab('customers');
    setMobileSidebarOpen(false);
    if (selectedStoreId === 'ALL') {
      setSelectedStoreId(branches[0].store.id);
    }
  };

  const mobileTabs: {
    key: string;
    label: string;
    icon: React.ReactNode;
    isActive: boolean;
    onClick: () => void;
  }[] = [
    {
      key: 'dashboard',
      label: lang === 'bn' ? 'হোম' : 'Home',
      icon: <Home className="w-5 h-5" />,
      isActive: activeTab === 'dashboard',
      onClick: () => handleNavClick('dashboard'),
    },
    {
      key: 'pos',
      label: lang === 'bn' ? 'বিক্রি' : 'Sales',
      icon: <ShoppingCart className="w-5 h-5" />,
      isActive: activeTab === 'pos',
      onClick: () => handleNavClick('pos'),
    },
    {
      key: 'monthly_credit',
      label: lang === 'bn' ? 'মাসিক বাকি' : 'Monthly Due',
      icon: <Calendar className="w-5 h-5" />,
      isActive: activeTab === 'customers' && customerFilter !== 'temp_credit',
      onClick: () => openCustomersWithFilter('monthly_credit'),
    },
    {
      key: 'temp_credit',
      label: lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due',
      icon: <Clock className="w-5 h-5" />,
      isActive: activeTab === 'customers' && customerFilter === 'temp_credit',
      onClick: () => openCustomersWithFilter('temp_credit'),
    },
  ];

  const handleNavClick = (tabId: TabId) => {
    const resolvedTab: TabId = tabId === 'purchases' ? 'inventory' : tabId;
    if (tabId === 'purchases') {
      setInventorySection('purchases');
      setInventorySectionNonce((n) => n + 1);
    } else if (tabId === 'inventory') {
      setInventorySection('stock');
      setInventorySectionNonce((n) => n + 1);
    }
    const nextFilter = resolvedTab === 'customers' ? 'monthly_credit' : customerFilter;
    const targetStoreId =
      selectedStoreId === 'ALL' && resolvedTab !== 'dashboard' && resolvedTab !== 'staff' && resolvedTab !== 'owner'
        ? branches[0].store.id
        : selectedStoreId;
    branchViewMemoryRef.current[targetStoreId] = { tab: resolvedTab, customerFilter: nextFilter };
    setActiveTab(resolvedTab);
    setMobileSidebarOpen(false);
    if (resolvedTab === 'customers') {
      setCustomerFilter('monthly_credit');
      setCustomerFilterNonce((n) => n + 1);
    }
    // If Owner is in Consolidated "ALL" mode and switches to an operational tab (POS, Stock, etc.), focus Branch 1 cleanly
    if (selectedStoreId === 'ALL' && resolvedTab !== 'dashboard' && resolvedTab !== 'staff' && resolvedTab !== 'owner') {
      setSelectedStoreId(branches[0].store.id);
    }
  };

  const switchStoreScope = (nextStoreId: string, explicitTab?: TabId) => {
    if (selectedStoreId) {
      branchViewMemoryRef.current[selectedStoreId] = {
        tab: activeTab === 'purchases' ? 'inventory' : activeTab,
        customerFilter,
      };
    }
    setSelectedStoreId(nextStoreId);
    if (explicitTab) {
      const resolvedTab: TabId = explicitTab === 'purchases' ? 'inventory' : explicitTab;
      if (explicitTab === 'purchases') {
        setInventorySection('purchases');
        setInventorySectionNonce((n) => n + 1);
      } else if (explicitTab === 'inventory') {
        setInventorySection('stock');
        setInventorySectionNonce((n) => n + 1);
      }
      const nextFilter = resolvedTab === 'customers' ? 'monthly_credit' : customerFilter;
      branchViewMemoryRef.current[nextStoreId] = { tab: resolvedTab, customerFilter: nextFilter };
      setActiveTab(resolvedTab);
      if (resolvedTab === 'customers') {
        setCustomerFilter('monthly_credit');
        setCustomerFilterNonce((n) => n + 1);
      }
      return;
    }
    const remembered = branchViewMemoryRef.current[nextStoreId];
    if (remembered) {
      const rememberedTab: TabId = remembered.tab === 'purchases' ? 'inventory' : remembered.tab;
      setActiveTab(rememberedTab);
      setCustomerFilter(remembered.customerFilter);
      if (rememberedTab === 'customers') {
        setCustomerFilterNonce((n) => n + 1);
      }
    } else if (nextStoreId === 'ALL') {
      setActiveTab('dashboard');
    }
  };

  const roleBadgeLabel =
    currentRole === 'owner'
      ? store.ownerUid === user.uid
        ? lang === 'bn'
          ? 'মালিক (সব শাখা)'
          : 'Owner'
        : lang === 'bn'
        ? 'সহ-মালিক (সব শাখা)'
        : 'Co-Owner'
      : currentRole === 'manager'
      ? lang === 'bn'
        ? 'শাখা ম্যানেজার'
        : 'Manager'
      : lang === 'bn'
      ? 'সেলসম্যান'
      : 'Salesman';

  const pendingApprovalCount = ownerApprovalRequests.filter((r) => r.status === 'pending').length;
  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];
  const headerTitle =
    activeTab === 'customers' && customerFilter === 'temp_credit'
      ? lang === 'bn'
        ? 'সাময়িক বাকি'
        : 'Temp Due'
      : currentNav?.label;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-gradient-to-br from-emerald-50/60 via-slate-50 to-teal-50/60 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
          <button
            onClick={() => (currentRole === 'owner' ? setShowSettings(true) : undefined)}
            className="flex items-center gap-2.5 text-left min-w-0 group"
          >
            <img
              src={STORE_BRAND.logoUrl}
              alt={STORE_BRAND.nameBn}
              className="w-10 h-10 rounded-xl bg-white p-0.5 object-contain border border-[#184453]/25 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate group-hover:text-[#184453]">
                {selectedStoreId === 'ALL'
                  ? lang === 'bn'
                    ? `${STORE_BRAND.nameBn} (সব শাখা)`
                    : `${STORE_BRAND.nameEn} (All)`
                  : lang === 'bn'
                  ? store.name
                  : store.nameEn || store.name}
              </div>
              <div className="text-[11px] text-[#184453] font-semibold truncate">{roleBadgeLabel}</div>
            </div>
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active =
              item.id === 'customers'
                ? activeTab === 'customers' && customerFilter !== 'temp_credit'
                : activeTab === item.id;
            const showBadge = item.id === 'staff' && pendingApprovalCount > 0;
            const tempActive = activeTab === 'customers' && customerFilter === 'temp_credit';
            return (
              <React.Fragment key={item.id}>
                <button
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl flex items-center justify-between gap-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#184453] text-white font-bold shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className={active ? 'text-white' : 'text-slate-400'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {showBadge && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums">
                      {pendingApprovalCount}
                    </span>
                  )}
                </button>
                {item.id === 'customers' && (
                  <button
                    onClick={() => openCustomersWithFilter('temp_credit')}
                    className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl flex items-center justify-between gap-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                      tempActive
                        ? 'bg-[#184453] text-white font-bold shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className={tempActive ? 'text-white' : 'text-slate-400'}>
                        <Clock className="w-4 h-4" />
                      </span>
                      <span className="truncate">{lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due'}</span>
                    </span>
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-200 space-y-2">
          <button
            onClick={() => setShowSettings(true)}
            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center justify-between gap-2"
          >
            <span className="truncate">
              {currentRole === 'owner'
                ? lang === 'bn'
                  ? 'দোকান সেটিংস ও পিন'
                  : 'Store Settings & PIN'
                : lang === 'bn'
                ? 'অ্যাপ সেটিংস ও আপডেট'
                : 'Settings & Update'}
            </span>
            <span className="flex items-center gap-1.5 shrink-0">
              {pendingAppUpdateVersion !== null && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[9.5px] font-extrabold">
                  {lang === 'bn' ? 'আপডেট' : 'Update'}
                </span>
              )}
              <Settings className="w-4 h-4 text-slate-500" />
            </span>
          </button>
          <button
            onClick={handleSignOut}
            className="w-full min-h-[36px] px-3 rounded-xl border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600 flex items-center justify-between"
          >
            <span>{lang === 'bn' ? 'লগআউট' : 'Sign Out'}</span>
            <LogOut className="w-4 h-4" />
          </button>
          <p className="text-[11px] text-slate-500 text-center pt-1 leading-relaxed">
            App Developed by <span className="font-semibold text-slate-700">SABUJ MAHMUD</span>
            <br />
            <span className="text-[10px] text-slate-500 tabular-nums">
              All Copyright &copy; {COPYRIGHT_YEAR} · <span className="font-bold text-[#184453]">Version {APP_VERSION}</span>
            </span>
          </p>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex"
          onClick={() => setMobileSidebarOpen(false)}
        >
          <aside
            className="w-72 max-w-[85vw] h-full bg-white border-r border-slate-200 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200">
              <button
                onClick={() => {
                  setMobileSidebarOpen(false);
                  setShowSettings(true);
                }}
                className="flex items-center gap-2.5 text-left min-w-0"
              >
                <img
                  src={STORE_BRAND.logoUrl}
                  alt={STORE_BRAND.nameBn}
                  className="w-10 h-10 rounded-xl bg-white p-0.5 object-contain border border-[#184453]/25 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {selectedStoreId === 'ALL'
                      ? lang === 'bn'
                        ? `${STORE_BRAND.nameBn} (সব শাখা)`
                        : `${STORE_BRAND.nameEn} (All)`
                      : lang === 'bn'
                      ? store.name
                      : store.nameEn || store.name}
                  </div>
                  <div className="text-[11px] text-[#184453] font-semibold truncate">{roleBadgeLabel}</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
                aria-label="Close Menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const active =
                  item.id === 'customers'
                    ? activeTab === 'customers' && customerFilter !== 'temp_credit'
                    : activeTab === item.id;
                const showBadge = item.id === 'staff' && pendingApprovalCount > 0;
                const tempActive = activeTab === 'customers' && customerFilter === 'temp_credit';
                return (
                  <React.Fragment key={item.id}>
                    <button
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl flex items-center justify-between gap-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#184453] text-white font-bold shadow-xs'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className={active ? 'text-white' : 'text-slate-400'}>{item.icon}</span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {showBadge && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums">
                          {pendingApprovalCount}
                        </span>
                      )}
                    </button>
                    {item.id === 'customers' && (
                      <button
                        onClick={() => openCustomersWithFilter('temp_credit')}
                        className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl flex items-center justify-between gap-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                          tempActive
                            ? 'bg-[#184453] text-white font-bold shadow-xs'
                            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className={tempActive ? 'text-white' : 'text-slate-400'}>
                            <Clock className="w-4 h-4" />
                          </span>
                          <span className="truncate">{lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due'}</span>
                        </span>
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </nav>

            <div className="p-3.5 border-t border-slate-200 space-y-2">
              <button
                onClick={() => {
                  setMobileSidebarOpen(false);
                  setShowSettings(true);
                }}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center justify-between gap-2"
              >
                <span className="truncate">
                  {currentRole === 'owner'
                    ? lang === 'bn'
                      ? 'দোকান সেটিংস ও পিন'
                      : 'Store Settings & PIN'
                    : lang === 'bn'
                    ? 'অ্যাপ সেটিংস ও আপডেট'
                    : 'Settings & Update'}
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {pendingAppUpdateVersion !== null && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[9.5px] font-extrabold">
                      {lang === 'bn' ? 'আপডেট' : 'Update'}
                    </span>
                  )}
                  <Settings className="w-4 h-4 text-slate-500" />
                </span>
              </button>
              <button
                onClick={handleSignOut}
                className="w-full min-h-[36px] px-3 rounded-xl border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600 flex items-center justify-between"
              >
                <span>{lang === 'bn' ? 'লগআউট' : 'Sign Out'}</span>
                <LogOut className="w-4 h-4" />
              </button>
              <p className="text-[11px] text-slate-500 text-center pt-1 leading-relaxed">
                App Developed by <span className="font-semibold text-slate-700">SABUJ MAHMUD</span>
                <br />
                <span className="text-[10px] text-slate-500 tabular-nums">
                  All Copyright &copy; {COPYRIGHT_YEAR} · <span className="font-bold text-[#184453]">Version {APP_VERSION}</span>
                </span>
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Sticky Top Header: Row 1 (Menu + Page Title + Lang) -> Row 2 (All Stores / Branch 1 / Branch 2) -> Row 3 (Mobile Quick Tabs) */}
        <header className="sticky top-0 z-20 shadow-md bg-white">
          {/* 1st Bar: Three-line Menu + Store Icon + Page Title + Language Toggle */}
          <div className="h-14 lg:h-16 bg-gradient-to-r from-[#14323A] via-[#184453] to-[#1e5365] text-white border-b border-[#14323A]/60 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="lg:hidden w-9 h-9 rounded-lg bg-white/15 border border-white/30 text-white flex items-center justify-center shrink-0"
                aria-label="Open Sidebar Menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <button
                onClick={() => setShowSettings(true)}
                className="lg:hidden w-8 h-8 rounded-lg bg-white p-0.5 border border-white/50 flex items-center justify-center shrink-0 shadow-xs"
                aria-label="Store Logo"
              >
                <img
                  src={STORE_BRAND.logoUrl}
                  alt={STORE_BRAND.nameBn}
                  className="w-full h-full object-contain"
                />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg lg:text-xl font-extrabold text-white tracking-tight truncate drop-shadow-xs">
                  {headerTitle}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:block">
                <PWAInstallButton lang={lang} compact />
              </div>
              {isOwnerAny && pendingApprovalCount > 0 && (
                <button
                  onClick={() => handleNavClick('staff')}
                  className="min-h-[34px] px-2.5 py-1 rounded-xl bg-yellow-300 hover:bg-yellow-200 border-2 border-yellow-100 text-yellow-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
                >
                  <Bell className="w-3.5 h-3.5 text-yellow-900" />
                  <span className="tabular-nums">
                    {lang === 'bn' ? `${pendingApprovalCount}টি অ্যাপ্রুভাল` : `${pendingApprovalCount} Pending`}
                  </span>
                </button>
              )}
              <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900/35 border border-white/30">
                <button
                  onClick={() => handleSetLang('bn')}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-colors ${
                    lang === 'bn' ? 'bg-white text-[#184453] shadow-xs' : 'text-white/85 hover:text-white'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  onClick={() => handleSetLang('en')}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-colors ${
                    lang === 'en' ? 'bg-white text-[#184453] shadow-xs' : 'text-white/85 hover:text-white'
                  }`}
                >
                  EN
                </button>
              </div>
              <button
                onClick={() => handleNavClick('pos')}
                className="hidden sm:inline-flex min-h-[38px] px-4 py-1.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 border-2 border-yellow-200 text-xs font-extrabold items-center gap-1.5 shadow-sm whitespace-nowrap"
              >
                <span>+ {t.newSale}</span>
              </button>
            </div>
          </div>

          {/* 2nd Bar: All Stores / Branch 1 / Branch 2 Switcher */}
          <div className="bg-gradient-to-r from-slate-100 via-emerald-50/90 to-indigo-50/90 border-b border-slate-200 px-3 sm:px-4 lg:px-8 py-2 flex items-center justify-between gap-2 overflow-x-auto">
            {isOwnerAny ? (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-max">
                <button
                  onClick={() => switchStoreScope('ALL', 'dashboard')}
                  className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-1.5 border transition-colors ${
                    selectedStoreId === 'ALL'
                      ? 'bg-indigo-700 border-indigo-500 text-white shadow-xs'
                      : 'bg-white border-slate-300 text-slate-800 hover:border-indigo-400'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{lang === 'bn' ? 'সকল দোকান' : 'All Stores'}</span>
                </button>

                {stores.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => switchStoreScope(s.id)}
                    className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-1.5 border transition-colors ${
                      selectedStoreId === s.id
                        ? 'bg-emerald-600 border-emerald-500 text-white shadow-xs'
                        : 'bg-white text-emerald-900 hover:bg-emerald-50 border-emerald-300'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? `শাখা:${s.branchNumber === 1 ? '১' : '২'}`
                        : `Branch ${s.branchNumber}`}
                    </span>
                  </button>
                ))}
              </div>
            ) : visibleStores.length > 1 ? (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-max">
                {visibleStores.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => switchStoreScope(s.id)}
                    className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-1.5 border transition-colors ${
                      store.id === s.id
                        ? 'bg-emerald-600 border-emerald-500 text-white shadow-xs'
                        : 'bg-white text-emerald-900 hover:bg-emerald-50 border-emerald-300'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? `শাখা:${s.branchNumber === 1 ? '১' : '২'}`
                        : `Branch ${s.branchNumber}`}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700">
                <Store className="w-4 h-4 text-emerald-600" />
                <span>{lang === 'bn' ? store.name : store.nameEn || store.name}</span>
                <span className="text-slate-400">·</span>
                <span className="text-emerald-700 font-bold">{roleBadgeLabel}</span>
              </div>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {isOnline ? (
                <span
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold whitespace-nowrap"
                  title={lang === 'bn' ? 'সকল ব্যবহারকারীর সাথে লাইভ সিঙ্ক চালু আছে' : 'Real-time live sync active'}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>{lang === 'bn' ? 'লাইভ' : 'LIVE'}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-bold whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>{lang === 'bn' ? 'অফলাইন' : 'Offline'}</span>
                </span>
              )}
              <div className="text-xs font-medium text-slate-600 hidden md:block whitespace-nowrap">
                {user.email}
              </div>
            </div>
          </div>

          {/* 3rd Bar (Mobile & Quick Bar): Home, Sales, Temp Credit, Monthly Credit */}
          <nav className="lg:hidden bg-white border-b border-slate-200 grid grid-cols-4 items-stretch">
            {mobileTabs.map((item) => (
              <button
                key={item.key}
                onClick={item.onClick}
                className={`min-w-0 flex flex-col items-center justify-center py-2 px-1 min-h-[58px] border-b-2 transition-colors ${
                  item.isActive
                    ? 'text-[#184453] border-[#184453] bg-[#184453]/8'
                    : 'text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="text-xs sm:text-sm font-extrabold mt-1 leading-tight text-center truncate max-w-full">
                  {item.label}
                </span>
              </button>
            ))}
          </nav>
        </header>

        {/* Workspace View */}
        <main className="flex-1 p-4 lg:p-8 pb-6 lg:pb-10 max-w-7xl w-full mx-auto">
          <Suspense fallback={<ViewFallback lang={lang} />}>
            {activeTab === 'dashboard' && selectedStoreId === 'ALL' && isOwnerAny ? (
              <MultiBranchOverview
                branches={branches}
                ownerUid={user.uid}
                ownerEmail={user.email || ''}
                lang={lang}
                onSelectBranch={(id, nextTab) => switchStoreScope(id, nextTab)}
                onToast={addToast}
              />
            ) : (
              <>
                {activeTab === 'dashboard' && (
                  <DashboardView
                    store={store}
                    staff={activeBranchSnapshot.staff}
                    notes={activeBranchSnapshot.notes}
                    products={activeBranchSnapshot.products}
                    customers={activeBranchSnapshot.customers}
                    sales={activeBranchSnapshot.sales}
                    payments={activeBranchSnapshot.payments}
                    cashbox={activeBranchSnapshot.cashbox}
                    userRole={currentRole}
                    lang={lang}
                    onNavigate={handleNavClick}
                    onOpenVoucher={(s) => setActiveVoucher(s)}
                  />
                )}
                {activeTab === 'pos' && (
                  <PosView
                    key={store.id}
                    store={store}
                    products={activeBranchSnapshot.products}
                    purchases={liveActivePurchases}
                    notes={activeBranchSnapshot.notes}
                    metaSyncTick={metaSyncTick}
                    customers={activeBranchSnapshot.customers}
                    staff={activeBranchSnapshot.staff}
                    userRole={currentRole}
                    currentUserEmail={user.email || ''}
                    salesCount={activeBranchSnapshot.sales.length}
                    lang={lang}
                    onSaleCreated={(sale) => setActiveVoucher(sale)}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'customers' && (
                  <CustomersView
                    store={store}
                    customers={activeBranchSnapshot.customers}
                    sales={activeBranchSnapshot.sales}
                    payments={activeBranchSnapshot.payments}
                    products={activeBranchSnapshot.products}
                    purchases={liveActivePurchases}
                    notes={activeBranchSnapshot.notes}
                    metaSyncTick={metaSyncTick}
                    userRole={currentRole}
                    currentUserEmail={user.email || ''}
                    externalFilter={customerFilter}
                    filterNonce={customerFilterNonce}
                    lang={lang}
                    onOpenVoucher={(s) => setActiveVoucher(s)}
                    onRegisterBackHandler={(fn) => {
                      customerBackRef.current = fn;
                    }}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'cashbox' && (
                  <CashboxView
                    store={store}
                    cashbox={activeBranchSnapshot.cashbox}
                    sales={activeBranchSnapshot.sales}
                    payments={activeBranchSnapshot.payments}
                    notes={activeBranchSnapshot.notes}
                    viewMode="cashbox"
                    lang={lang}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'expenses' && (
                  <CashboxView
                    store={store}
                    cashbox={activeBranchSnapshot.cashbox}
                    sales={activeBranchSnapshot.sales}
                    payments={activeBranchSnapshot.payments}
                    notes={activeBranchSnapshot.notes}
                    viewMode="expenses"
                    lang={lang}
                    onToast={addToast}
                  />
                )}
                {(activeTab === 'inventory' || activeTab === 'purchases') && (
                  <InventoryView
                    store={store}
                    products={activeBranchSnapshot.products}
                    purchases={liveActivePurchases}
                    suppliers={activeBranchSnapshot.suppliers}
                    notes={activeBranchSnapshot.notes}
                    metaSyncTick={metaSyncTick}
                    userRole={currentRole}
                    initialSection={inventorySection}
                    sectionNonce={inventorySectionNonce}
                    lang={lang}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'notes' && (
                  <NotesView store={store} notes={activeBranchSnapshot.notes} lang={lang} onToast={addToast} />
                )}
                {activeTab === 'staff' && (
                  <StaffAndBranchesView
                    branches={
                      selectedStoreId === 'ALL' && isOwnerAny
                        ? branches
                        : [activeBranchSnapshot]
                    }
                    approvalRequests={
                      selectedStoreId === 'ALL' && isOwnerAny
                        ? ownerApprovalRequests
                        : ownerApprovalRequests.filter(
                            (r) => r.branchNumber === activeBranchSnapshot.store.branchNumber
                          )
                    }
                    ownerEmail={user.email || ''}
                    lang={lang}
                    isSingleBranchMode={!(selectedStoreId === 'ALL' && isOwnerAny)}
                    readOnly={!isStorePrimaryOrCoOwner}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'qr' && (currentRole === 'owner' || currentRole === 'manager') && (
                  <QrAndSyncView
                    store={store}
                    customers={activeBranchSnapshot.customers}
                    sales={activeBranchSnapshot.sales}
                    userRole={currentRole}
                    lang={lang}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'owner' && currentRole === 'owner' && (
                  <OwnerCapitalView
                    store={store}
                    allStores={stores}
                    branches={selectedStoreId === 'ALL' && isOwnerAny ? branches : [activeBranchSnapshot]}
                    isAllBranchesMode={selectedStoreId === 'ALL' && isOwnerAny}
                    ownerFinance={activeBranchSnapshot.ownerFinance}
                    capitalLogs={activeBranchSnapshot.capitalLogs}
                    products={activeBranchSnapshot.products}
                    sales={activeBranchSnapshot.sales}
                    payments={activeBranchSnapshot.payments}
                    purchases={activeBranchSnapshot.purchases}
                    customers={activeBranchSnapshot.customers}
                    suppliers={activeBranchSnapshot.suppliers}
                    cashbox={activeBranchSnapshot.cashbox}
                    lang={lang}
                    onToast={addToast}
                  />
                )}
                {activeTab === 'reports' && (
                  <ReportsView
                    store={store}
                    sales={activeBranchSnapshot.sales}
                    purchases={liveActivePurchases}
                    cashbox={activeBranchSnapshot.cashbox}
                    payments={activeBranchSnapshot.payments}
                    products={activeBranchSnapshot.products}
                    lang={lang}
                    onOpenVoucher={(s) => setActiveVoucher(s)}
                    onToast={addToast}
                  />
                )}
              </>
            )}
          </Suspense>
        </main>

        <AppFooter className="pb-4 lg:pb-3" />
      </div>

      {/* Modals */}
      {activeVoucher && (() => {
        const matchedCustomer =
          'customerId' in activeVoucher
            ? activeBranchSnapshot.customers.find((c) => c.id === activeVoucher.customerId)
            : undefined;
        const custIdentity = matchedCustomer
          ? resolveCustomerIdentity(store.id, matchedCustomer, activeBranchSnapshot.customers)
          : null;
        const enrichedVoucher: PrintableVoucher = {
          ...activeVoucher,
          customerName: matchedCustomer?.name || activeVoucher.customerName,
          customerPhone: matchedCustomer?.phone || activeVoucher.customerPhone,
          customerAddress: matchedCustomer?.address || activeVoucher.customerAddress,
          customerSerialNo: custIdentity?.serialNo || activeVoucher.customerSerialNo,
        };
        return (
          <Suspense fallback={null}>
            <VoucherModal
              voucher={enrichedVoucher}
              store={store}
              lang={lang}
              onClose={() => setActiveVoucher(null)}
              onToast={(msg) => addToast(msg)}
            />
          </Suspense>
        );
      })()}

      {showSettings && (
        <Suspense fallback={null}>
          <StoreSettingsModal
            store={store}
            allStores={stores}
            branches={branches}
            approvalRequests={ownerApprovalRequests}
            userRole={currentRole}
            pendingUpdateVersion={pendingAppUpdateVersion}
            lang={lang}
            onOpenStaffManage={
              currentRole === 'owner'
                ? () => {
                    setShowSettings(false);
                    handleNavClick('staff');
                  }
                : undefined
            }
            onClose={() => setShowSettings(false)}
            onToast={addToast}
          />
        </Suspense>
      )}

      {/* First-Time Install / First-Login Owner Private PIN Setup Modal */}
      {needsFirstPinSetup && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveInitialOwnerPin}
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {lang === 'bn' ? 'মালিকের ব্যক্তিগত পিন সেট করুন' : 'Set Owner Private PIN'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'bn'
                      ? 'লাভ-ক্ষতি দেখা এবং যেকোনো তথ্য ডিলিট করতে এই প্রাইভেট পিন প্রয়োজন হবে।'
                      : 'Required to view Owner P&L and confirm any deletions.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'নতুন ৪ সংখ্যার পিন (যেমন নিজের পছন্দের ৪ ডিজিট) *' : 'New 4-Digit Private PIN *'}
                </label>
                <div className="relative">
                  <input
                    type={showSetupPin ? 'text' : 'password'}
                    inputMode="numeric"
                    required
                    minLength={4}
                    maxLength={12}
                    autoFocus
                    value={setupPin}
                    onChange={(e) => setSetupPin(bnToEnDigits(e.target.value))}
                    placeholder="••••"
                    className="w-full min-h-[44px] pl-3.5 pr-10 rounded-xl border border-slate-200 text-base font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSetupPin((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                    aria-label={showSetupPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showSetupPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'পিন নিশ্চিত করুন *' : 'Confirm Private PIN *'}
                </label>
                <input
                  type={showSetupPin ? 'text' : 'password'}
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={12}
                  value={setupPinConfirm}
                  onChange={(e) => setSetupPinConfirm(bnToEnDigits(e.target.value))}
                  placeholder="••••"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-base font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="submit"
                disabled={savingSetupPin}
                className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs font-bold"
              >
                {savingSetupPin
                  ? lang === 'bn'
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : lang === 'bn'
                  ? 'পিন সেভ করুন'
                  : 'Save Private PIN'}
              </button>
              <button
                type="button"
                onClick={() => setPinSetupDismissed(true)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600"
              >
                {lang === 'bn' ? 'পরে সেটিংস থেকে করব' : 'Later'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* App Exit Confirmation Modal (on Root Back Press) */}
      {showExitConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowExitConfirm(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <img
                src={STORE_BRAND.logoUrl}
                alt={STORE_BRAND.nameBn}
                className="w-11 h-11 rounded-xl object-contain bg-white border border-emerald-200 p-0.5 shrink-0"
              />
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {lang === 'bn' ? 'আপনি কি অ্যাপটি বন্ধ করতে চান?' : 'Do you want to exit the app?'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lang === 'bn'
                    ? 'হ্যাঁ চাপলে অ্যাপ থেকে বের হয়ে যাবেন।'
                    : 'Tap Yes to close or exit the app.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="min-h-[42px] rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700"
              >
                {lang === 'bn' ? 'না' : 'No'}
              </button>
              <button
                type="button"
                onClick={() => {
                  allowingExitRef.current = true;
                  setShowExitConfirm(false);
                  setAppExited(true);
                  try {
                    window.close();
                    if (window.history.length > 2) {
                      window.history.go(-2);
                    }
                  } catch {
                    // Fallback UI handles browsers/iFrames that block programmatic tab close
                  }
                }}
                className="min-h-[42px] rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
              >
                {lang === 'bn' ? 'হ্যাঁ' : 'Yes'}
              </button>
            </div>
          </div>
        </div>
      )}

      <AppUpdateManager lang={lang} onUpdateAvailableChange={setPendingAppUpdateVersion} />
      <OfflineIndicator lang={lang} />

      {/* Toasts (positioned below multi-row sticky header so never overlapping) */}
      <div className="fixed bottom-4 sm:bottom-auto sm:top-32 right-3 sm:right-4 left-3 sm:left-auto z-50 flex flex-col gap-2 pointer-events-none sm:max-w-xs w-auto">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-xs font-semibold text-white ${
              toast.type === 'error' ? 'bg-red-600' : toast.type === 'warning' ? 'bg-amber-600' : 'bg-slate-900'
            }`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}
