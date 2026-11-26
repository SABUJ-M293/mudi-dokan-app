import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  BarChart3,
  Building2,
  Home,
  Lock,
  LogOut,
  Package,
  QrCode,
  Settings,
  ShoppingCart,
  StickyNote,
  Store,
  Truck,
  Users,
  UserCog,
  Wallet,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  signInWithPopup,
  signOut,
  testFirestoreConnection,
} from './firebase';
import { ensureMultiBranchSeeded } from './data/seedStore';
import {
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
  UserRole,
} from './types';
import { TEXT } from './i18n';
import { AuthScreen } from './components/AuthScreen';
import { CustomerPortalView } from './components/CustomerPortalView';
import { DashboardView } from './components/DashboardView';
import { MultiBranchOverview } from './components/MultiBranchOverview';
import { PosView } from './components/PosView';
import { CustomersView } from './components/CustomersView';
import { CashboxView } from './components/CashboxView';
import { InventoryView } from './components/InventoryView';
import { PurchasesView } from './components/PurchasesView';
import { NotesView } from './components/NotesView';
import { QrAndSyncView } from './components/QrAndSyncView';
import { OwnerCapitalView } from './components/OwnerCapitalView';
import { StaffAndBranchesView } from './components/StaffAndBranchesView';
import { ReportsView } from './components/ReportsView';
import { PrintableVoucher, VoucherModal } from './components/VoucherModal';
import { StoreSettingsModal } from './components/StoreSettingsModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallBanner';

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
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [branchDataMap, setBranchDataMap] = useState<Record<string, BranchSnapshot>>({});
  const [selectedStoreId, setSelectedStoreId] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');

  const [activeVoucher, setActiveVoucher] = useState<PrintableVoucher | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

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

  const runSeedForUser = async (targetUser: User) => {
    setSeeding(true);
    setSeedError(null);
    try {
      await ensureMultiBranchSeeded(targetUser.uid, targetUser.email || '');
    } catch (err) {
      console.error(err);
      setSeedError(err instanceof Error ? err.message : 'Database initialization failed');
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await runSeedForUser(nextUser);
      } else {
        setStores([]);
        setBranchDataMap({});
        setSeedError(null);
      }
    });
    return () => unsub();
  }, []);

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
        if (typeof s.branchNumber === 'number' && s.branchNumber >= 1) {
          mergedMap.set(s.id, s);
        }
      });
      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => (a.branchNumber || 1) - (b.branchNumber || 1)
      );
      setStores(sorted);
    };

    const unsubOwned = onSnapshot(
      query(collection(db, 'stores'), where('ownerUid', '==', uid)),
      (snap) => {
        ownedList = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoreConfig, 'id'>) }));
        mergeAndSet();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'stores/owned')
    );

    const unsubStaff = emailLower
      ? onSnapshot(
          query(collection(db, 'stores'), where('authorizedEmails', 'array-contains', emailLower)),
          (snap) => {
            staffList = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoreConfig, 'id'>) }));
            mergeAndSet();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'stores/staff')
        )
      : () => {};

    return () => {
      unsubOwned();
      unsubStaff();
    };
  }, [authReady, user]);

  // Determine user's highest role for each store and overall
  const userEmailLower = (user?.email || '').trim().toLowerCase();
  const isOwnerAny = useMemo(
    () => Boolean(user && stores.some((s) => s.ownerUid === user.uid)),
    [stores, user]
  );

  // Subscribe to subcollections for each accessible store based on role
  const storeIdsKey = stores.map((s) => `${s.id}:${s.ownerUid}:${(s.managerEmails || []).length}`).join('|');

  useEffect(() => {
    if (!authReady || !user || stores.length === 0) return;

    const unsubs: (() => void)[] = [];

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
      const isStoreOwner = st.ownerUid === user.uid;
      const isStoreManager = (st.managerEmails || []).includes(userEmailLower);

      const patchBranch = (updater: (curr: BranchSnapshot) => BranchSnapshot) => {
        setBranchDataMap((prev) => {
          const curr = prev[storeId] || emptySnapshot(st);
          return { ...prev, [storeId]: updater(curr) };
        });
      };

      const watchCol = <T extends { id: string }>(
        colName: string,
        fieldName: 'authorizedEmails' | 'managerEmails' | 'ownerUid',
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
              patchBranch((curr) => apply(curr, list));
            },
            (err) => handleFirestoreError(err, OperationType.LIST, `stores/${storeId}/${colName}`)
          )
        );
      };

      // Shared branch collections (Owner + Manager + Salesman)
      const listField = isStoreOwner ? 'ownerUid' : 'authorizedEmails';
      const listVal = isStoreOwner ? user.uid : userEmailLower;

      watchCol<StaffMember>('staff', listField, listVal, (c, staff) => ({ ...c, staff }));
      watchCol<Product>('products', listField, listVal, (c, products) => ({ ...c, products }));
      watchCol<Customer>('customers', listField, listVal, (c, customers) => ({ ...c, customers }));
      watchCol<CustomerPayment>('customerPayments', listField, listVal, (c, payments) => ({ ...c, payments }));
      watchCol<Sale>('sales', listField, listVal, (c, sales) => ({ ...c, sales }));
      watchCol<CashboxEntry>('cashbox', listField, listVal, (c, cashbox) => ({ ...c, cashbox }));
      watchCol<BusinessNote>('notes', listField, listVal, (c, notes) => ({ ...c, notes }));

      // Manager + Owner only collections
      if (isStoreOwner || isStoreManager) {
        const mgrField = isStoreOwner ? 'ownerUid' : 'managerEmails';
        watchCol<Supplier>('suppliers', mgrField, listVal, (c, suppliers) => ({ ...c, suppliers }));
        watchCol<Purchase>('purchases', mgrField, listVal, (c, purchases) => ({ ...c, purchases }));
      }

      // Strictly Owner-only collections
      if (isStoreOwner) {
        unsubs.push(
          onSnapshot(
            doc(db, 'stores', storeId, 'ownerFinance', 'summary'),
            (snap) => {
              if (snap.exists()) {
                patchBranch((c) => ({ ...c, ownerFinance: snap.data() as OwnerFinance }));
              }
            },
            (err) => handleFirestoreError(err, OperationType.GET, `stores/${storeId}/ownerFinance/summary`)
          )
        );
        watchCol<CapitalLog>('capitalLogs', 'ownerUid', user.uid, (c, capitalLogs) => ({ ...c, capitalLogs }));
      }
    });

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, userEmailLower, storeIdsKey]);

  // Keep selectedStoreId coherent with user role
  useEffect(() => {
    if (stores.length === 0) return;
    if (!isOwnerAny) {
      if (selectedStoreId === 'ALL' || !stores.some((s) => s.id === selectedStoreId)) {
        setSelectedStoreId(stores[0].id);
      }
    } else if (selectedStoreId !== 'ALL' && !stores.some((s) => s.id === selectedStoreId)) {
      setSelectedStoreId('ALL');
    }
  }, [stores, isOwnerAny, selectedStoreId]);

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setStores([]);
    setBranchDataMap({});
    setSelectedStoreId('ALL');
    setActiveTab('dashboard');
  };

  if (portalShopId) {
    return (
      <CustomerPortalView
        shopId={portalShopId}
        lang={lang}
        onSetLang={handleSetLang}
        onExitPortal={() => {
          setPortalShopId(null);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-sm font-semibold text-slate-600">
          {lang === 'bn' ? 'অ্যাপ চালু হচ্ছে...' : 'Initializing...'}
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
          onGoogleLogin={handleGoogleLogin}
          onOpenCustomerPortal={(shopId) => setPortalShopId(shopId)}
          loading={authLoading}
          errorMsg={authError}
        />
        <OfflineIndicator lang={lang} />
      </>
    );
  }

  if (seeding || stores.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3 max-w-sm w-full">
          {seedError && !seeding ? (
            <>
              <div className="text-sm font-bold text-red-600">
                {lang === 'bn' ? 'দোকান ডাটাবেস লোড করতে সমস্যা হয়েছে' : 'Unable to load store database'}
              </div>
              <div className="text-xs text-slate-500 break-words">
                {lang === 'bn'
                  ? 'অনুগ্রহ করে আবার চেষ্টা করুন বা লগআউট করে পুনরায় লগইন করুন।'
                  : 'Please retry or sign out and sign in again.'}
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  onClick={() => runSeedForUser(user)}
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
          ) : (
            <>
              <div className="text-sm font-bold text-slate-900">
                {lang === 'bn' ? 'আপনার দোকানসমূহ লোড হচ্ছে...' : 'Loading your branches...'}
              </div>
              <div className="text-xs text-slate-500">
                {lang === 'bn' ? 'রিয়েল-টাইম ক্লাউড ডাটাবেস সিঙ্ক হচ্ছে' : 'Syncing real-time multi-branch database'}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const branches: BranchSnapshot[] = stores.map((s) => branchDataMap[s.id] || emptySnapshot(s));
  const activeBranchSnapshot: BranchSnapshot =
    (selectedStoreId !== 'ALL' ? branches.find((b) => b.store.id === selectedStoreId) : null) || branches[0];
  const store = activeBranchSnapshot.store;

  const currentRole: UserRole =
    store.ownerUid === user.uid
      ? 'owner'
      : (store.managerEmails || []).includes(userEmailLower)
      ? 'manager'
      : 'salesman';

  const t = TEXT[lang];
  const allNavItems: { id: TabId; label: string; icon: React.ReactNode; roles: UserRole[] }[] = [
    { id: 'dashboard', label: t.navDashboard, icon: <Home className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'pos', label: t.navPos, icon: <ShoppingCart className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'customers', label: t.navCustomers, icon: <Users className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'cashbox', label: t.navCashbox, icon: <Wallet className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'inventory', label: t.navInventory, icon: <Package className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'purchases', label: t.navPurchases, icon: <Truck className="w-4 h-4" />, roles: ['owner', 'manager'] },
    { id: 'notes', label: t.navNotes, icon: <StickyNote className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
    { id: 'staff', label: t.navStaff, icon: <UserCog className="w-4 h-4" />, roles: ['owner'] },
    { id: 'qr', label: t.navQr, icon: <QrCode className="w-4 h-4" />, roles: ['owner', 'manager'] },
    { id: 'owner', label: t.navOwner, icon: <Lock className="w-4 h-4" />, roles: ['owner'] },
    { id: 'reports', label: t.navReports, icon: <BarChart3 className="w-4 h-4" />, roles: ['owner', 'manager', 'salesman'] },
  ];

  const navItems = allNavItems.filter((item) => item.roles.includes(currentRole));

  const mobileTabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: t.navDashboard, icon: <Home className="w-5 h-5" /> },
    { id: 'pos', label: lang === 'bn' ? 'বিক্রি' : 'POS', icon: <ShoppingCart className="w-5 h-5" /> },
    { id: 'customers', label: lang === 'bn' ? 'বাকি' : 'Due', icon: <Users className="w-5 h-5" /> },
    ...(currentRole === 'owner'
      ? [{ id: 'staff' as TabId, label: lang === 'bn' ? 'শাখা/স্টাফ' : 'Staff', icon: <UserCog className="w-5 h-5" /> }]
      : [{ id: 'cashbox' as TabId, label: lang === 'bn' ? 'ক্যাশ' : 'Cash', icon: <Wallet className="w-5 h-5" /> }]),
    { id: 'reports', label: lang === 'bn' ? 'রিপোর্ট' : 'Reports', icon: <BarChart3 className="w-5 h-5" /> },
  ];

  const handleNavClick = (tabId: TabId) => {
    setActiveTab(tabId);
    // If Owner is in Consolidated "ALL" mode and switches to an operational tab (POS, Purchases, etc.), focus Branch 1 cleanly
    if (selectedStoreId === 'ALL' && tabId !== 'dashboard' && tabId !== 'staff') {
      setSelectedStoreId(branches[0].store.id);
    }
  };

  const roleBadgeLabel =
    currentRole === 'owner'
      ? lang === 'bn'
        ? 'মালিক (সব শাখা)'
        : 'Owner'
      : currentRole === 'manager'
      ? lang === 'bn'
        ? 'শাখা ম্যানেজার'
        : 'Manager'
      : lang === 'bn'
      ? 'সেলসম্যান'
      : 'Salesman';

  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
          <button
            onClick={() => (currentRole === 'owner' ? setShowSettings(true) : undefined)}
            className="flex items-center gap-2.5 text-left min-w-0 group"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate group-hover:text-emerald-700">
                {selectedStoreId === 'ALL'
                  ? lang === 'bn'
                    ? 'মোস্তফা মুদি স্টোর (সব শাখা)'
                    : 'Mostofa Mudi Store (All)'
                  : lang === 'bn'
                  ? store.name
                  : store.nameEn || store.name}
              </div>
              <div className="text-[11px] text-emerald-700 font-semibold truncate">{roleBadgeLabel}</div>
            </div>
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-emerald-700 font-bold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className={active ? 'text-emerald-600' : 'text-slate-400'}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-200 space-y-2">
          <PWAInstallButton lang={lang} />
          {currentRole === 'owner' && selectedStoreId !== 'ALL' && (
            <button
              onClick={() => setShowSettings(true)}
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center justify-between"
            >
              <span>{lang === 'bn' ? 'দোকান সেটিংস ও পিন' : 'Store Settings & PIN'}</span>
              <Settings className="w-4 h-4 text-slate-500" />
            </button>
          )}
          <button
            onClick={handleSignOut}
            className="w-full min-h-[36px] px-3 rounded-xl border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600 flex items-center justify-between"
          >
            <span>{lang === 'bn' ? 'লগআউট' : 'Sign Out'}</span>
            <LogOut className="w-4 h-4" />
          </button>
          <p className="text-[11px] text-slate-500 text-center pt-1">
            App Developed by <span className="font-semibold text-slate-700">SABUJ MAHMUD</span>
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-12 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => (currentRole === 'owner' && selectedStoreId !== 'ALL' ? setShowSettings(true) : undefined)}
              className="lg:hidden w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0"
              aria-label="Store"
            >
              <Store className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm lg:text-lg font-bold text-slate-900 truncate">{currentNav?.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton lang={lang} compact />
            </div>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              <button
                onClick={() => handleSetLang('bn')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md ${
                  lang === 'bn' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                বাংলা
              </button>
              <button
                onClick={() => handleSetLang('en')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md ${
                  lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                EN
              </button>
            </div>
            <button
              onClick={() => handleNavClick('pos')}
              className="hidden sm:inline-flex min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold items-center gap-1.5"
            >
              <span>+ {t.newSale}</span>
            </button>
          </div>
        </header>

        {/* Branch Switcher Bar (Visible to Owner across all 2–3 stores, or info bar for Staff) */}
        <div className="bg-white border-b border-slate-200 px-4 lg:px-8 py-2.5 flex items-center justify-between gap-3 overflow-x-auto">
          {isOwnerAny ? (
            <div className="flex items-center gap-2 min-w-max">
              <button
                onClick={() => {
                  setSelectedStoreId('ALL');
                  setActiveTab('dashboard');
                }}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  selectedStoreId === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? `সকল দোকান (${stores.length})` : `All Stores (${stores.length})`}</span>
              </button>

              {stores.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSelectedStoreId(s.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    selectedStoreId === s.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'bn' ? `শাখা ${s.branchNumber}: ${s.name.split('—')[1] || s.name}` : s.nameEn || s.name}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Store className="w-4 h-4 text-emerald-600" />
              <span>{lang === 'bn' ? store.name : store.nameEn || store.name}</span>
              <span className="text-slate-400">·</span>
              <span className="text-emerald-700 font-bold">{roleBadgeLabel}</span>
            </div>
          )}

          <div className="text-[11px] text-slate-500 hidden md:block whitespace-nowrap">
            {user.email}
          </div>
        </div>

        {/* Workspace View */}
        <main className="flex-1 p-4 lg:p-8 pb-20 lg:pb-10 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && selectedStoreId === 'ALL' && isOwnerAny ? (
            <MultiBranchOverview
              branches={branches}
              ownerUid={user.uid}
              ownerEmail={user.email || ''}
              lang={lang}
              onSelectBranch={(id, nextTab) => {
                setSelectedStoreId(id);
                if (nextTab) setActiveTab(nextTab);
              }}
              onToast={addToast}
            />
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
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
                  store={store}
                  products={activeBranchSnapshot.products}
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
                  lang={lang}
                  onOpenVoucher={(s) => setActiveVoucher(s)}
                  onToast={addToast}
                />
              )}
              {activeTab === 'cashbox' && (
                <CashboxView
                  store={store}
                  cashbox={activeBranchSnapshot.cashbox}
                  sales={activeBranchSnapshot.sales}
                  payments={activeBranchSnapshot.payments}
                  lang={lang}
                  onToast={addToast}
                />
              )}
              {activeTab === 'inventory' && (
                <InventoryView
                  store={store}
                  products={activeBranchSnapshot.products}
                  userRole={currentRole}
                  lang={lang}
                  onToast={addToast}
                />
              )}
              {activeTab === 'purchases' && (currentRole === 'owner' || currentRole === 'manager') && (
                <PurchasesView
                  store={store}
                  suppliers={activeBranchSnapshot.suppliers}
                  purchases={activeBranchSnapshot.purchases}
                  lang={lang}
                  onToast={addToast}
                />
              )}
              {activeTab === 'notes' && (
                <NotesView store={store} notes={activeBranchSnapshot.notes} lang={lang} onToast={addToast} />
              )}
              {activeTab === 'staff' && isOwnerAny && (
                <StaffAndBranchesView
                  branches={branches}
                  ownerEmail={user.email || ''}
                  lang={lang}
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
                  ownerFinance={activeBranchSnapshot.ownerFinance}
                  capitalLogs={activeBranchSnapshot.capitalLogs}
                  products={activeBranchSnapshot.products}
                  sales={activeBranchSnapshot.sales}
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
                  purchases={activeBranchSnapshot.purchases}
                  cashbox={activeBranchSnapshot.cashbox}
                  lang={lang}
                  onOpenVoucher={(s) => setActiveVoucher(s)}
                  onToast={addToast}
                />
              )}
            </>
          )}
        </main>

        <footer className="lg:hidden px-4 pb-20 pt-2 text-center text-xs text-slate-500 space-y-2">
          <div className="flex justify-center">
            <PWAInstallButton lang={lang} compact />
          </div>
          <div>
            App Developed by <span className="font-semibold text-slate-700">SABUJ MAHMUD</span>
          </div>
        </footer>
      </div>

      {/* Mobile Fixed Bottom Nav (54px height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[54px] bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center px-1">
        {mobileTabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNavClick(item.id)}
              className={`flex flex-col items-center justify-center h-full min-w-[44px] ${
                active ? 'text-emerald-600' : 'text-slate-500'
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-semibold mt-0.5 truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {activeVoucher && (
        <VoucherModal
          voucher={activeVoucher}
          store={store}
          lang={lang}
          onClose={() => setActiveVoucher(null)}
          onToast={(msg) => addToast(msg)}
        />
      )}

      {showSettings && currentRole === 'owner' && (
        <StoreSettingsModal
          store={store}
          lang={lang}
          onClose={() => setShowSettings(false)}
          onToast={(msg) => addToast(msg)}
        />
      )}

      <OfflineIndicator lang={lang} />

      {/* Toasts */}
      <div className="fixed top-14 lg:top-20 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-xs w-full">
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
