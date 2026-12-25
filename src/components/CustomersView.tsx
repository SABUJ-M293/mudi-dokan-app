import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  Download,
  Edit2,
  FileText,
  MapPin,
  Minus,
  Plus,
  Printer,
  ScanBarcode,
  Search,
  Share2,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import {
  BusinessNote,
  Customer,
  CustomerPayment,
  Language,
  Product,
  Purchase,
  Sale,
  SaleItem,
  StoreConfig,
  UserRole,
} from '../types';
import { UNITS, formatMoney, formatPhoneForWA, generateDocId, getTodayISO, maskPhone } from '../i18n';
import { renderVoucherCanvasBlob, shareVoucherImageOnWhatsApp } from '../utils/exportUtils';
import {
  BarcodeOrSearchMatch,
  findMatchByBarcode,
  isReadableProductLabel,
  normalizeScannedBarcodeText,
  resolveProductDisplay,
} from '../utils/productMeta';
import { resolveCustomerIdentity, saveCustomerMetaOverride, suggestNextSerialNo } from '../utils/customerMeta';
import {
  formatShortDateLabel,
  formatTimeLabel,
  getTxTimestamp,
  syncSharedCustomerMetaNote,
  syncSharedImageChunks,
} from '../utils/customerArchive';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { CustomerPhotoModal } from './CustomerPhotoModal';
import { PrintableVoucher } from './VoucherModal';
import { StoreMemoHeader } from './StoreMemoHeader';
import { PrinterSelectModal } from './PrinterSelectModal';
import { PinConfirmModal } from './PinConfirmModal';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

interface Props {
  store: StoreConfig;
  customers: Customer[];
  sales: Sale[];
  payments: CustomerPayment[];
  products?: Product[];
  purchases?: Purchase[];
  notes?: BusinessNote[];
  metaSyncTick?: number;
  userRole?: UserRole;
  currentUserEmail?: string;
  externalFilter?: 'all' | 'temp_credit' | 'monthly_credit' | 'overdue';
  filterNonce?: number;
  lang: Language;
  onOpenVoucher: (sale: Sale) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

interface RecordedReceipt {
  customerName: string;
  customerPhone: string;
  initials: string;
  photoUrl?: string;
  previousDue: number;
  dilam: number;
  pelam: number;
  newDue: number;
  date: string;
  note: string;
}

type EditingTxTarget =
  | { kind: 'sale'; sale: Sale }
  | { kind: 'payment'; payment: CustomerPayment };

type EditSaleItemDraft = SaleItem & {
  qtyText: string;
  priceText: string;
  discountText: string;
};

export const CustomersView: React.FC<Props> = ({
  store,
  customers,
  sales,
  payments,
  products = [],
  purchases = [],
  notes = [],
  metaSyncTick = 0,
  userRole = 'owner',
  currentUserEmail = '',
  externalFilter,
  filterNonce = 0,
  lang,
  onOpenVoucher,
  onRegisterBackHandler,
  onToast,
}) => {
  const today = getTodayISO(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'temp_credit' | 'monthly_credit'>(
    externalFilter === 'temp_credit' ? 'temp_credit' : 'monthly_credit'
  );
  const [showOverdueOnly, setShowOverdueOnly] = useState<boolean>(externalFilter === 'overdue');
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [voucherViewMode, setVoucherViewMode] = useState<'combined' | 'single'>('combined');

  useEffect(() => {
    if (externalFilter && filterNonce > 0) {
      setFilter(externalFilter === 'temp_credit' ? 'temp_credit' : 'monthly_credit');
      setShowOverdueOnly(externalFilter === 'overdue');
      setActiveCustomerId(null);
      setSelectedSaleId(null);
    }
  }, [externalFilter, filterNonce]);

  const [reminderCustomer, setReminderCustomer] = useState<Customer | null>(null);
  const [reminderText, setReminderText] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deleteCustomerTarget, setDeleteCustomerTarget] = useState<Customer | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  const [photoModalMode, setPhotoModalMode] = useState<'form' | { customer: Customer; forceCamera?: boolean } | null>(null);
  const [, setMetaVersion] = useState(0);

  useEffect(() => {
    if (metaSyncTick > 0) {
      setMetaVersion((v) => v + 1);
    }
  }, [metaSyncTick]);

  // Add / Edit customer state
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddr, setCAddr] = useState('');
  const [cSerial, setCSerial] = useState('');
  const [cPhoto, setCPhoto] = useState('');
  const [cMode, setCMode] = useState<'cash' | 'temp_credit' | 'monthly_credit'>('monthly_credit');
  const [cDueDate, setCDueDate] = useState(getTodayISO(7));

  // Dual Tally Entry + In-Account বিক্রয় ঝুড়ি State
  const [dilamInput, setDilamInput] = useState('');
  const [pelamInput, setPelamInput] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [noteFocused, setNoteFocused] = useState(false);
  const [entryDate, setEntryDate] = useState(today);
  const [entryMethod, setEntryMethod] = useState(lang === 'bn' ? 'নগদ' : 'Cash');
  const [savingEntry, setSavingEntry] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<RecordedReceipt | null>(null);

  // In-Account POS-style Credit Cart (বিক্রয় ঝুড়ি inside দিলাম/বিক্রি)
  const [creditCart, setCreditCart] = useState<EditSaleItemDraft[]>([]);
  const [cartSearch, setCartSearch] = useState('');
  const [cartSearchFocused, setCartSearchFocused] = useState(false);
  const [showCartScanner, setShowCartScanner] = useState(false);
  const [showCustomCreditAdder, setShowCustomCreditAdder] = useState(false);
  const [customCreditName, setCustomCreditName] = useState('');
  const [customCreditMatchedProdId, setCustomCreditMatchedProdId] = useState('');
  const [customCreditUnit, setCustomCreditUnit] = useState('পিস');
  const [customCreditQty, setCustomCreditQty] = useState('1');
  const [customCreditPrice, setCustomCreditPrice] = useState('');
  const [customCreditDisc, setCustomCreditDisc] = useState('');

  // Edit / Delete Transaction Modal State
  const [editingTx, setEditingTx] = useState<EditingTxTarget | null>(null);
  const [editTxDate, setEditTxDate] = useState('');
  const [editSaleItems, setEditSaleItems] = useState<EditSaleItemDraft[]>([]);
  const [editSalePaid, setEditSalePaid] = useState('');
  const [editPayAmount, setEditPayAmount] = useState('');
  const [editPayMethod, setEditPayMethod] = useState(lang === 'bn' ? 'নগদ' : 'Cash');
  const [editPayNote, setEditPayNote] = useState('');
  const [savingTxEdit, setSavingTxEdit] = useState(false);
  const [pinDeleteTxOpen, setPinDeleteTxOpen] = useState(false);

  // Hidden Voucher / Monthly Report & Date-wise Auto Voucher Modal State
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportTab, setReportTab] = useState<'monthly' | 'datewise'>('datewise');
  const [reportMonth, setReportMonth] = useState<string>(today.slice(0, 7));
  const [reportDate, setReportDate] = useState<string>(today);

  const canModifyTx = userRole === 'owner' || userRole === 'manager';
  const reconciledEmptyIdsRef = useRef<Set<string>>(new Set());
  const inlinePrintRef = useRef<HTMLDivElement>(null);
  const [showInlinePrinterModal, setShowInlinePrinterModal] = useState(false);
  const [syncingCustId, setSyncingCustId] = useState<string | null>(null);

  // Exclude cash customers completely from বাকি খাতা
  const creditCustomers = useMemo(
    () => customers.filter((c) => c.customerType === 'credit'),
    [customers]
  );

  // Compute unified stats for each credit customer so List, Ledger, Summary Cards & Vouchers NEVER diverge
  const customerStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        custSales: Sale[];
        custPayments: CustomerPayment[];
        txPurchased: number;
        txPaid: number;
        txDue: number;
        isEmptyZeroable: boolean;
        effectivePurchased: number;
        effectivePaid: number;
        effectiveDue: number;
        hasMismatch: boolean;
      }
    >();

    creditCustomers.forEach((c) => {
      const custSales = sales.filter((s) => s.customerId === c.id);
      const custPayments = payments.filter((p) => p.customerId === c.id);

      const txPurchased = Number(custSales.reduce((acc, s) => acc + s.total, 0).toFixed(2));
      const txPaid = Number(
        (
          custSales.reduce((acc, s) => acc + s.paid, 0) +
          custPayments.reduce((acc, p) => acc + p.amount, 0)
        ).toFixed(2)
      );
      const txDue = Math.max(0, Number((txPurchased - txPaid).toFixed(2)));
      const isEmptyZeroable = custSales.length === 0 && custPayments.length === 0;

      const effectivePurchased = isEmptyZeroable ? 0 : c.totalPurchased;
      const effectivePaid = isEmptyZeroable ? 0 : c.totalPaid;
      const effectiveDue = isEmptyZeroable ? 0 : c.due;
      const hasMismatch =
        !isEmptyZeroable &&
        (Math.abs(c.due - txDue) > 0.01 ||
          Math.abs(c.totalPurchased - txPurchased) > 0.01 ||
          Math.abs(c.totalPaid - txPaid) > 0.01);

      map.set(c.id, {
        custSales,
        custPayments,
        txPurchased,
        txPaid,
        txDue,
        isEmptyZeroable,
        effectivePurchased,
        effectivePaid,
        effectiveDue,
        hasMismatch,
      });
    });

    return map;
  }, [creditCustomers, sales, payments]);

  // Auto-clean phantom non-zero balances in Firestore when ALL transactions of a customer were deleted
  useEffect(() => {
    const staleEmpty = creditCustomers.filter((c) => {
      const st = customerStatsMap.get(c.id);
      return (
        st?.isEmptyZeroable &&
        (c.totalPurchased !== 0 || c.totalPaid !== 0 || c.due !== 0) &&
        !reconciledEmptyIdsRef.current.has(c.id)
      );
    });
    if (staleEmpty.length === 0) return;

    const batch = writeBatch(db);
    const ts = serverTimestamp();
    staleEmpty.forEach((c) => {
      reconciledEmptyIdsRef.current.add(c.id);
      batch.update(doc(db, 'stores', store.id, 'customers', c.id), {
        totalPurchased: 0,
        totalPaid: 0,
        due: 0,
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', c.id), {
        totalPurchased: 0,
        totalPaid: 0,
        due: 0,
        updatedAt: ts,
      });
    });
    batch.commit().catch((err) => {
      console.warn('Auto-reconcile zero customer balance error:', err);
    });
  }, [creditCustomers, customerStatsMap, store.id]);

  const handleSyncCustomerWithTransactions = async (cust: Customer) => {
    const st = customerStatsMap.get(cust.id);
    if (!st || syncingCustId) return;
    setSyncingCustId(cust.id);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id, 'customers', cust.id), {
      totalPurchased: st.txPurchased,
      totalPaid: st.txPaid,
      due: st.txDue,
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicCustomers', cust.id), {
      totalPurchased: st.txPurchased,
      totalPaid: st.txPaid,
      due: st.txDue,
      updatedAt: ts,
    });
    try {
      await batch.commit();
      onToast(
        lang === 'bn'
          ? 'লেনদেন অনুযায়ী কাস্টমারের হিসাব ঠিক করা হয়েছে!'
          : 'Customer balance synced with transactions!'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/customers/${cust.id}`);
    } finally {
      setSyncingCustId(null);
    }
  };

  const activeCustomer = useMemo(
    () => (activeCustomerId ? creditCustomers.find((c) => c.id === activeCustomerId) || null : null),
    [activeCustomerId, creditCustomers]
  );
  const activeCustomerStats = activeCustomer ? customerStatsMap.get(activeCustomer.id) : undefined;

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (deleteCustomerTarget) {
        setDeleteCustomerTarget(null);
        return true;
      }
      if (showCartScanner) {
        setShowCartScanner(false);
        return true;
      }
      if (photoModalMode) {
        setPhotoModalMode(null);
        return true;
      }
      if (reminderCustomer) {
        setReminderCustomer(null);
        return true;
      }
      if (showAddModal) {
        setShowAddModal(false);
        setEditingCustomer(null);
        return true;
      }
      if (editingTx) {
        setEditingTx(null);
        return true;
      }
      if (showReportModal) {
        setShowReportModal(false);
        return true;
      }
      if (activeCustomerId) {
        setActiveCustomerId(null);
        setLastReceipt(null);
        setCreditCart([]);
        return true;
      }
      return false;
    });
    return () => onRegisterBackHandler(null);
  }, [
    onRegisterBackHandler,
    deleteCustomerTarget,
    showCartScanner,
    photoModalMode,
    reminderCustomer,
    showAddModal,
    editingTx,
    showReportModal,
    activeCustomerId,
  ]);

  const isTempSection = filter === 'temp_credit';
  const sectionCustomers = useMemo(
    () => creditCustomers.filter((c) => (isTempSection ? Boolean(c.isTemporary) : !c.isTemporary)),
    [creditCustomers, isTempSection]
  );

  const sectionTotalDue = sectionCustomers.reduce(
    (acc, c) => acc + (customerStatsMap.get(c.id)?.effectiveDue ?? c.due),
    0
  );
  const sectionTotalPelam = sectionCustomers.reduce(
    (acc, c) => acc + (customerStatsMap.get(c.id)?.effectivePaid ?? c.totalPaid),
    0
  );
  const sectionDueCustCount = sectionCustomers.filter(
    (c) => (customerStatsMap.get(c.id)?.effectiveDue ?? c.due) > 0
  ).length;
  const sectionOverdueCount = sectionCustomers.filter((c) => {
    const dueVal = customerStatsMap.get(c.id)?.effectiveDue ?? c.due;
    return dueVal > 0 && Boolean(c.dueDate && c.dueDate < today);
  }).length;

  // Autocomplete catalog from stock products + unique purchased names
  const noteSuggestions = useMemo(() => {
    const q = entryNote.trim().toLowerCase();
    const list: { key: string; name: string; price?: number; unit?: string; source: 'stock' | 'purchase' }[] = [];
    const seen = new Set<string>();

    products.forEach((p) => {
      const k = p.name.trim().toLowerCase();
      if (!q || k.includes(q)) {
        seen.add(k);
        list.push({ key: p.id, name: p.name, price: p.sellingPrice, unit: p.unit, source: 'stock' });
      }
    });

    purchases.forEach((pur) => {
      String(pur.items || '')
        .split(/[,|\n;]+/)
        .map((s) => s.replace(/\s*\([^)]*\)\s*/g, '').trim())
        .filter((s) => s.length >= 2)
        .forEach((rawName) => {
          const k = rawName.toLowerCase();
          if (!seen.has(k) && (!q || k.includes(q))) {
            seen.add(k);
            list.push({ key: `pur_${k}`, name: rawName, source: 'purchase' });
          }
        });
    });

    return list.slice(0, 8);
  }, [products, purchases, entryNote]);

  // In-Account Credit Cart stock/purchase search matches
  const cartProductMatches = useMemo(() => {
    const q = cartSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        const meta = resolveProductDisplay(store.id, p);
        return (
          !q ||
          p.name.toLowerCase().includes(q) ||
          meta.company.toLowerCase().includes(q) ||
          (meta.barcode && meta.barcode.includes(q))
        );
      })
      .slice(0, 8);
  }, [products, store.id, cartSearch]);

  const cartPurchasedExtra = useMemo(() => {
    const prodNames = new Set(products.map((p) => p.name.trim().toLowerCase()));
    const map = new Map<string, string>();
    purchases.forEach((pur) => {
      String(pur.items || '')
        .split(/[,|\n;]+/)
        .map((s) => s.replace(/\s*\([^)]*\)\s*/g, '').trim())
        .filter((s) => s.length >= 2)
        .forEach((rawName) => {
          const key = rawName.toLowerCase();
          if (!prodNames.has(key) && !map.has(key)) {
            map.set(key, rawName);
          }
        });
    });
    const q = cartSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((name) => !q || name.toLowerCase().includes(q))
      .slice(0, 4);
  }, [purchases, products, cartSearch]);

  const addProductToCreditCart = (p: Product) => {
    if (p.stock <= 0) {
      onToast(lang === 'bn' ? 'স্টক শেষ!' : 'Out of stock!', 'warning');
      return;
    }
    const meta = resolveProductDisplay(store.id, p);
    const unitDisc = Math.max(0, meta.defaultDiscount || 0);
    setCreditCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        const curr = copy[idx];
        const nextQty = Number((curr.qty + 1).toFixed(2));
        if (nextQty > p.stock) {
          onToast(lang === 'bn' ? 'স্টকে এর বেশি নেই' : 'Max stock reached', 'warning');
          return prev;
        }
        const gross = nextQty * curr.price;
        const nextDisc = Math.min(gross, Number(((curr.itemDiscount || 0) + unitDisc).toFixed(2)));
        copy[idx] = {
          ...curr,
          qty: nextQty,
          qtyText: String(nextQty),
          itemDiscount: nextDisc,
          discountText: nextDisc > 0 ? String(nextDisc) : '',
          total: Math.max(0, Number((gross - nextDisc).toFixed(2))),
        };
        return copy;
      }
      const safeDisc = Math.min(p.sellingPrice, unitDisc);
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          unit: p.unit,
          qty: 1,
          qtyText: '1',
          price: p.sellingPrice,
          priceText: p.sellingPrice > 0 ? String(p.sellingPrice) : '',
          purchasePrice: p.purchasePrice,
          itemDiscount: safeDisc,
          discountText: safeDisc > 0 ? String(safeDisc) : '',
          total: Math.max(0, Number((p.sellingPrice - safeDisc).toFixed(2))),
        },
      ];
    });
  };

  const updateCreditCartLine = (idx: number, patch: Partial<EditSaleItemDraft>) => {
    setCreditCart((prev) => {
      const copy = [...prev];
      const merged = { ...copy[idx], ...patch };
      const gross = merged.qty * merged.price;
      const safeDisc = Math.max(0, Math.min(gross, merged.itemDiscount || 0));
      merged.itemDiscount = safeDisc;
      merged.total = Math.max(0, Number((gross - safeDisc).toFixed(2)));
      copy[idx] = merged;
      return copy;
    });
  };

  const stepCreditCartQty = (idx: number, delta: number) => {
    const curr = creditCart[idx];
    if (!curr) return;
    const nextQty = Math.max(1, Number(((curr.qty || 0) + delta).toFixed(2)));
    const prod = products.find((p) => p.id === curr.productId);
    if (prod && delta > 0 && nextQty > prod.stock) {
      onToast(lang === 'bn' ? 'স্টকে এর বেশি নেই' : 'Max stock reached', 'warning');
      return;
    }
    updateCreditCartLine(idx, { qty: nextQty, qtyText: String(nextQty) });
  };

  const addMatchedBarcodeToCreditCart = (matched: BarcodeOrSearchMatch) => {
    if (matched.productId) {
      const p = products.find((item) => item.id === matched.productId);
      if (p) {
        addProductToCreditCart(p);
        setCustomCreditMatchedProdId('');
        setCustomCreditName('');
        setCartSearch('');
        setCartSearchFocused(false);
        if (p.stock > 0) {
          onToast(lang === 'bn' ? `${p.name} বিক্রয় ঝুড়িতে যোগ হয়েছে` : `${p.name} added to cart`);
        }
        return;
      }
    }

    const unitDisc = Math.max(0, matched.defaultDiscount || 0);
    setCreditCart((prev) => {
      const idx = prev.findIndex(
        (i) =>
          i.name.trim().toLowerCase() === matched.name.trim().toLowerCase() &&
          i.price === matched.sellingPrice
      );
      if (idx >= 0) {
        const copy = [...prev];
        const curr = copy[idx];
        const nextQty = Number((curr.qty + 1).toFixed(2));
        const gross = nextQty * curr.price;
        const nextDisc = Math.min(gross, Number(((curr.itemDiscount || 0) + unitDisc).toFixed(2)));
        copy[idx] = {
          ...curr,
          qty: nextQty,
          qtyText: String(nextQty),
          itemDiscount: nextDisc,
          discountText: nextDisc > 0 ? String(nextDisc) : '',
          total: Math.max(0, Number((gross - nextDisc).toFixed(2))),
        };
        return copy;
      }
      const safeDisc = Math.min(matched.sellingPrice, unitDisc);
      return [
        ...prev,
        {
          productId: matched.catalogItem?.id || generateDocId('custom'),
          name: matched.name,
          unit: matched.unit || 'পিস',
          qty: 1,
          qtyText: '1',
          price: matched.sellingPrice,
          priceText: matched.sellingPrice > 0 ? String(matched.sellingPrice) : '',
          purchasePrice: matched.purchasePrice,
          itemDiscount: safeDisc,
          discountText: safeDisc > 0 ? String(safeDisc) : '',
          total: Math.max(0, Number((matched.sellingPrice - safeDisc).toFixed(2))),
        },
      ];
    });
    setCustomCreditMatchedProdId('');
    setCustomCreditName('');
    setCartSearch('');
    setCartSearchFocused(false);
    onToast(lang === 'bn' ? `${matched.name} বিক্রয় ঝুড়িতে যোগ হয়েছে` : `${matched.name} added to cart`);
  };

  const handleCreditCartBarcode = (rawCode: string) => {
    const code = normalizeScannedBarcodeText(rawCode);
    setShowCartScanner(false);
    if (!code) return;
    const matched = findMatchByBarcode(store.id, code, products);
    if (matched) {
      addMatchedBarcodeToCreditCart(matched);
      return;
    }
    setCartSearch(code);
    if (isReadableProductLabel(code)) {
      setCustomCreditMatchedProdId('');
      setCustomCreditName(code);
      setShowCustomCreditAdder(true);
    }
    onToast(
      lang === 'bn' ? `বারকোড (${code}) কেনা/স্টক পণ্যে পাওয়া যায়নি` : `Barcode (${code}) not found`,
      'warning'
    );
  };

  const handleAddCustomCreditCartItem = () => {
    const cleanName = customCreditName.trim();
    const qty = parseFlexNumber(customCreditQty);
    const price = parseFlexNumber(customCreditPrice);
    const disc = Math.max(0, parseFlexNumber(customCreditDisc));
    if (!cleanName || price < 0 || qty <= 0) {
      onToast(lang === 'bn' ? 'সঠিক নাম, পরিমাণ ও দর লিখুন' : 'Enter valid name, qty and price', 'warning');
      return;
    }
    const linked =
      (customCreditMatchedProdId && products.find((p) => p.id === customCreditMatchedProdId)) ||
      products.find((p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()) ||
      null;
    if (linked) {
      const existing = creditCart.find((i) => i.productId === linked.id)?.qty || 0;
      if (existing + qty > linked.stock) {
        onToast(
          lang === 'bn' ? `স্টকে সর্বোচ্চ ${linked.stock} ${linked.unit} আছে` : `Max stock is ${linked.stock}`,
          'warning'
        );
        return;
      }
    }
    const gross = qty * price;
    const safeDisc = Math.min(gross, disc);
    const lineTotal = Math.max(0, Number((gross - safeDisc).toFixed(2)));
    setCreditCart((prev) => [
      ...prev,
      {
        productId: linked ? linked.id : generateDocId('custom'),
        name: linked ? linked.name : cleanName,
        unit: customCreditUnit.trim() || linked?.unit || 'পিস',
        qty,
        qtyText: String(qty),
        price,
        priceText: price > 0 ? String(price) : '',
        purchasePrice: linked ? linked.purchasePrice : price * 0.85,
        itemDiscount: safeDisc,
        discountText: safeDisc > 0 ? String(safeDisc) : '',
        total: lineTotal,
      },
    ]);
    setCustomCreditMatchedProdId('');
    setCustomCreditName('');
    setCustomCreditPrice('');
    setCustomCreditQty('1');
    setCustomCreditDisc('');
    setShowCustomCreditAdder(false);
    onToast(lang === 'bn' ? 'পণ্য ঝুড়িতে যোগ হয়েছে' : 'Item added to cart');
  };

  const creditCartSubtotal = Number(creditCart.reduce((s, i) => s + i.qty * i.price, 0).toFixed(2));
  const creditCartDiscTotal = Number(creditCart.reduce((s, i) => s + (i.itemDiscount || 0), 0).toFixed(2));
  const creditCartNetTotal = Number(creditCart.reduce((s, i) => s + i.total, 0).toFixed(2));

  const openCustomerAccount = (c: Customer, focusField?: 'dilam' | 'pelam') => {
    setActiveCustomerId(c.id);
    setSelectedSaleId(null);
    setVoucherViewMode('combined');
    setShowReportModal(false);
    setReportTab('datewise');
    setReportMonth(today.slice(0, 7));
    setReportDate(today);
    setLastReceipt(null);
    setCreditCart([]);
    setCartSearch('');
    setShowCustomCreditAdder(false);
    setDilamInput('');
    setPelamInput('');
    setEntryNote('');
    setEntryDate(today);
    const effDue = customerStatsMap.get(c.id)?.effectiveDue ?? c.due;
    if (focusField === 'pelam' && effDue > 0) {
      setPelamInput(String(effDue));
    }
  };

  const openAddCustomerModal = () => {
    const initialMode: 'temp_credit' | 'monthly_credit' =
      filter === 'temp_credit' ? 'temp_credit' : 'monthly_credit';
    setEditingCustomer(null);
    setCMode(initialMode);
    setCSerial(suggestNextSerialNo(store.id, initialMode, creditCustomers));
    setCName('');
    setCPhone('');
    setCAddr('');
    setCPhoto('');
    setCDueDate(getTodayISO(7));
    setShowAddModal(true);
  };

  const openEditCustomerModal = (c: Customer) => {
    const ident = resolveCustomerIdentity(store.id, c, creditCustomers);
    setEditingCustomer(c);
    setCMode(c.customerType === 'cash' ? 'cash' : c.isTemporary ? 'temp_credit' : 'monthly_credit');
    setCSerial(ident.serialNo);
    setCName(c.name);
    setCPhone(c.phone);
    setCAddr(c.address || '');
    setCPhoto(ident.photoUrl);
    setCDueDate(c.dueDate || getTodayISO(7));
    setShowAddModal(true);
  };

  const rawQ = search.trim();
  const normDigitsQ = bnToEnDigits(rawQ).replace(/\.$/, '').trim();
  const lowerQ = rawQ.toLowerCase();
  const isPureDigits = /^\d+$/.test(normDigitsQ);
  const hasExactSerialMatch =
    isPureDigits &&
    sectionCustomers.some((x) => {
      const xIdent = resolveCustomerIdentity(store.id, x, creditCustomers);
      return bnToEnDigits(xIdent.serialNo).replace(/\.$/, '') === normDigitsQ;
    });

  const filtered = sectionCustomers.filter((c) => {
    const ident = resolveCustomerIdentity(store.id, c, creditCustomers);
    const normSerial = bnToEnDigits(ident.serialNo).replace(/\.$/, '');
    let matchQ = true;
    if (rawQ) {
      if (isPureDigits) {
        const serialExact = normSerial === normDigitsQ;
        const phoneDigits = bnToEnDigits(c.phone);
        const allowPhoneMatch =
          normDigitsQ.length >= 4 || (normDigitsQ.startsWith('01') && normDigitsQ.length >= 3 && !hasExactSerialMatch);
        matchQ = serialExact || (allowPhoneMatch && phoneDigits.includes(normDigitsQ));
      } else {
        matchQ =
          c.name.toLowerCase().includes(lowerQ) ||
          c.phone.toLowerCase().includes(lowerQ) ||
          (c.address || '').toLowerCase().includes(lowerQ) ||
          normSerial.toLowerCase() === bnToEnDigits(lowerQ).replace(/\.$/, '');
      }
    }
    if (!matchQ) return false;
    if (showOverdueOnly) {
      const dueVal = customerStatsMap.get(c.id)?.effectiveDue ?? c.due;
      return dueVal > 0 && Boolean(c.dueDate && c.dueDate < today);
    }
    return true;
  });

  const handleConfirmDeleteCustomer = async () => {
    if (!deleteCustomerTarget || deletingCustomer) return;
    const target = deleteCustomerTarget;
    setDeletingCustomer(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'stores', store.id, 'customers', target.id));
      batch.delete(doc(db, 'stores', store.id, 'publicCustomers', target.id));
      await batch.commit();
      setDeleteCustomerTarget(null);
      setShowAddModal(false);
      setEditingCustomer(null);
      if (activeCustomerId === target.id) {
        setActiveCustomerId(null);
        setLastReceipt(null);
        setCreditCart([]);
      }
      onToast(
        lang === 'bn'
          ? `"${target.name}" কাস্টমারকে তালিকা থেকে বাদ দেওয়া হয়েছে`
          : `Customer "${target.name}" removed`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/customers/${target.id}`);
    } finally {
      setDeletingCustomer(false);
    }
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const { authorizedEmails: authEmails } = getStoreEmailLists(store);
    const resolvedType: 'cash' | 'credit' = cMode === 'cash' ? 'cash' : 'credit';
    const isTemp = cMode === 'cash' || cMode === 'temp_credit';
    const cleanPhone = bnToEnDigits(cPhone.trim());
    const cleanSerial = bnToEnDigits(cSerial.trim());

    if (editingCustomer) {
      const custId = editingCustomer.id;
      batch.update(doc(db, 'stores', store.id, 'customers', custId), {
        name: cName.trim(),
        phone: cleanPhone,
        address: cAddr.trim(),
        customerType: resolvedType,
        isTemporary: isTemp,
        dueDate: resolvedType === 'credit' ? cDueDate : '',
        ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', custId), {
        name: cName.trim(),
        maskedPhone: maskPhone(cleanPhone),
        customerType: resolvedType,
        dueDate: resolvedType === 'credit' ? cDueDate : '',
        ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
        updatedAt: ts,
      });
      try {
        await batch.commit();
        const savedSerial =
          cleanSerial || resolveCustomerIdentity(store.id, editingCustomer, creditCustomers).serialNo;
        saveCustomerMetaOverride(store.id, custId, {
          serialNo: savedSerial,
          photoUrl: cPhoto,
        });
        void syncSharedCustomerMetaNote(store, custId, { serialNo: savedSerial });
        if (cPhoto && cPhoto.startsWith('data:image/')) {
          void syncSharedImageChunks(store, 'cust', custId, cPhoto);
        } else if (!cPhoto) {
          void syncSharedImageChunks(store, 'cust', custId, '');
        }
        setMetaVersion((v) => v + 1);
        setShowAddModal(false);
        setEditingCustomer(null);
        onToast(lang === 'bn' ? 'কাস্টমারের তথ্য ও ছবি আপডেট হয়েছে' : 'Customer updated');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/customers/${custId}`);
      }
      return;
    }

    const custId = generateDocId('cust');
    batch.set(doc(db, 'stores', store.id, 'customers', custId), {
      ownerUid: store.ownerUid,
      name: cName.trim(),
      phone: cleanPhone,
      address: cAddr.trim(),
      customerType: resolvedType,
      isTemporary: isTemp,
      dueDate: resolvedType === 'credit' ? cDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', store.id, 'publicCustomers', custId), {
      ownerUid: store.ownerUid,
      name: cName.trim(),
      maskedPhone: maskPhone(cleanPhone),
      customerType: resolvedType,
      dueDate: resolvedType === 'credit' ? cDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      portalPublic: Boolean(store.publicPortalEnabled),
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    try {
      await batch.commit();
      const targetBucket =
        resolvedType === 'cash' ? 'cash' : isTemp ? 'temp_credit' : 'monthly_credit';
      const savedSerial = cleanSerial || suggestNextSerialNo(store.id, targetBucket, creditCustomers);
      saveCustomerMetaOverride(store.id, custId, {
        serialNo: savedSerial,
        photoUrl: cPhoto,
      });
      void syncSharedCustomerMetaNote(store, custId, { serialNo: savedSerial });
      if (cPhoto && cPhoto.startsWith('data:image/')) {
        void syncSharedImageChunks(store, 'cust', custId, cPhoto);
      }
      setMetaVersion((v) => v + 1);
      setShowAddModal(false);
      setCName('');
      setCPhone('');
      setCAddr('');
      setCSerial('');
      setCPhoto('');
      onToast(lang === 'bn' ? 'কাস্টমার ক্রমিক নং ও ছবিসহ যুক্ত হয়েছে' : 'Customer added with serial');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${custId}`);
    }
  };

  // Record দিলাম/বিক্রি (with optional বিক্রয় ঝুড়ি stock deduction) and/or পেলাম for activeCustomer
  const handleRecordTallyEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || savingEntry) return;

    if (creditCart.length > 0) {
      if (creditCart.some((i) => i.qty <= 0)) {
        onToast(
          lang === 'bn' ? 'ঝুড়ির প্রতিটি পণ্যের সঠিক পরিমাণ লিখুন' : 'Enter valid quantity for each cart item',
          'warning'
        );
        return;
      }
      for (const item of creditCart) {
        const prod = products.find((p) => p.id === item.productId);
        if (prod && item.qty > prod.stock) {
          onToast(
            lang === 'bn'
              ? `${prod.name}-এর স্টক সর্বোচ্চ ${prod.stock} ${prod.unit}`
              : `${prod.name} max stock is ${prod.stock}`,
            'warning'
          );
          return;
        }
      }
    }

    const hasCartItems = creditCart.length > 0;
    const dilamAmt = hasCartItems ? creditCartNetTotal : Math.max(0, parseFlexNumber(dilamInput));
    const pelamAmt = Math.max(0, parseFlexNumber(pelamInput));
    if (dilamAmt <= 0 && pelamAmt <= 0) {
      onToast(
        lang === 'bn' ? 'অনুগ্রহ করে দিলাম/বিক্রি অথবা পেলাম টাকার পরিমাণ লিখুন' : 'Enter Given/Sale or Received amount',
        'warning'
      );
      return;
    }

    setSavingEntry(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const { authorizedEmails: authEmails } = getStoreEmailLists(store);
    const cleanNote = entryNote.trim();
    const txDate = entryDate || today;

    let newSaleId: string | null = null;
    if (dilamAmt > 0) {
      newSaleId = generateDocId('sale');
      const invoiceNo = `INV-${1001 + sales.length}`;
      const itemsList: SaleItem[] = hasCartItems
        ? creditCart.map(({ qtyText: _q, priceText: _p, discountText: _d, ...rest }) => ({
            ...rest,
            unit: rest.unit.trim() || 'পিস',
          }))
        : [
            {
              productId: 'manual_khata',
              name: cleanNote || (lang === 'bn' ? 'বাকি বিক্রি (খাতা)' : 'Credit Sale'),
              unit: lang === 'bn' ? 'পিস' : 'pcs',
              qty: 1,
              price: dilamAmt,
              purchasePrice: 0,
              itemDiscount: 0,
              total: dilamAmt,
            },
          ];

      const saleSubtotal = hasCartItems ? creditCartSubtotal : dilamAmt;
      const saleDisc = hasCartItems ? creditCartDiscTotal : 0;

      batch.set(doc(db, 'stores', store.id, 'sales', newSaleId), {
        ownerUid: store.ownerUid,
        invoiceNo,
        date: txDate,
        voucherType: 'credit',
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        customerPhone: activeCustomer.phone,
        paymentMethod: 'due',
        mobileInfo: '',
        salesmanName: hasCartItems
          ? lang === 'bn'
            ? 'বাকি ঝুড়ি বিক্রি'
            : 'Credit Cart Sale'
          : lang === 'bn'
          ? 'খাতা এন্ট্রি'
          : 'Khata Entry',
        salesmanEmail: currentUserEmail.toLowerCase() || store.ownerEmail.toLowerCase(),
        items: itemsList,
        subtotal: saleSubtotal,
        itemDiscountTotal: saleDisc,
        extraDiscount: 0,
        discount: saleDisc,
        total: dilamAmt,
        paid: 0,
        due: dilamAmt,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });

      batch.set(doc(db, 'stores', store.id, 'publicVouchers', newSaleId), {
        ownerUid: store.ownerUid,
        invoiceNo,
        date: txDate,
        voucherType: 'credit',
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        paymentMethod: 'due',
        items: itemsList.map((i) => ({
          name: i.name,
          unit: i.unit,
          qty: i.qty,
          price: i.price,
          itemDiscount: i.itemDiscount,
          total: i.total,
        })),
        subtotal: saleSubtotal,
        discount: saleDisc,
        total: dilamAmt,
        paid: 0,
        due: dilamAmt,
        portalPublic: Boolean(store.publicPortalEnabled),
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });

      // Deduct sold item quantities from Firestore stock
      itemsList.forEach((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (prod) {
          const nextStock = Math.max(0, Number((prod.stock - item.qty).toFixed(2)));
          batch.update(doc(db, 'stores', store.id, 'products', prod.id), {
            stock: nextStock,
            updatedAt: ts,
          });
        }
      });
    }

    if (pelamAmt > 0) {
      const paymentId = generateDocId('cp');
      const pType = pelamAmt >= activeCustomer.due + dilamAmt ? 'lump' : 'partial';
      batch.set(doc(db, 'stores', store.id, 'customerPayments', paymentId), {
        ownerUid: store.ownerUid,
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        date: txDate,
        amount: pelamAmt,
        paymentType: pType,
        method: entryMethod.trim().slice(0, 40) || (lang === 'bn' ? 'নগদ' : 'Cash'),
        note: cleanNote,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    const prevStats = customerStatsMap.get(activeCustomer.id);
    const basePurchased = prevStats?.effectivePurchased ?? activeCustomer.totalPurchased;
    const basePaid = prevStats?.effectivePaid ?? activeCustomer.totalPaid;
    const prevDue = prevStats?.effectiveDue ?? activeCustomer.due;
    const nextPurchased = Number((basePurchased + dilamAmt).toFixed(2));
    const nextPaid = Number((basePaid + pelamAmt).toFixed(2));
    const nextDue = Math.max(0, Number((prevDue + dilamAmt - pelamAmt).toFixed(2)));

    batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
      customerType: 'credit',
      totalPurchased: nextPurchased,
      totalPaid: nextPaid,
      due: nextDue,
      ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
      customerType: 'credit',
      totalPurchased: nextPurchased,
      totalPaid: nextPaid,
      due: nextDue,
      ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
      updatedAt: ts,
    });

    try {
      await batch.commit();
      const ident = resolveCustomerIdentity(store.id, activeCustomer, creditCustomers);
      setLastReceipt({
        customerName: activeCustomer.name,
        customerPhone: activeCustomer.phone,
        initials: ident.initials,
        photoUrl: ident.photoUrl,
        previousDue: prevDue,
        dilam: dilamAmt,
        pelam: pelamAmt,
        newDue: nextDue,
        date: txDate,
        note: hasCartItems
          ? creditCart.map((i) => `${i.name} (${i.qty} ${i.unit})`).join(', ')
          : cleanNote,
      });
      if (newSaleId) {
        setSelectedSaleId(newSaleId);
      }
      setCreditCart([]);
      setCartSearch('');
      setDilamInput('');
      setPelamInput('');
      setEntryNote('');
      onToast(lang === 'bn' ? 'লেনদেনটি রেকর্ড ও স্টক হালনাগাদ হয়েছে!' : 'Transaction recorded!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${activeCustomer.id}`);
    } finally {
      setSavingEntry(false);
    }
  };

  const openReminder = (c: Customer) => {
    const storeName = lang === 'bn' ? store.name : store.nameEn || store.name;
    const dDate = c.dueDate || today;
    const msg =
      lang === 'bn'
        ? `আসসালামু আলাইকুম ${c.name}, "${storeName}" থেকে তাগাদা মেসেজ। আপনার বর্তমান বাকি (পাবো) ${formatMoney(c.due)} টাকা (পরিশোধের তারিখ: ${dDate})। অনুগ্রহ করে সুবিধামতো সময়ে পরিশোধ করবেন। ধন্যবাদ!`
        : `Hello ${c.name}, Due reminder (Tagada) from ${storeName}. Your due balance is ${formatMoney(c.due)} (Due Date: ${dDate}). Thank you!`;
    setReminderText(msg);
    setReminderCustomer(c);
  };

  const formatDisplayDate = (isoDate: string) => {
    const monthsBn = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
    ];
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || '');
    if (!m) return isoDate;
    const monthIdx = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    if (lang === 'bn' && monthsBn[monthIdx]) {
      return `${day} ${monthsBn[monthIdx]}, ${m[1]}`;
    }
    return isoDate;
  };

  // Build up-to-date PrintableVoucher object (continuous combined, monthly filtered, date-wise auto, OR specific invoice)
  const buildCustomerVoucher = (
    cust: Customer,
    targetSale?: Sale | null,
    mode: 'combined' | 'single' | 'monthly' | 'datewise' = 'combined',
    filterValue?: string
  ): PrintableVoucher => {
    const ident = resolveCustomerIdentity(store.id, cust, creditCustomers);
    const stats = customerStatsMap.get(cust.id);

    const custSales = [...(stats?.custSales || sales.filter((s) => s.customerId === cust.id))].sort(
      (a, b) => a.date.localeCompare(b.date) || getTxTimestamp(a) - getTxTimestamp(b) || a.invoiceNo.localeCompare(b.invoiceNo)
    );
    const custPayments = [...(stats?.custPayments || payments.filter((p) => p.customerId === cust.id))].sort(
      (a, b) => a.date.localeCompare(b.date) || getTxTimestamp(a) - getTxTimestamp(b)
    );
    const effectiveDue = stats ? stats.effectiveDue : cust.due;

    if (mode === 'single' && targetSale) {
      const targetTs = getTxTimestamp(targetSale);
      const targetTime = formatTimeLabel(targetTs, lang);
      return {
        invoiceNo: targetSale.invoiceNo,
        date: targetSale.date,
        timeStr: targetTime || undefined,
        voucherType: targetSale.voucherType,
        customerName: cust.name,
        customerPhone: cust.phone,
        customerAddress: cust.address || '',
        customerSerialNo: ident.serialNo,
        paymentMethod: targetSale.paymentMethod,
        mobileInfo: targetSale.mobileInfo,
        salesmanName: targetSale.salesmanName,
        items: targetSale.items.map((item) => ({
          ...item,
          name: targetTime
            ? `${item.name} (${formatShortDateLabel(targetSale.date)}, ${targetTime})`
            : `${item.name} (${formatShortDateLabel(targetSale.date)})`,
        })),
        subtotal: targetSale.subtotal,
        discount: targetSale.discount,
        total: targetSale.total,
        paid: targetSale.paid,
        due: targetSale.due,
        totalLedgerDue: effectiveDue,
      };
    }

    if (mode === 'datewise') {
      const targetDate = filterValue || today;
      const daySales = custSales.filter((s) => s.date === targetDate);
      const dayPayments = custPayments.filter((p) => p.date === targetDate);

      const dayItems: PrintableVoucher['items'] = [];
      daySales.forEach((s) => {
        const sTime = formatTimeLabel(getTxTimestamp(s), lang);
        s.items.forEach((item) => {
          dayItems.push({
            ...item,
            name: sTime ? `${item.name} (${sTime})` : item.name,
          });
        });
      });

      const dayPayEntries: PrintableVoucher['paymentEntries'] = [];
      daySales.forEach((s) => {
        if (s.paid > 0) {
          dayPayEntries.push({
            date: formatShortDateLabel(s.date),
            time: formatTimeLabel(getTxTimestamp(s), lang) || undefined,
            method: s.invoiceNo,
            amount: s.paid,
          });
        }
      });
      dayPayments.forEach((p) => {
        dayPayEntries.push({
          date: formatShortDateLabel(p.date),
          time: formatTimeLabel(getTxTimestamp(p), lang) || undefined,
          method: p.method || (lang === 'bn' ? 'নগদ জমা' : 'Cash'),
          amount: p.amount,
        });
      });

      const daySubtotal = Number(daySales.reduce((acc, s) => acc + s.subtotal, 0).toFixed(2));
      const dayDiscount = Number(daySales.reduce((acc, s) => acc + (s.discount || 0), 0).toFixed(2));
      const dayTotal = Number(daySales.reduce((acc, s) => acc + s.total, 0).toFixed(2));
      const dayPaid = Number(
        (daySales.reduce((acc, s) => acc + s.paid, 0) + dayPayments.reduce((acc, p) => acc + p.amount, 0)).toFixed(2)
      );
      const dayDue = Math.max(0, Number((dayTotal - dayPaid).toFixed(2)));

      if (dayItems.length === 0) {
        dayItems.push({
          name:
            dayPaid > 0
              ? lang === 'bn'
                ? `জমা / পরিশোধ (${formatShortDateLabel(targetDate)})`
                : `Payment Received (${formatShortDateLabel(targetDate)})`
              : lang === 'bn'
              ? `এই তারিখে কোনো বাজার হয়নি (${formatShortDateLabel(targetDate)})`
              : `No purchases on ${formatShortDateLabel(targetDate)}`,
          unit: '',
          qty: 1,
          price: 0,
          itemDiscount: 0,
          total: 0,
        });
      }

      return {
        invoiceNo:
          daySales.length === 1
            ? daySales[0].invoiceNo
            : `DAY-${targetDate.replace(/-/g, '')}-${ident.serialNo}`,
        date: targetDate,
        voucherType: 'credit',
        customerName: cust.name,
        customerPhone: cust.phone,
        customerAddress: cust.address || '',
        customerSerialNo: ident.serialNo,
        paymentMethod: 'due',
        items: dayItems,
        subtotal: daySubtotal,
        discount: dayDiscount,
        total: dayTotal,
        paid: dayPaid,
        due: dayDue,
        totalLedgerDue: effectiveDue,
        paymentEntries: dayPayEntries,
      };
    }

    if (mode === 'monthly') {
      const monthKey = filterValue || 'all';
      const monthSales =
        monthKey === 'all' ? custSales : custSales.filter((s) => (s.date || '').startsWith(monthKey));
      const monthPayments =
        monthKey === 'all' ? custPayments : custPayments.filter((p) => (p.date || '').startsWith(monthKey));

      const monthItems: PrintableVoucher['items'] = [];
      monthSales.forEach((s) => {
        const sTime = formatTimeLabel(getTxTimestamp(s), lang);
        const stamp = sTime ? `${formatShortDateLabel(s.date)} · ${sTime}` : formatShortDateLabel(s.date);
        s.items.forEach((item) => {
          monthItems.push({
            ...item,
            name: `${item.name} (${stamp})`,
          });
        });
      });

      const monthPayEntries: PrintableVoucher['paymentEntries'] = [];
      monthSales.forEach((s) => {
        if (s.paid > 0) {
          monthPayEntries.push({
            date: formatShortDateLabel(s.date),
            time: formatTimeLabel(getTxTimestamp(s), lang) || undefined,
            method: s.invoiceNo,
            amount: s.paid,
          });
        }
      });
      monthPayments.forEach((p) => {
        monthPayEntries.push({
          date: formatShortDateLabel(p.date),
          time: formatTimeLabel(getTxTimestamp(p), lang) || undefined,
          method: p.method || (lang === 'bn' ? 'জমা' : 'Paid'),
          amount: p.amount,
        });
      });

      const mSubtotal = Number(monthSales.reduce((acc, s) => acc + s.subtotal, 0).toFixed(2));
      const mDiscount = Number(monthSales.reduce((acc, s) => acc + (s.discount || 0), 0).toFixed(2));
      const mTotal = Number(monthSales.reduce((acc, s) => acc + s.total, 0).toFixed(2));
      const mPaid = Number(
        (monthSales.reduce((acc, s) => acc + s.paid, 0) + monthPayments.reduce((acc, p) => acc + p.amount, 0)).toFixed(2)
      );
      const mDue = Math.max(0, Number((mTotal - mPaid).toFixed(2)));

      if (monthItems.length === 0) {
        monthItems.push({
          name:
            monthPayEntries.length > 0
              ? lang === 'bn'
                ? 'এই মাসে শুধু জমা হয়েছে'
                : 'Payments only this month'
              : lang === 'bn'
              ? 'এই মাসে কোনো বাকি ক্রয় নেই'
              : 'No credit purchases this month',
          unit: '',
          qty: 1,
          price: 0,
          itemDiscount: 0,
          total: 0,
        });
      }

      const lastMSale = monthSales[monthSales.length - 1];
      const lastMPay = monthPayments[monthPayments.length - 1];
      const repDate = lastMSale?.date || lastMPay?.date || today;

      return {
        invoiceNo: monthKey === 'all' ? `ALL-${ident.serialNo}` : `RPT-${monthKey}-${ident.serialNo}`,
        date: repDate,
        voucherType: 'credit',
        customerName: cust.name,
        customerPhone: cust.phone,
        customerAddress: cust.address || '',
        customerSerialNo: ident.serialNo,
        paymentMethod: 'due',
        items: monthItems,
        subtotal: mSubtotal,
        discount: mDiscount,
        total: mTotal,
        paid: mPaid,
        due: mDue,
        totalLedgerDue: effectiveDue,
        paymentEntries: monthPayEntries,
      };
    }

    // Continuous Up-to-Date Combined Voucher (running seamlessly without closing)
    const combinedItems: PrintableVoucher['items'] = [];
    custSales.forEach((s) => {
      const sTs = getTxTimestamp(s);
      const sTime = formatTimeLabel(sTs, lang);
      const stamp = sTime
        ? `${formatShortDateLabel(s.date)} · ${sTime}`
        : formatShortDateLabel(s.date);
      s.items.forEach((item) => {
        combinedItems.push({
          ...item,
          name: `${item.name} (${stamp})`,
        });
      });
    });

    const salesSubtotal = custSales.reduce((acc, s) => acc + s.subtotal, 0);
    const salesDiscount = custSales.reduce((acc, s) => acc + (s.discount || 0), 0);
    const salesTotal = custSales.reduce((acc, s) => acc + s.total, 0);
    const salesPaid = custSales.reduce((acc, s) => acc + s.paid, 0);
    const paymentTotal = custPayments.reduce((acc, p) => acc + p.amount, 0);

    let finalSubtotal = Number(salesSubtotal.toFixed(2));
    let finalTotal = Number(salesTotal.toFixed(2));
    let finalPaid = Number((salesPaid + paymentTotal).toFixed(2));
    const cycleDue = Math.max(0, Number((finalTotal - finalPaid).toFixed(2)));

    const legacyGap = Number((effectiveDue - cycleDue).toFixed(2));
    if (Math.abs(legacyGap) > 0.01) {
      if (legacyGap > 0) {
        combinedItems.unshift({
          name: lang === 'bn' ? 'পূর্বের খাতা জের' : 'Prior Ledger Balance',
          unit: '',
          qty: 1,
          price: legacyGap,
          itemDiscount: 0,
          total: legacyGap,
        });
        finalSubtotal = Number((finalSubtotal + legacyGap).toFixed(2));
        finalTotal = Number((finalTotal + legacyGap).toFixed(2));
      } else {
        finalPaid = Number((finalPaid + Math.abs(legacyGap)).toFixed(2));
      }
    }

    if (combinedItems.length === 0) {
      combinedItems.push({
        name:
          effectiveDue === 0
            ? lang === 'bn'
              ? 'কোনো বাকি নেই (হিসাব ০)'
              : 'No Due (Settled)'
            : lang === 'bn'
            ? 'মোট বাকি স্থিতি'
            : 'Credit Balance',
        unit: '',
        qty: 1,
        price: finalTotal,
        itemDiscount: 0,
        total: finalTotal,
      });
    }

    const paymentEntries: PrintableVoucher['paymentEntries'] = [];
    custSales.forEach((s) => {
      if (s.paid > 0) {
        paymentEntries.push({
          date: formatShortDateLabel(s.date),
          time: formatTimeLabel(getTxTimestamp(s), lang) || undefined,
          method: s.invoiceNo,
          amount: s.paid,
        });
      }
    });
    custPayments.forEach((p) => {
      paymentEntries.push({
        date: formatShortDateLabel(p.date),
        time: formatTimeLabel(getTxTimestamp(p), lang) || undefined,
        method: p.method || (lang === 'bn' ? 'জমা' : 'Paid'),
        amount: p.amount,
      });
    });

    const latestSale = custSales[custSales.length - 1];
    const latestPay = custPayments[custPayments.length - 1];
    const latestSaleTs = latestSale ? getTxTimestamp(latestSale) : 0;
    const latestPayTs = latestPay ? getTxTimestamp(latestPay) : 0;
    const latestDate =
      latestPayTs > latestSaleTs && latestPay
        ? latestPay.date
        : latestSale?.date || latestPay?.date || today;
    const latestTime = formatTimeLabel(Math.max(latestSaleTs, latestPayTs), lang);
    const finalDue = Math.max(0, Number((finalTotal - finalPaid).toFixed(2)));

    return {
      invoiceNo:
        custSales.length === 1
          ? custSales[0].invoiceNo
          : `DUE-${ident.serialNo}`,
      date: latestDate,
      timeStr: latestTime || undefined,
      voucherType: 'credit',
      customerName: cust.name,
      customerPhone: cust.phone,
      customerAddress: cust.address || '',
      customerSerialNo: ident.serialNo,
      paymentMethod: 'due',
      items: combinedItems,
      subtotal: finalSubtotal,
      discount: Number(salesDiscount.toFixed(2)),
      total: finalTotal,
      paid: finalPaid,
      due: finalDue,
      totalLedgerDue: finalDue,
      paymentEntries,
    };
  };

  type LedgerTx = {
    id: string;
    date: string;
    tsMs: number;
    kind: 'sale' | 'payment' | 'opening';
    description: string;
    dilam: number;
    pelam: number;
    saleObj?: Sale;
    paymentObj?: CustomerPayment;
  };

  // Continuous Running Ledger (No Closing/Archive Cutoff — runs seamlessly for years)
  const activeLedgerData = useMemo(() => {
    if (!activeCustomer) {
      return {
        rows: [] as (LedgerTx & { runningBalance: number })[],
        totalDilam: 0,
        totalPelam: 0,
        custSales: [] as Sale[],
        custPayments: [] as CustomerPayment[],
        availableDates: [] as string[],
        availableMonths: [] as string[],
      };
    }

    const custSales = sales
      .filter((s) => s.customerId === activeCustomer.id)
      .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNo.localeCompare(b.invoiceNo));
    const custPayments = payments
      .filter((p) => p.customerId === activeCustomer.id)
      .sort((a, b) => a.date.localeCompare(b.date));

    const allCombined: LedgerTx[] = [];
    custSales.forEach((s) => {
      const desc = s.items.map((i) => `${i.name} (${i.qty} ${i.unit})`).join(', ');
      allCombined.push({
        id: `s-${s.id}`,
        date: s.date,
        tsMs: getTxTimestamp(s),
        kind: 'sale',
        description: `${s.invoiceNo} · ${desc}`,
        dilam: s.total,
        pelam: s.paid,
        saleObj: s,
      });
    });

    custPayments.forEach((p) => {
      allCombined.push({
        id: `p-${p.id}`,
        date: p.date,
        tsMs: getTxTimestamp(p),
        kind: 'payment',
        description: p.note ? `${p.method} · ${p.note}` : `${lang === 'bn' ? 'নগদ / জমা' : 'Payment'} (${p.method})`,
        dilam: 0,
        pelam: p.amount,
        paymentObj: p,
      });
    });

    allCombined.sort((a, b) => a.date.localeCompare(b.date) || a.tsMs - b.tsMs);

    let runningBalance = 0;
    const withBalance = allCombined.map((tx) => {
      runningBalance = Math.max(0, Number((runningBalance + tx.dilam - tx.pelam).toFixed(2)));
      return { ...tx, runningBalance };
    });

    const totalDilam = allCombined.reduce((sum, x) => sum + x.dilam, 0);
    const totalPelamTx = allCombined.reduce((sum, x) => sum + x.pelam, 0);
    const availableDates = Array.from(
      new Set([today, ...allCombined.map((tx) => tx.date).filter(Boolean)])
    ).sort((a, b) => b.localeCompare(a));
    const availableMonths = Array.from(
      new Set([today.slice(0, 7), ...availableDates.map((d) => d.slice(0, 7))])
    ).sort((a, b) => b.localeCompare(a));

    return {
      rows: [...withBalance].reverse(),
      totalDilam,
      totalPelam: totalPelamTx,
      custSales: [...custSales].reverse(),
      custPayments: [...custPayments].reverse(),
      availableDates,
      availableMonths,
    };
  }, [activeCustomer, sales, payments, today, lang]);

  // Open Edit/Delete modal for a ledger row
  const openEditTransactionModal = (row: LedgerTx) => {
    if (row.kind === 'opening') return;
    if (!canModifyTx) {
      onToast(
        lang === 'bn'
          ? 'লেনদেন এডিট বা ডিলিট করতে মালিক বা ম্যানেজার অ্যাকাউন্ট ব্যবহার করুন।'
          : 'Only Owner or Manager can edit or delete transactions.',
        'warning'
      );
      return;
    }
    setPinDeleteTxOpen(false);
    if (row.kind === 'sale' && row.saleObj) {
      setEditingTx({ kind: 'sale', sale: row.saleObj });
      setEditTxDate(row.saleObj.date);
      setEditSaleItems(
        row.saleObj.items.map((i) => ({
          ...i,
          qtyText: String(i.qty),
          priceText: String(i.price),
          discountText: i.itemDiscount ? String(i.itemDiscount) : '',
        }))
      );
      setEditSalePaid(row.saleObj.paid > 0 ? String(row.saleObj.paid) : '');
      setSelectedSaleId(row.saleObj.id);
    } else if (row.kind === 'payment' && row.paymentObj) {
      setEditingTx({ kind: 'payment', payment: row.paymentObj });
      setEditTxDate(row.paymentObj.date);
      setEditPayAmount(String(row.paymentObj.amount));
      setEditPayMethod(row.paymentObj.method || (lang === 'bn' ? 'নগদ' : 'Cash'));
      setEditPayNote(row.paymentObj.note || '');
    }
  };

  const handleSaveEditedTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || !editingTx || savingTxEdit) return;
    setSavingTxEdit(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const { authorizedEmails: authEmails } = getStoreEmailLists(store);

    try {
      if (editingTx.kind === 'sale') {
        const oldSale = editingTx.sale;
        const cleanItems: SaleItem[] = editSaleItems
          .filter((i) => i.name.trim() && i.qty > 0 && i.price >= 0)
          .map(({ qtyText: _q, priceText: _p, discountText: _d, ...rest }) => {
            const gross = rest.qty * rest.price;
            const disc = Math.max(0, Math.min(gross, rest.itemDiscount || 0));
            return {
              ...rest,
              name: rest.name.trim(),
              unit: rest.unit.trim().slice(0, 30) || (lang === 'bn' ? 'পিস' : 'pcs'),
              itemDiscount: disc,
              total: Math.max(0, Number((gross - disc).toFixed(2))),
            };
          });

        if (cleanItems.length === 0) {
          onToast(lang === 'bn' ? 'অন্তত একটি পণ্য ও পরিমাণ (০-এর বেশি) লিখুন' : 'Keep at least one item with valid qty', 'warning');
          setSavingTxEdit(false);
          return;
        }

        const newSubtotal = Number(cleanItems.reduce((s, i) => s + i.qty * i.price, 0).toFixed(2));
        const newItemDiscTotal = Number(cleanItems.reduce((s, i) => s + (i.itemDiscount || 0), 0).toFixed(2));
        const extraDisc = Math.max(0, Math.min(Math.max(0, newSubtotal - newItemDiscTotal), oldSale.extraDiscount || 0));
        const newDiscount = Number((newItemDiscTotal + extraDisc).toFixed(2));
        const newTotal = Math.max(0, Number((newSubtotal - newDiscount).toFixed(2)));
        const newPaid = Math.max(0, Math.min(newTotal, parseFlexNumber(editSalePaid)));
        const newDue = Math.max(0, Number((newTotal - newPaid).toFixed(2)));

        const newSaleId = generateDocId('sale');
        const nextDate = editTxDate || oldSale.date;

        batch.set(doc(db, 'stores', store.id, 'sales', newSaleId), {
          ownerUid: store.ownerUid,
          invoiceNo: oldSale.invoiceNo,
          date: nextDate,
          voucherType: newDue > 0 ? 'credit' : oldSale.voucherType,
          customerId: activeCustomer.id,
          customerName: activeCustomer.name,
          customerPhone: activeCustomer.phone,
          paymentMethod: newDue > 0 ? 'due' : oldSale.paymentMethod || 'cash',
          mobileInfo: oldSale.mobileInfo || '',
          salesmanName: oldSale.salesmanName || '',
          salesmanEmail: oldSale.salesmanEmail || currentUserEmail.toLowerCase(),
          items: cleanItems,
          subtotal: newSubtotal,
          itemDiscountTotal: newItemDiscTotal,
          extraDiscount: extraDisc,
          discount: newDiscount,
          total: newTotal,
          paid: newPaid,
          due: newDue,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });

        batch.set(doc(db, 'stores', store.id, 'publicVouchers', newSaleId), {
          ownerUid: store.ownerUid,
          invoiceNo: oldSale.invoiceNo,
          date: nextDate,
          voucherType: newDue > 0 ? 'credit' : oldSale.voucherType,
          customerId: activeCustomer.id,
          customerName: activeCustomer.name,
          paymentMethod: newDue > 0 ? 'due' : oldSale.paymentMethod || 'cash',
          items: cleanItems.map((i) => ({
            name: i.name,
            unit: i.unit,
            qty: i.qty,
            price: i.price,
            itemDiscount: i.itemDiscount,
            total: i.total,
          })),
          subtotal: newSubtotal,
          discount: newDiscount,
          total: newTotal,
          paid: newPaid,
          due: newDue,
          portalPublic: Boolean(store.publicPortalEnabled),
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });

        batch.delete(doc(db, 'stores', store.id, 'sales', oldSale.id));
        batch.delete(doc(db, 'stores', store.id, 'publicVouchers', oldSale.id));

        const otherSales = sales.filter((s) => s.customerId === activeCustomer.id && s.id !== oldSale.id);
        const custPays = payments.filter((p) => p.customerId === activeCustomer.id);
        const nextPurchased = Number(
          (otherSales.reduce((acc, s) => acc + s.total, 0) + newTotal).toFixed(2)
        );
        const nextPaid = Number(
          (
            otherSales.reduce((acc, s) => acc + s.paid, 0) +
            newPaid +
            custPays.reduce((acc, p) => acc + p.amount, 0)
          ).toFixed(2)
        );
        const nextDue = Math.max(0, Number((nextPurchased - nextPaid).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });

        await batch.commit();
        setSelectedSaleId(newSaleId);
        setEditingTx(null);
        onToast(lang === 'bn' ? 'ভাউচার / লেনদেন আপডেট হয়েছে' : 'Transaction updated');
      } else {
        const oldPay = editingTx.payment;
        const newAmt = Math.max(0.01, parseFlexNumber(editPayAmount));
        const newPayId = generateDocId('cp');
        const nextDate = editTxDate || oldPay.date;

        batch.set(doc(db, 'stores', store.id, 'customerPayments', newPayId), {
          ownerUid: store.ownerUid,
          customerId: activeCustomer.id,
          customerName: activeCustomer.name,
          date: nextDate,
          amount: newAmt,
          paymentType: oldPay.paymentType || 'partial',
          method: editPayMethod.trim().slice(0, 40) || (lang === 'bn' ? 'নগদ' : 'Cash'),
          note: editPayNote.trim(),
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
        batch.delete(doc(db, 'stores', store.id, 'customerPayments', oldPay.id));

        const custSalesAll = sales.filter((s) => s.customerId === activeCustomer.id);
        const otherPays = payments.filter((p) => p.customerId === activeCustomer.id && p.id !== oldPay.id);
        const nextPurchased = Number(custSalesAll.reduce((acc, s) => acc + s.total, 0).toFixed(2));
        const nextPaid = Number(
          (
            custSalesAll.reduce((acc, s) => acc + s.paid, 0) +
            otherPays.reduce((acc, p) => acc + p.amount, 0) +
            newAmt
          ).toFixed(2)
        );
        const nextDue = Math.max(0, Number((nextPurchased - nextPaid).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });

        await batch.commit();
        setEditingTx(null);
        onToast(lang === 'bn' ? 'জমা / পেলাম লেনদেন আপডেট হয়েছে' : 'Payment updated');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${activeCustomer.id}`);
    } finally {
      setSavingTxEdit(false);
    }
  };

  const handleDeleteTransaction = async () => {
    if (!activeCustomer || !editingTx || savingTxEdit) return;
    setSavingTxEdit(true);
    const { authorizedEmails: authEmails } = getStoreEmailLists(store);
    const ts = serverTimestamp();
    const batch = writeBatch(db);

    try {
      if (editingTx.kind === 'sale') {
        const oldSale = editingTx.sale;
        batch.delete(doc(db, 'stores', store.id, 'sales', oldSale.id));
        batch.delete(doc(db, 'stores', store.id, 'publicVouchers', oldSale.id));

        const remainingSales = sales.filter((s) => s.customerId === activeCustomer.id && s.id !== oldSale.id);
        const custPays = payments.filter((p) => p.customerId === activeCustomer.id);
        const nextPurchased = Number(remainingSales.reduce((acc, s) => acc + s.total, 0).toFixed(2));
        const nextPaid = Number(
          (
            remainingSales.reduce((acc, s) => acc + s.paid, 0) +
            custPays.reduce((acc, p) => acc + p.amount, 0)
          ).toFixed(2)
        );
        const nextDue = Math.max(0, Number((nextPurchased - nextPaid).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
      } else {
        const oldPay = editingTx.payment;
        batch.delete(doc(db, 'stores', store.id, 'customerPayments', oldPay.id));

        const custSalesAll = sales.filter((s) => s.customerId === activeCustomer.id);
        const remainingPays = payments.filter((p) => p.customerId === activeCustomer.id && p.id !== oldPay.id);
        const nextPurchased = Number(custSalesAll.reduce((acc, s) => acc + s.total, 0).toFixed(2));
        const nextPaid = Number(
          (
            custSalesAll.reduce((acc, s) => acc + s.paid, 0) +
            remainingPays.reduce((acc, p) => acc + p.amount, 0)
          ).toFixed(2)
        );
        const nextDue = Math.max(0, Number((nextPurchased - nextPaid).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
      }

      await batch.commit();
      setEditingTx(null);
      onToast(lang === 'bn' ? 'লেনদেনটি মুছে ফেলা হয়েছে' : 'Transaction deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/customers/${activeCustomer.id}`);
    } finally {
      setSavingTxEdit(false);
    }
  };

  // Inline Voucher Helpers for Hidden Report / Date-wise Auto Voucher & Mini Temp Voucher
  const activeInlineSale = useMemo(() => {
    if (!activeCustomer) return null;
    if (selectedSaleId) {
      return activeLedgerData.custSales.find((s) => s.id === selectedSaleId) || activeLedgerData.custSales[0] || null;
    }
    return activeLedgerData.custSales[0] || null;
  }, [activeCustomer, selectedSaleId, activeLedgerData.custSales]);

  const inlineVoucher = useMemo(
    () =>
      activeCustomer
        ? buildCustomerVoucher(activeCustomer, activeInlineSale, voucherViewMode)
        : null,
    [activeCustomer, activeInlineSale, voucherViewMode, sales, payments, creditCustomers]
  );

  const reportModalVoucher = useMemo(() => {
    if (!activeCustomer) return null;
    if (reportTab === 'datewise') {
      return buildCustomerVoucher(activeCustomer, null, 'datewise', reportDate || today);
    }
    return buildCustomerVoucher(activeCustomer, null, 'monthly', reportMonth || 'all');
  }, [activeCustomer, reportTab, reportDate, reportMonth, today, sales, payments, creditCustomers]);

  const activePrintVoucher = showReportModal && reportModalVoucher ? reportModalVoucher : inlineVoucher;

  const handleDownloadInlineVoucherPng = async () => {
    const targetV = activePrintVoucher;
    if (!targetV || !activeCustomer) return;
    const blob = await renderVoucherCanvasBlob(
      { ...targetV, totalLedgerDue: targetV.totalLedgerDue ?? targetV.due },
      store,
      lang
    );
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voucher-${targetV.invoiceNo}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'ভাউচার ছবি (PNG) ডাউনলোড হয়েছে' : 'Voucher PNG downloaded');
  };

  const handleShareInlineVoucherWA = async () => {
    const targetV = activePrintVoucher;
    if (!targetV || !activeCustomer) return;
    await shareVoucherImageOnWhatsApp(
      { ...targetV, totalLedgerDue: targetV.totalLedgerDue ?? targetV.due },
      store,
      lang,
      onToast
    );
  };

  const sharedModals = (
    <>
      {/* Tagada Reminder Modal (Auto-generated on single click) */}
      {reminderCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setReminderCustomer(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'তাগাদা মেসেজ পাঠাই' : 'Send Tagada Reminder'}
              </h3>
              <button onClick={() => setReminderCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <div className="p-5 space-y-4">
              <textarea
                rows={5}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-800"
              />
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(reminderText);
                    onToast(lang === 'bn' ? 'তাগাদা মেসেজ কপি হয়েছে' : 'Copied!');
                  }}
                  className="min-h-[42px] px-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'কপি' : 'Copy'}
                </button>
                <a
                  href={`https://wa.me/${formatPhoneForWA(reminderCustomer.phone)}?text=${encodeURIComponent(reminderText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center"
                >
                  WhatsApp
                </a>
                <a
                  href={`sms:${encodeURIComponent(reminderCustomer.phone)}?body=${encodeURIComponent(reminderText)}`}
                  className="min-h-[42px] px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center"
                >
                  SMS
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setShowAddModal(false);
            setEditingCustomer(null);
          }}
        >
          <div
            className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {editingCustomer
                  ? lang === 'bn'
                    ? 'কাস্টমারের তথ্য ও ছবি আপডেট'
                    : 'Update Customer Details'
                  : lang === 'bn'
                  ? 'নতুন কাস্টমার যোগ করুন'
                  : 'Add Customer'}
              </h3>
              <button
                onClick={() => {
                  setShowAddModal(false);
                  setEditingCustomer(null);
                }}
                className="w-8 h-8 rounded-lg hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-3.5 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCMode('monthly_credit');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'monthly_credit', creditCustomers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-xs font-bold ${cMode === 'monthly_credit' ? 'bg-rose-800 border-rose-800 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'মাসিক/স্থায়ী বাকি' : 'Monthly Due'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCMode('temp_credit');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'temp_credit', creditCustomers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-xs font-bold ${cMode === 'temp_credit' ? 'bg-amber-600 border-amber-600 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due'}
                </button>
              </div>

              {/* Photo Capture + Tracking Serial */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-white border border-slate-300 shrink-0 flex items-center justify-center">
                  {cPhoto ? (
                    <img src={cPhoto} alt="Customer" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setPhotoModalMode('form')}
                      className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{cPhoto ? (lang === 'bn' ? 'ছবি বদলান' : 'Retake Photo') : lang === 'bn' ? 'ছবি তুলুন' : 'Take Photo'}</span>
                    </button>
                    {cPhoto && (
                      <button
                        type="button"
                        onClick={() => setCPhoto('')}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        {lang === 'bn' ? 'মুছুন' : 'Remove'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                      {lang === 'bn' ? 'ক্রমিক সিরিয়াল নং:' : 'Serial No:'}
                    </span>
                    <input
                      type="text"
                      value={cSerial}
                      onChange={(e) => setCSerial(e.target.value)}
                      placeholder="1"
                      className="w-24 min-h-[30px] px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'নাম *' : 'Name *'}</label>
                <input type="text" required value={cName} onChange={(e) => setCName(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মোবাইল *' : 'Phone *'}</label>
                <input type="tel" required value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="017XXXXXXXX" className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ঠিকানা (ভাউচারে দেখাবে)' : 'Address (Shown on Voucher)'}</label>
                <input type="text" value={cAddr} onChange={(e) => setCAddr(e.target.value)} placeholder={lang === 'bn' ? 'গ্রাম / মহল্লা / রোড...' : 'Village / Area / Road...'} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              {cMode !== 'cash' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'পরিশোধের তারিখ' : 'Due Date'}</label>
                  <input type="date" value={cDueDate} onChange={(e) => setCDueDate(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                {editingCustomer && canModifyTx ? (
                  <button
                    type="button"
                    disabled={deletingCustomer}
                    onClick={() => setDeleteCustomerTarget(editingCustomer)}
                    className="min-h-[42px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'কাস্টমার বাদ দিন' : 'Delete Customer'}</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddModal(false);
                      setEditingCustomer(null);
                    }}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                    {editingCustomer ? (lang === 'bn' ? 'আপডেট করুন' : 'Update') : lang === 'bn' ? 'সংরক্ষণ' : 'Save'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Capture Modal (Instant Camera on Click) */}
      {photoModalMode && (
        <CustomerPhotoModal
          lang={lang}
          forceCameraOnOpen={photoModalMode === 'form' ? false : Boolean(photoModalMode.forceCamera)}
          customerName={
            photoModalMode === 'form'
              ? cName.trim() || (lang === 'bn' ? 'নতুন কাস্টমার' : 'Customer')
              : photoModalMode.customer.name
          }
          initialPhoto={
            photoModalMode === 'form'
              ? cPhoto
              : resolveCustomerIdentity(store.id, photoModalMode.customer, creditCustomers).photoUrl
          }
          onSave={(photo) => {
            if (photoModalMode === 'form') {
              setCPhoto(photo);
            } else {
              saveCustomerMetaOverride(store.id, photoModalMode.customer.id, { photoUrl: photo });
              void syncSharedImageChunks(store, 'cust', photoModalMode.customer.id, photo || '');
              setMetaVersion((v) => v + 1);
              onToast(
                lang === 'bn'
                  ? `${photoModalMode.customer.name}-এর ছবি সেভ হয়েছে`
                  : `Photo saved for ${photoModalMode.customer.name}`
              );
            }
            setPhotoModalMode(null);
          }}
          onClose={() => setPhotoModalMode(null)}
        />
      )}

      {/* Delete Customer PIN Verification Modal */}
      <PinConfirmModal
        open={Boolean(deleteCustomerTarget)}
        expectedPin={store.ownerPin || ''}
        lang={lang}
        title={lang === 'bn' ? 'কাস্টমার বাদ দেওয়ার যাচাই' : 'Verify Delete Customer'}
        description={
          deleteCustomerTarget
            ? (() => {
                const dueAmt =
                  customerStatsMap.get(deleteCustomerTarget.id)?.effectiveDue ??
                  deleteCustomerTarget.due;
                const dueWarningBn =
                  dueAmt > 0 ? ` (বর্তমান বাকি: ${formatMoney(dueAmt)})` : '';
                const dueWarningEn =
                  dueAmt > 0 ? ` (Current due: ${formatMoney(dueAmt)})` : '';
                return lang === 'bn'
                  ? `"${deleteCustomerTarget.name}"${dueWarningBn} কাস্টমারকে তালিকা থেকে স্থায়ীভাবে বাদ দিতে মালিকের পুঁজি ও লাভের গোপন পিন দিন।`
                  : `Enter Owner Security PIN to permanently remove "${deleteCustomerTarget.name}"${dueWarningEn} from your customer list.`;
              })()
            : ''
        }
        onConfirm={handleConfirmDeleteCustomer}
        onCancel={() => setDeleteCustomerTarget(null)}
      />
    </>
  );

  // =========================================================================
  // CUSTOMER ACCOUNT DETAIL SCREEN
  // =========================================================================
  if (activeCustomer && inlineVoucher) {
    const activeIdent = resolveCustomerIdentity(store.id, activeCustomer, creditCustomers);
    const activeDueAmount = activeCustomerStats?.effectiveDue ?? activeCustomer.due;
    const isTempCustomer = Boolean(activeCustomer.isTemporary);
    const latestSaleItemsPreview = activeLedgerData.custSales[0]?.items || [];

    return (
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Top Header: ONLY Back + Photo + Serial + Name + Phone/Address + Due */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                setActiveCustomerId(null);
                setLastReceipt(null);
              }}
              className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-100 flex items-center justify-center shrink-0 text-slate-700"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setPhotoModalMode({ customer: activeCustomer, forceCamera: true })}
              className="relative w-13 h-13 rounded-full overflow-hidden bg-indigo-700 text-white border-2 border-emerald-200 shrink-0 flex items-center justify-center"
              title={lang === 'bn' ? 'ছবি তুলুন / আপডেট করুন' : 'Take / Update Photo'}
            >
              {activeIdent.photoUrl ? (
                <img src={activeIdent.photoUrl} alt={activeCustomer.name} className="w-full h-full object-cover" />
              ) : (
                <span className="text-base font-extrabold">{activeIdent.initials}</span>
              )}
              <span className="absolute bottom-0 right-0 w-5 h-5 rounded-tl-md bg-slate-900/80 text-white flex items-center justify-center">
                <Camera className="w-3 h-3" />
              </span>
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-rose-800 text-white font-mono text-xs font-bold shrink-0">
                  {activeIdent.serialNo}.
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 break-words">{activeCustomer.name}</h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap text-sm text-slate-600 mt-0.5 tabular-nums">
                <span>{activeCustomer.phone}</span>
                {activeCustomer.address && (
                  <span className="inline-flex items-center gap-1 break-words">
                    · <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{activeCustomer.address}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-xs font-bold text-slate-500">{lang === 'bn' ? 'পাবো' : 'Due'}</div>
            <div className={`text-lg sm:text-2xl font-extrabold tabular-nums ${activeDueAmount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
              {formatMoney(activeDueAmount)}
            </div>
          </div>
        </div>

        {/* Reconciliation alert banner if legacy card totals differ from recorded sales/payments */}
        {activeCustomerStats?.hasMismatch && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-amber-950">
              <div className="font-extrabold">
                {lang === 'bn'
                  ? 'হিসাবের অসামঞ্জস্য পাওয়া গেছে (পূর্বের জের বনাম লেনদেন তালিকা)'
                  : 'Balance mismatch detected between summary card and transactions'}
              </div>
              <div className="text-xs text-amber-900 mt-0.5 tabular-nums">
                {lang === 'bn'
                  ? `রেকর্ডকৃত লেনদেন অনুযায়ী বাকি: ${formatMoney(activeCustomerStats.txDue)} (কার্ডে আছে: ${formatMoney(activeCustomer.due)})`
                  : `Calculated from transactions: ${formatMoney(activeCustomerStats.txDue)} (Card: ${formatMoney(activeCustomer.due)})`}
              </div>
            </div>
            <button
              type="button"
              disabled={syncingCustId === activeCustomer.id}
              onClick={() => handleSyncCustomerWithTransactions(activeCustomer)}
              className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-400 text-white text-sm font-bold whitespace-nowrap shrink-0"
            >
              {syncingCustId === activeCustomer.id
                ? '...'
                : lang === 'bn'
                ? `লেনদেন অনুযায়ী ঠিক করুন (${formatMoney(activeCustomerStats.txDue)})`
                : `Sync to ${formatMoney(activeCustomerStats.txDue)}`}
            </button>
          </div>
        )}

        {/* Compact Top Tally Entry Form: দিলাম & পেলাম at Top -> বিবরণ/তারিখ -> নিশ্চিত করুন -> বিক্রয় ঝুড়ি নিচে */}
        <div className="space-y-4">
          <form onSubmit={handleRecordTallyEntry} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
            {/* Top Slot (Replaced the 2 summary cards): দিলাম (বাকি) & পেলাম (জমা) */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-extrabold text-rose-800 mb-1">
                  ৳ {lang === 'bn' ? 'দিলাম (বাকি)' : 'Given (Credit)'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  readOnly={creditCart.length > 0}
                  value={creditCart.length > 0 ? String(creditCartNetTotal) : dilamInput}
                  onChange={(e) => {
                    if (creditCart.length === 0) {
                      setDilamInput(sanitizeFlexDecimalInput(e.target.value));
                    }
                  }}
                  placeholder={lang === 'bn' ? '০ বা 0' : '0.00'}
                  className={`w-full min-h-[48px] px-3 rounded-xl border-2 border-rose-200 focus:border-rose-500 focus:outline-none text-lg sm:text-xl font-extrabold text-rose-700 tabular-nums ${
                    creditCart.length > 0 ? 'bg-rose-100/70 cursor-not-allowed' : 'bg-rose-50/40'
                  }`}
                />
              </div>
              <div>
                <label className="block text-sm font-extrabold text-emerald-800 mb-1">
                  ৳ {lang === 'bn' ? 'পেলাম (জমা)' : 'Received (Paid)'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pelamInput}
                  onChange={(e) => setPelamInput(sanitizeFlexDecimalInput(e.target.value))}
                  placeholder={lang === 'bn' ? '০ বা 0' : '0.00'}
                  className="w-full min-h-[48px] px-3 rounded-xl border-2 border-emerald-200 focus:border-emerald-500 focus:outline-none text-lg sm:text-xl font-extrabold text-emerald-700 tabular-nums bg-emerald-50/40"
                />
              </div>
            </div>

            {/* Compact বিবরণ + জমার মাধ্যম (if paid > 0) */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className={`relative ${parseFlexNumber(pelamInput) > 0 ? 'sm:col-span-8' : 'sm:col-span-12'}`}>
                <input
                  type="text"
                  value={entryNote}
                  onFocus={() => setNoteFocused(true)}
                  onBlur={() => setTimeout(() => setNoteFocused(false), 180)}
                  onChange={(e) => {
                    setEntryNote(e.target.value);
                    setNoteFocused(true);
                  }}
                  placeholder={lang === 'bn' ? 'বিবরণ লিখুন (যেমন: চাল, তেল বা জমা)...' : 'Description / item note...'}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm sm:text-base"
                />
                {noteFocused && noteSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                    {noteSuggestions.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => {
                          setEntryNote(item.name);
                          if (!dilamInput && item.price && item.price > 0) {
                            setDilamInput(String(item.price));
                          }
                          setNoteFocused(false);
                        }}
                        className="w-full px-3 py-2.5 text-left hover:bg-emerald-50 flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="font-semibold text-slate-900 truncate">{item.name}</span>
                        <span className="text-xs text-slate-500 shrink-0 tabular-nums">
                          {item.source === 'stock' && item.price
                            ? `${formatMoney(item.price)}/${item.unit || 'pcs'}`
                            : lang === 'bn'
                            ? 'ক্রয় তালিকা'
                            : 'Purchased'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {parseFlexNumber(pelamInput) > 0 && (
                <div className="sm:col-span-4">
                  <input
                    type="text"
                    list="cust-methods-list"
                    maxLength={40}
                    value={entryMethod}
                    onChange={(e) => setEntryMethod(e.target.value)}
                    placeholder={lang === 'bn' ? 'মাধ্যম (নগদ/বিকাশ)' : 'Method'}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-sm font-semibold bg-white"
                  />
                </div>
              )}
            </div>

            {/* Compact Date + Camera + Confirm Action Row */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-700 tabular-nums"
              />
              <button
                type="button"
                onClick={() => setPhotoModalMode({ customer: activeCustomer, forceCamera: true })}
                className="min-h-[44px] px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-sm font-bold text-indigo-800 flex items-center gap-1.5 shrink-0"
              >
                <Camera className="w-4 h-4 text-indigo-700" />
                <span>{lang === 'bn' ? 'ছবি' : 'Photo'}</span>
              </button>
              <button
                type="submit"
                disabled={savingEntry}
                className="flex-1 min-w-[140px] min-h-[44px] px-4 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:bg-slate-400 text-white text-base font-extrabold transition-colors"
              >
                {savingEntry ? '...' : lang === 'bn' ? 'নিশ্চিত করুন' : 'Confirm'}
              </button>
            </div>

            {/* বিক্রয় ঝুড়ি Placed BELOW (Short & Clean) */}
            <div className="border border-rose-200 rounded-xl bg-rose-50/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-900">
                  <ShoppingBag className="w-3.5 h-3.5 text-rose-700" />
                  <span>
                    {lang === 'bn' ? `বিক্রয় ঝুড়ি (${creditCart.length})` : `Credit Cart (${creditCart.length})`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowCartScanner(true)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCustomCreditAdder((v) => !v)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'পণ্য যোগ' : 'Add Item'}</span>
                  </button>
                  {creditCart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCreditCart([])}
                      className="text-xs font-semibold text-red-600 hover:underline px-1"
                    >
                      {lang === 'bn' ? 'খালি' : 'Clear'}
                    </button>
                  )}
                </div>
              </div>

              {/* Live Stock Product Autocomplete Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={cartSearch}
                  onFocus={() => setCartSearchFocused(true)}
                  onBlur={() => setTimeout(() => setCartSearchFocused(false), 180)}
                  onChange={(e) => {
                    setCartSearch(e.target.value);
                    setCartSearchFocused(true);
                  }}
                  placeholder={
                    lang === 'bn'
                      ? 'স্টকের পণ্যের নাম লিখুন বা বারকোড স্ক্যান করুন...'
                      : 'Type stock product name to add to cart...'
                  }
                  className="w-full min-h-[38px] pl-8 pr-7 rounded-xl border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                />
                {cartSearch && (
                  <button
                    type="button"
                    onClick={() => setCartSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {cartSearchFocused && (cartProductMatches.length > 0 || cartPurchasedExtra.length > 0 || cartSearch.trim().length > 0) && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-rose-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {cartProductMatches.map((p) => {
                      const meta = resolveProductDisplay(store.id, p);
                      const inCartQty = creditCart.find((c) => c.productId === p.id)?.qty || 0;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={p.stock <= 0}
                          onMouseDown={(ev) => ev.preventDefault()}
                          onClick={() => {
                            addProductToCreditCart(p);
                            setCartSearch('');
                            setCartSearchFocused(false);
                            onToast(
                              lang === 'bn'
                                ? `${p.name} ঝুড়িতে যোগ হয়েছে`
                                : `${p.name} added to cart`
                            );
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-emerald-50/70 disabled:opacity-50 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                              <span className="truncate">{p.name}</span>
                              {inCartQty > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                                  ×{inCartQty}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate tabular-nums">
                              {meta.company} · {lang === 'bn' ? 'স্টক' : 'Stock'}: {p.stock} {p.unit}
                            </div>
                          </div>
                          <span className="text-xs font-extrabold text-emerald-700 shrink-0 tabular-nums">
                            {formatMoney(p.sellingPrice)}/{p.unit}
                          </span>
                        </button>
                      );
                    })}
                    {cartPurchasedExtra.map((itemName) => (
                      <button
                        key={`cc-pur-${itemName}`}
                        type="button"
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => {
                          setCustomCreditMatchedProdId('');
                          setCustomCreditName(itemName);
                          setCustomCreditQty('1');
                          setCustomCreditPrice('');
                          setShowCustomCreditAdder(true);
                          setCartSearch('');
                          setCartSearchFocused(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-indigo-50 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-bold text-indigo-900 truncate">{itemName}</span>
                        <span className="text-[10px] text-indigo-600 font-semibold shrink-0">
                          + {lang === 'bn' ? 'দাম দিয়ে যোগ' : 'Add'}
                        </span>
                      </button>
                    ))}
                    {cartSearch.trim() && (
                      <button
                        type="button"
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => {
                          setCustomCreditMatchedProdId('');
                          setCustomCreditName(cartSearch.trim());
                          setCustomCreditQty('1');
                          setCustomCreditPrice('');
                          setShowCustomCreditAdder(true);
                          setCartSearch('');
                          setCartSearchFocused(false);
                        }}
                        className="w-full px-3 py-2 text-left bg-amber-50/70 hover:bg-amber-100/70 text-xs font-bold text-amber-900 flex items-center justify-between"
                      >
                        <span className="truncate">+ "{cartSearch.trim()}" {lang === 'bn' ? 'হাতে লিখে যোগ' : 'Add custom'}</span>
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Inline Custom Item Drawer inside Credit Cart */}
              {showCustomCreditAdder && (
                <div className="p-2.5 bg-white border border-indigo-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-indigo-900">
                      {lang === 'bn' ? 'পণ্য হাতে লিখে ঝুড়িতে বসান' : 'Add Custom Item'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomCreditAdder(false)}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={customCreditName}
                      onChange={(e) => {
                        setCustomCreditName(e.target.value);
                        setCustomCreditMatchedProdId('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && customCreditName.trim()) {
                          const matched = findMatchByBarcode(store.id, customCreditName.trim(), products);
                          if (matched) {
                            e.preventDefault();
                            addMatchedBarcodeToCreditCart(matched);
                          }
                        }
                      }}
                      placeholder={lang === 'bn' ? 'পণ্যের নাম লিখুন *' : 'Item name *'}
                      className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCartScanner(true)}
                      title={lang === 'bn' ? 'বারকোড স্ক্যান করে ঝুড়িতে বসান' : 'Scan barcode to add to cart'}
                      className="min-h-[34px] px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
                    >
                      <ScanBarcode className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={customCreditQty}
                      onChange={(e) => setCustomCreditQty(sanitizeFlexDecimalInput(e.target.value))}
                      placeholder={lang === 'bn' ? 'পরিমাণ' : 'Qty'}
                      className="min-h-[32px] px-2 rounded-lg border border-slate-200 text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      list="cust-units-list"
                      value={customCreditUnit}
                      onChange={(e) => setCustomCreditUnit(e.target.value)}
                      placeholder={lang === 'bn' ? 'একক' : 'Unit'}
                      className="min-h-[32px] px-2 rounded-lg border border-slate-200 text-xs"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={customCreditPrice}
                      onChange={(e) => setCustomCreditPrice(sanitizeFlexDecimalInput(e.target.value))}
                      placeholder={lang === 'bn' ? 'দর (৳)' : 'Price'}
                      className="min-h-[32px] px-2 rounded-lg border border-slate-200 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomCreditCartItem}
                      className="min-h-[32px] px-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold"
                    >
                      + {lang === 'bn' ? 'বসান' : 'Add'}
                    </button>
                  </div>
                </div>
              )}

              {/* Credit Cart Items List */}
              {creditCart.length > 0 && (
                <div className="bg-white border border-rose-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
                  {creditCart.map((item, idx) => (
                    <div key={`${item.productId}-${idx}`} className="p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {idx + 1}. {item.name}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-extrabold text-rose-700 tabular-nums">
                            {formatMoney(item.total)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setCreditCart((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-600 p-0.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-12 gap-1.5 items-center text-[11px]">
                        <div className="col-span-5 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => stepCreditCartQty(idx, -1)}
                            className="w-6 h-7 rounded border border-slate-200 bg-slate-50 flex items-center justify-center"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={item.qtyText}
                            placeholder=""
                            onChange={(e) => {
                              const raw = sanitizeFlexDecimalInput(e.target.value);
                              updateCreditCartLine(idx, { qtyText: raw, qty: parseFlexNumber(raw) });
                            }}
                            className="w-full min-w-0 min-h-[28px] px-1 text-center rounded border border-slate-200 text-xs font-bold tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => stepCreditCartQty(idx, 1)}
                            className="w-6 h-7 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="text"
                            list="cust-units-list"
                            value={item.unit}
                            onChange={(e) => updateCreditCartLine(idx, { unit: e.target.value })}
                            className="w-full min-h-[28px] px-1 rounded border border-slate-200 text-[11px]"
                          />
                        </div>
                        <div className="col-span-3">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={item.priceText}
                            placeholder="দর"
                            onChange={(e) => {
                              const raw = sanitizeFlexDecimalInput(e.target.value);
                              updateCreditCartLine(idx, { priceText: raw, price: Math.max(0, parseFlexNumber(raw)) });
                            }}
                            className="w-full min-h-[28px] px-1.5 rounded border border-slate-200 text-xs font-semibold tabular-nums"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={item.discountText}
                            placeholder="ছাড়"
                            onChange={(e) => {
                              const raw = sanitizeFlexDecimalInput(e.target.value);
                              updateCreditCartLine(idx, {
                                discountText: raw,
                                itemDiscount: Math.max(0, parseFlexNumber(raw)),
                              });
                            }}
                            className="w-full min-h-[28px] px-1 rounded border border-slate-200 text-xs text-amber-700 tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                  <div className="px-2.5 py-2 bg-rose-50/70 flex items-center justify-between text-xs font-bold text-rose-900">
                    <span>{lang === 'bn' ? 'ঝুড়ির মোট বিক্রি:' : 'Cart Total:'}</span>
                    <span className="tabular-nums">{formatMoney(creditCartNetTotal)}</span>
                  </div>
                </div>
              )}
            </div>
          </form>

          {/* Confirmation Card right after saving */}
          {lastReceipt && (
            <div className="bg-white border-2 border-emerald-300 rounded-2xl p-4 space-y-2.5 shadow-sm">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="text-sm sm:text-base font-extrabold text-slate-900">
                  {lang === 'bn' ? 'লেনদেন রেকর্ড হয়েছে।' : 'Transaction recorded.'}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-3 gap-2 text-xs sm:text-sm">
                <div>
                  <div className="text-slate-500">{lang === 'bn' ? 'দিলাম' : 'Given'}</div>
                  <div className="font-extrabold text-rose-700 tabular-nums">{formatMoney(lastReceipt.dilam)}</div>
                </div>
                <div>
                  <div className="text-slate-500">{lang === 'bn' ? 'পেলাম' : 'Paid'}</div>
                  <div className="font-extrabold text-emerald-700 tabular-nums">{formatMoney(lastReceipt.pelam)}</div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500">{lang === 'bn' ? 'বর্তমান পাবো' : 'Due'}</div>
                  <div className="font-extrabold text-rose-800 tabular-nums">{formatMoney(lastReceipt.newDue)}</div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => openReminder(activeCustomer)}
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'তাগাদা পাঠান' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastReceipt(null)}
                  className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'বন্ধ' : 'Close'}
                </button>
              </div>
            </div>
          )}

          {/* Compact Mini-Voucher Card ONLY for সাময়িক বাকি (Temporary Credit) */}
          {isTempCustomer && (
            <div className="bg-amber-50/70 border border-amber-300 rounded-2xl p-3.5 space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-amber-950">
                  {lang === 'bn' ? 'সাময়িক বাকি ভাউচার (সংক্ষিপ্ত)' : 'Temporary Credit Mini Voucher'}
                </div>
                <span className="text-xs font-bold text-amber-800 tabular-nums">{inlineVoucher.date}</span>
              </div>
              {latestSaleItemsPreview.length > 0 && (
                <div className="text-xs text-slate-700 bg-white/80 rounded-xl p-2 border border-amber-200/80 space-y-1">
                  {latestSaleItemsPreview.slice(0, 3).map((it, i) => (
                    <div key={i} className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">
                        {it.name} ({it.qty} {it.unit})
                      </span>
                      <span className="font-bold tabular-nums shrink-0">{formatMoney(it.total)}</span>
                    </div>
                  ))}
                  {latestSaleItemsPreview.length > 3 && (
                    <div className="text-[11px] text-slate-500">
                      +{latestSaleItemsPreview.length - 3} {lang === 'bn' ? 'টি আরও পণ্য' : 'more items'}
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-bold">
                <span className="text-slate-700">
                  {lang === 'bn' ? 'মোট:' : 'Bill:'} <span className="tabular-nums">{formatMoney(inlineVoucher.total)}</span>
                  {' · '}
                  {lang === 'bn' ? 'জমা:' : 'Paid:'} <span className="text-emerald-700 tabular-nums">{formatMoney(inlineVoucher.paid)}</span>
                </span>
                <span className="text-red-700 font-extrabold tabular-nums">
                  {lang === 'bn' ? 'বাকি:' : 'Due:'} {formatMoney(activeDueAmount)}
                </span>
              </div>
            </div>
          )}

          {/* Continuous Tally Ledger Table */}
          {activeLedgerData.rows.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-xs sm:text-sm font-extrabold text-slate-800">
                      <th className="py-2.5 px-3 text-left">{lang === 'bn' ? 'লেনদেনের বিবরণ' : 'Transaction Details'}</th>
                      <th className="py-2.5 px-3 text-right bg-rose-50/70 w-24 sm:w-28 whitespace-nowrap">{lang === 'bn' ? 'দিলাম' : 'Given'}</th>
                      <th className="py-2.5 px-3 text-right w-24 sm:w-28 whitespace-nowrap">{lang === 'bn' ? 'পেলাম' : 'Received'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeLedgerData.rows.map((row) => (
                      <tr
                        key={row.id}
                        onClick={() => openEditTransactionModal(row)}
                        className="cursor-pointer hover:bg-slate-50 active:bg-slate-100 transition-colors"
                      >
                        <td className="py-3 px-3 align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-900">{formatDisplayDate(row.date)}</span>
                            {formatTimeLabel(row.tsMs, lang) && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold tabular-nums">
                                {formatTimeLabel(row.tsMs, lang)}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                              <Edit2 className="w-3 h-3" />
                              <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                            </span>
                          </div>
                          <div className="text-xs sm:text-sm text-slate-600 mt-1 break-words">{row.description}</div>
                          <span
                            className={`inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                              row.runningBalance > 0
                                ? 'bg-slate-100 text-rose-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {row.runningBalance >= 0
                              ? `${lang === 'bn' ? 'পাবো' : 'Due'} ${formatMoney(row.runningBalance)}`
                              : `${lang === 'bn' ? 'জমা' : 'Adv'} ${formatMoney(Math.abs(row.runningBalance))}`}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right align-middle bg-rose-50/40 font-extrabold text-base text-rose-700 tabular-nums whitespace-nowrap">
                          {row.dilam > 0 ? formatMoney(row.dilam) : ''}
                        </td>
                        <td className="py-3 px-3 text-right align-middle font-extrabold text-base text-emerald-600 tabular-nums whitespace-nowrap">
                          {row.pelam > 0 ? formatMoney(row.pelam) : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t-2 border-slate-200 font-extrabold text-sm sm:text-base">
                      <td className="py-2.5 px-3 text-slate-900">{lang === 'bn' ? 'মোট' : 'Total'}</td>
                      <td className="py-2.5 px-3 text-right bg-rose-50/70 text-rose-700 tabular-nums whitespace-nowrap">
                        {formatMoney(activeLedgerData.totalDilam)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatMoney(activeLedgerData.totalPelam)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Bottom Action Bar: ভাউচার / রিপোর্ট · তাগাদা · এডিট */}
          <div className="grid grid-cols-3 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setReportTab('datewise');
                setReportDate(today);
                setShowReportModal(true);
              }}
              className="min-h-[48px] px-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors shadow-xs"
            >
              <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{lang === 'bn' ? 'ভাউচার / রিপোর্ট' : 'Voucher'}</span>
            </button>
            <button
              type="button"
              onClick={() => openReminder({ ...activeCustomer, due: activeDueAmount })}
              className="min-h-[48px] px-2.5 rounded-2xl border-2 border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'তাগাদা' : 'Tagada'}</span>
            </button>
            <button
              type="button"
              onClick={() => openEditCustomerModal(activeCustomer)}
              className="min-h-[48px] px-2.5 rounded-2xl border-2 border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Edit2 className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
            </button>
          </div>
        </div>

        {/* Hidden Full Voucher / Monthly Report & Date-Wise Auto Voucher Modal */}
        {showReportModal && reportModalVoucher && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setShowReportModal(false)}
          >
            <div
              className="w-full sm:max-w-lg max-h-[94vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 sm:px-5 py-3.5 bg-rose-50/80 border-b border-rose-200 flex items-center justify-between gap-2 shrink-0">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {lang === 'bn' ? 'ভাউচার ও রিপোর্ট' : 'Voucher & Report'} — {activeCustomer.name}
                  </h3>
                  <p className="text-xs text-slate-600 tabular-nums">
                    {lang === 'bn' ? 'সর্বমোট বর্তমান বাকি:' : 'Current Due:'}{' '}
                    <span className="font-extrabold text-rose-700">{formatMoney(activeDueAmount)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="w-9 h-9 rounded-lg hover:bg-rose-100 flex items-center justify-center text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mode Switcher + Filter Controls */}
              <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5 shrink-0">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setReportTab('datewise')}
                    className={`min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors ${
                      reportTab === 'datewise'
                        ? 'bg-indigo-700 border-indigo-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'bn' ? 'তারিখ অনুযায়ী ভাউচার' : 'Date-Wise Voucher'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportTab('monthly')}
                    className={`min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors ${
                      reportTab === 'monthly'
                        ? 'bg-rose-700 border-rose-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'bn' ? 'মাসিক / আপটুডেট রিপোর্ট' : 'Monthly / Up-to-Date'}
                  </button>
                </div>

                {reportTab === 'monthly' ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-700">
                      {lang === 'bn' ? 'মাস নির্বাচন:' : 'Select Month:'}
                    </span>
                    <select
                      value={reportMonth}
                      onChange={(e) => setReportMonth(e.target.value)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900"
                    >
                      <option value="all">{lang === 'bn' ? 'সকল মাসের আপটুডেট হিসাব' : 'All Months (Up-to-Date)'}</option>
                      {activeLedgerData.availableMonths.map((ym) => (
                        <option key={ym} value={ym}>
                          {ym}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-indigo-700 shrink-0" />
                      <span className="text-xs font-bold text-slate-700 whitespace-nowrap">
                        {lang === 'bn' ? 'তারিখ দিন:' : 'Pick Date:'}
                      </span>
                      <input
                        type="date"
                        value={reportDate}
                        onChange={(e) => setReportDate(e.target.value)}
                        className="flex-1 min-h-[38px] px-3 rounded-xl border border-indigo-300 bg-white text-sm font-bold text-slate-900 tabular-nums"
                      />
                    </div>
                    {activeLedgerData.availableDates.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {activeLedgerData.availableDates.slice(0, 8).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setReportDate(d)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap border tabular-nums ${
                              reportDate === d
                                ? 'bg-indigo-700 border-indigo-700 text-white'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-indigo-50'
                            }`}
                          >
                            {formatShortDateLabel(d)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Scrollable Printable Voucher Body */}
              <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
                <div
                  id="voucher-print-area"
                  ref={inlinePrintRef}
                  className="w-full max-w-[350px] mx-auto bg-white border border-slate-300 rounded-xl overflow-hidden text-xs text-slate-900 shadow-xs"
                >
                  <div className={`h-2 w-full ${reportTab === 'datewise' ? 'bg-indigo-600' : 'bg-red-600'}`} />
                  <div className="p-4 space-y-3">
                    <StoreMemoHeader
                      store={store}
                      lang={lang}
                      accentTone="red"
                      compact
                      memoLabel={
                        reportTab === 'datewise'
                          ? lang === 'bn'
                            ? `তারিখ ভাউচার (${formatShortDateLabel(reportDate)})`
                            : `DATE VOUCHER (${reportDate})`
                          : reportMonth === 'all'
                          ? lang === 'bn'
                            ? 'আপটুডেট বাকি হিসাব'
                            : 'UP-TO-DATE CREDIT'
                          : lang === 'bn'
                          ? `মাসিক বাকি রিপোর্ট (${reportMonth})`
                          : `MONTHLY REPORT (${reportMonth})`
                      }
                    />

                    <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div>
                          <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}:</span>{' '}
                          <span className="font-mono font-bold text-slate-900">{reportModalVoucher.invoiceNo}</span>
                        </div>
                        {reportModalVoucher.customerSerialNo && (
                          <div>
                            <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ট্র্যাকিং নং' : 'Serial'}:</span>{' '}
                            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono font-bold text-[11px] text-slate-900">
                              {reportModalVoucher.customerSerialNo}
                            </span>
                          </div>
                        )}
                        <div className="break-words">
                          <span className="font-semibold text-slate-800">{lang === 'bn' ? 'কাস্টমার' : 'Customer'}:</span>{' '}
                          <span className="font-bold text-slate-900">{reportModalVoucher.customerName}</span>
                        </div>
                        {reportModalVoucher.customerPhone && (
                          <div className="tabular-nums">
                            <span className="font-semibold text-slate-800">{lang === 'bn' ? 'মোবাইল' : 'Mobile'}:</span>{' '}
                            {reportModalVoucher.customerPhone}
                          </div>
                        )}
                        {reportModalVoucher.customerAddress && (
                          <div className="break-words">
                            <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ঠিকানা' : 'Address'}:</span>{' '}
                            {reportModalVoucher.customerAddress}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-slate-800">{lang === 'bn' ? 'তারিখ' : 'Date'}:</span> {reportModalVoucher.date}
                        </div>
                        <div>{lang === 'bn' ? 'বাকি (Due)' : 'Due'}</div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse border-t border-b border-dashed border-slate-300 text-[11px]">
                        <thead>
                          <tr className="font-semibold text-slate-700 border-b border-slate-200">
                            <th className="py-1.5 pr-2 text-left">{lang === 'bn' ? 'পণ্য' : 'Item'}</th>
                            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</th>
                            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'দর' : 'Price'}</th>
                            <th className="py-1.5 pl-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'মোট' : 'Total'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reportModalVoucher.items.map((item, idx) => (
                            <tr key={idx}>
                              <td className="py-1.5 pr-2 font-medium text-slate-900 break-words">{item.name}</td>
                              <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">
                                {item.qty} {item.unit}
                              </td>
                              <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(item.price)}</td>
                              <td className="py-1.5 pl-1.5 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(item.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="space-y-1 pt-1 text-xs">
                      <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1">
                        <span>
                          {reportTab === 'datewise'
                            ? reportDate === today
                              ? lang === 'bn'
                                ? 'আজকের মোট বাজার (দিলাম)'
                                : 'Today Total'
                              : lang === 'bn'
                              ? 'এই তারিখের মোট বাজার'
                              : 'Day Total'
                            : lang === 'bn'
                            ? 'মোট বাকি ক্রয় বিল'
                            : 'Total Bill'}
                        </span>
                        <span className="tabular-nums">{formatMoney(reportModalVoucher.total)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>
                          {reportTab === 'datewise'
                            ? reportDate === today
                              ? lang === 'bn'
                                ? 'আজকের জমা (পেলাম)'
                                : 'Today Paid'
                              : lang === 'bn'
                              ? 'এই তারিখে জমা দিলেন'
                              : 'Day Paid'
                            : lang === 'bn'
                            ? 'মোট জমা / পরিশোধ'
                            : 'Paid'}
                        </span>
                        <span className="tabular-nums">{formatMoney(reportModalVoucher.paid)}</span>
                      </div>
                      {reportTab === 'datewise' && (
                        <div className="flex justify-between text-rose-700 font-extrabold">
                          <span>
                            {reportDate === today
                              ? lang === 'bn'
                                ? 'আজকের বাকি'
                                : 'Today Due'
                              : lang === 'bn'
                              ? 'এই তারিখের বাকি'
                              : 'Day Due'}
                          </span>
                          <span className="tabular-nums">{formatMoney(reportModalVoucher.due)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-extrabold text-rose-900 border-t border-dashed border-slate-300 pt-1.5">
                        <span>{lang === 'bn' ? 'সর্বমোট পাওনা (খাতা)' : 'Total Ledger Due'}</span>
                        <span className="tabular-nums">{formatMoney(reportModalVoucher.totalLedgerDue ?? reportModalVoucher.due)}</span>
                      </div>
                      {reportModalVoucher.paymentEntries && reportModalVoucher.paymentEntries.length > 0 && (
                        <div className="mt-1.5 pt-1.5 border-t border-dashed border-slate-200 space-y-0.5 text-[11px] text-slate-600">
                          <div className="font-bold text-slate-700">
                            {lang === 'bn' ? 'জমা / পরিশোধ বিবরণ:' : 'Payment History:'}
                          </div>
                          {reportModalVoucher.paymentEntries.map((pe, idx) => (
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

                    <div className="text-center pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-500">
                      <div>{lang === 'bn' ? 'আমাদের দোকান থেকে কেনাকাটার জন্য ধন্যবাদ!' : 'Thank you for shopping with us!'}</div>
                      <div className="mt-0.5 text-slate-400">App Developed by SABUJ MAHMUD</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setShowInlinePrinterModal(true)}
                    className="min-h-[42px] px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Printer className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'প্রিন্ট' : 'Print'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadInlineVoucherPng}
                    className="min-h-[42px] px-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'ছবি PNG' : 'PNG'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShareInlineVoucherWA}
                    className="min-h-[42px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <PrinterSelectModal
          open={showInlinePrinterModal}
          onClose={() => setShowInlinePrinterModal(false)}
          getSourceElement={() => inlinePrintRef.current}
          title={`${(activePrintVoucher || inlineVoucher).invoiceNo} — ${(activePrintVoucher || inlineVoucher).customerName}`}
          defaultPaperSize="voucher"
          lang={lang}
          onRenderPngBlob={() => renderVoucherCanvasBlob(activePrintVoucher || inlineVoucher, store, lang)}
          onToast={(msg, type) => onToast(msg, type)}
        />

        {showCartScanner && (
          <BarcodeScannerModal
            lang={lang}
            onDetected={handleCreditCartBarcode}
            onClose={() => setShowCartScanner(false)}
          />
        )}

        {sharedModals}

        {/* Edit / Delete Ledger Transaction Modal */}
        {editingTx && (() => {
          const previewSaleTotal =
            editingTx.kind === 'sale'
              ? Number(
                  editSaleItems
                    .reduce((sum, item) => {
                      const gross = (Number(item.qty) || 0) * (Number(item.price) || 0);
                      const disc = Math.max(0, Math.min(gross, Number(item.itemDiscount) || 0));
                      return sum + Math.max(0, gross - disc);
                    }, 0)
                    .toFixed(2)
                )
              : 0;
          const previewSalePaid =
            editingTx.kind === 'sale'
              ? Math.max(0, Math.min(previewSaleTotal, parseFlexNumber(editSalePaid)))
              : 0;
          const previewSaleDue = Math.max(0, Number((previewSaleTotal - previewSalePaid).toFixed(2)));

          return (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => {
                if (!savingTxEdit) setEditingTx(null);
              }}
            >
              <div
                className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {editingTx.kind === 'sale'
                        ? lang === 'bn'
                          ? `লেনদেন / ভাউচার এডিট (${editingTx.sale.invoiceNo})`
                          : `Edit Sale (${editingTx.sale.invoiceNo})`
                        : lang === 'bn'
                        ? 'জমা (পেলাম) লেনদেন এডিট'
                        : 'Edit Payment Entry'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'bn'
                        ? 'তারিখ, পণ্যের পরিমাণ/দর বা টাকার অঙ্ক পরিবর্তন অথবা মুছুন'
                        : 'Modify date, items, amount or delete this transaction'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingTx(null)}
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveEditedTransaction} className="p-5 space-y-4 overflow-y-auto">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'লেনদেনের তারিখ *' : 'Transaction Date *'}
                    </label>
                    <input
                      type="date"
                      required
                      value={editTxDate}
                      onChange={(e) => setEditTxDate(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                    />
                  </div>

                  {editingTx.kind === 'sale' ? (
                    <>
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">
                            {lang === 'bn' ? 'পণ্য ও পরিমাণ তালিকা' : 'Items List'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditSaleItems((prev) => [
                                ...prev,
                                {
                                  productId: 'manual',
                                  name: '',
                                  unit: lang === 'bn' ? 'পিস' : 'pcs',
                                  qty: 1,
                                  qtyText: '1',
                                  price: 0,
                                  priceText: '',
                                  purchasePrice: 0,
                                  itemDiscount: 0,
                                  discountText: '',
                                  total: 0,
                                },
                              ])
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'পণ্য যোগ' : 'Add Item'}</span>
                          </button>
                        </div>

                        <div className="space-y-2">
                          {editSaleItems.map((item, idx) => (
                            <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={item.name}
                                  placeholder={lang === 'bn' ? 'পণ্যের নাম লিখুন' : 'Item name'}
                                  onChange={(e) =>
                                    setEditSaleItems((prev) =>
                                      prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                                    )
                                  }
                                  className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                                />
                                {products.length > 0 && (
                                  <select
                                    value=""
                                    onChange={(e) => {
                                      const picked = products.find((p) => p.id === e.target.value);
                                      if (!picked) return;
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? {
                                                ...row,
                                                productId: picked.id,
                                                name: picked.name,
                                                unit: picked.unit,
                                                price: picked.sellingPrice,
                                                priceText: String(picked.sellingPrice),
                                                purchasePrice: picked.purchasePrice,
                                              }
                                            : row
                                        )
                                      );
                                    }}
                                    className="min-h-[36px] max-w-[110px] px-1.5 rounded-lg border border-slate-200 bg-white text-[11px]"
                                  >
                                    <option value="">{lang === 'bn' ? 'স্টক থেকে' : 'Pick'}</option>
                                    {products.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                {editSaleItems.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setEditSaleItems((prev) => prev.filter((_, i) => i !== idx))}
                                    className="w-8 h-8 rounded-lg hover:bg-red-50 text-red-600 flex items-center justify-center shrink-0"
                                    title={lang === 'bn' ? 'সারি মুছুন' : 'Remove'}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-4 gap-1.5">
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.qtyText}
                                    onChange={(e) => {
                                      const clean = sanitizeFlexDecimalInput(e.target.value);
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, qtyText: clean, qty: parseFlexNumber(clean) } : row
                                        )
                                      );
                                    }}
                                    placeholder={lang === 'bn' ? 'পরিমাণ' : 'Qty'}
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'একক' : 'Unit'}</span>
                                  <input
                                    type="text"
                                    list="cust-units-list"
                                    maxLength={30}
                                    value={item.unit}
                                    onChange={(e) =>
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row))
                                      )
                                    }
                                    className="w-full min-h-[34px] px-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                                  />
                                </div>
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'দর (৳)' : 'Price'}</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.priceText}
                                    onChange={(e) => {
                                      const clean = sanitizeFlexDecimalInput(e.target.value);
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, priceText: clean, price: parseFlexNumber(clean) } : row
                                        )
                                      );
                                    }}
                                    placeholder="0"
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'ছাড় (৳)' : 'Disc'}</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.discountText}
                                    onChange={(e) => {
                                      const clean = sanitizeFlexDecimalInput(e.target.value);
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, discountText: clean, itemDiscount: parseFlexNumber(clean) } : row
                                        )
                                      );
                                    }}
                                    placeholder="0"
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                                  />
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'জমা / পরিশোধ (৳)' : 'Paid Amount'}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={editSalePaid}
                            onChange={(e) => setEditSalePaid(sanitizeFlexDecimalInput(e.target.value))}
                            placeholder="0"
                            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-bold text-emerald-700 tabular-nums"
                          />
                        </div>
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col justify-center">
                          <div className="flex justify-between">
                            <span className="text-slate-500">{lang === 'bn' ? 'নতুন বিল:' : 'New Total:'}</span>
                            <span className="font-bold text-slate-900 tabular-nums">{formatMoney(previewSaleTotal)}</span>
                          </div>
                          <div className="flex justify-between mt-0.5">
                            <span className="text-slate-500">{lang === 'bn' ? 'নতুন বাকি:' : 'New Due:'}</span>
                            <span className="font-bold text-rose-700 tabular-nums">{formatMoney(previewSaleDue)}</span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'জমার পরিমাণ (৳) *' : 'Amount *'}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            required
                            value={editPayAmount}
                            onChange={(e) => setEditPayAmount(sanitizeFlexDecimalInput(e.target.value))}
                            placeholder="0"
                            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-bold text-emerald-700 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'মাধ্যম' : 'Method'}
                          </label>
                          <input
                            type="text"
                            list="cust-methods-list"
                            maxLength={40}
                            value={editPayMethod}
                            onChange={(e) => setEditPayMethod(e.target.value)}
                            placeholder={lang === 'bn' ? 'নগদ / বিকাশ' : 'Cash / bKash'}
                            className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'bn' ? 'বিবরণ / নোট' : 'Note'}
                        </label>
                        <input
                          type="text"
                          value={editPayNote}
                          onChange={(e) => setEditPayNote(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                    </>
                  )}

                  <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={savingTxEdit}
                      onClick={() => setPinDeleteTxOpen(true)}
                      className="min-h-[40px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'পিন দিয়ে মুছুন' : 'Delete (PIN)'}</span>
                    </button>

                    <button
                      type="submit"
                      disabled={savingTxEdit}
                      className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs font-bold"
                    >
                      {savingTxEdit
                        ? '...'
                        : lang === 'bn'
                        ? 'আপডেট সেভ করুন'
                        : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        <PinConfirmModal
          open={pinDeleteTxOpen && Boolean(editingTx)}
          expectedPin={store.ownerPin || ''}
          lang={lang}
          title={lang === 'bn' ? 'লেনদেন ডিলিট যাচাই' : 'Verify Delete Transaction'}
          description={
            lang === 'bn'
              ? 'কাস্টমারের এই বাকি বা জমা লেনদেনটি স্থায়ীভাবে মুছতে মালিকের পুঁজি ও লাভের গোপন পিন দিন।'
              : 'Enter Owner Capital & P&L PIN to permanently delete this customer transaction.'
          }
          onConfirm={async () => {
            setPinDeleteTxOpen(false);
            await handleDeleteTransaction();
          }}
          onCancel={() => setPinDeleteTxOpen(false)}
        />

        <datalist id="cust-units-list">
          {UNITS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        <datalist id="cust-methods-list">
          <option value="নগদ" />
          <option value="বিকাশ" />
          <option value="নগদ মোবাইল" />
          <option value="রকেট" />
          <option value="ব্যাংক" />
          <option value="Cash" />
          <option value="bKash" />
          <option value="Nagad" />
        </datalist>
      </div>
    );
  }

  // =========================================================================
  // CUSTOMER LIST VIEW (TallyKhata-inspired Clean Credit Ledger)
  // =========================================================================
  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* TallyKhata Crimson Header & Dual Account Strip */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="bg-gradient-to-r from-[#8E151B] via-[#A61B22] to-[#C62828] text-white px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
              {isTempSection
                ? lang === 'bn'
                  ? 'সাময়িক বাকি খাতা'
                  : 'Temporary Credit Ledger'
                : lang === 'bn'
                ? 'মাসিক / স্থায়ী বাকি খাতা'
                : 'Monthly / Permanent Credit Ledger'}
            </h2>
            <p className="text-xs sm:text-sm font-medium text-rose-100 tabular-nums">
              {sectionCustomers.length} {lang === 'bn' ? 'জন কাস্টমার' : 'customers'}
            </p>
          </div>
          <button
            type="button"
            onClick={openAddCustomerModal}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-rose-50 text-[#991B1B] text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{lang === 'bn' ? 'নতুন কাস্টমার' : 'Add Customer'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 divide-x divide-slate-200 bg-white">
          <div className="min-w-0 p-4 sm:p-5">
            <div className="text-xs sm:text-sm font-bold text-slate-600">
              {lang === 'bn' ? 'মোট পাবো (বাকি)' : 'Total Receivable (Due)'}
            </div>
            <div className="mt-1 text-2xl sm:text-3xl font-extrabold text-[#C62828] tabular-nums break-words leading-tight">
              {formatMoney(sectionTotalDue)}
            </div>
            <div className="mt-1 text-xs sm:text-sm font-medium text-slate-500 tabular-nums">
              {sectionDueCustCount} {lang === 'bn' ? 'জনে বাকি আছে' : 'customers owe'}
            </div>
          </div>
          <div className="min-w-0 p-4 sm:p-5">
            <div className="text-xs sm:text-sm font-bold text-slate-600">
              {lang === 'bn' ? 'মোট পেলাম (আদায়)' : 'Total Received (Pelam)'}
            </div>
            <div className="mt-1 text-2xl sm:text-3xl font-extrabold text-emerald-700 tabular-nums break-words leading-tight">
              {formatMoney(sectionTotalPelam)}
            </div>
            <div className="mt-1 text-xs sm:text-sm font-medium text-slate-500">
              {lang === 'bn' ? 'সর্বমোট জমা ও আদায়' : 'Total collected'}
            </div>
          </div>
        </div>
      </section>

      {/* Clean Search + Single Optional মেয়াদ Filter Toggle */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              lang === 'bn'
                ? 'সিরিয়াল (1, 2, 3...), নাম বা মোবাইল দিয়ে খুঁজুন...'
                : 'Search serial (1, 2, 3...), name or phone...'
            }
            className="w-full min-h-[46px] pl-10 pr-9 py-2 rounded-xl bg-white border border-slate-200 focus:border-[#991B1B] focus:outline-none text-sm sm:text-base shadow-2xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1.5"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowOverdueOnly((v) => !v)}
          className={`min-h-[46px] px-3.5 sm:px-4 rounded-xl border text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            showOverdueOnly
              ? 'bg-[#991B1B] border-[#991B1B] text-white shadow-xs'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Calendar className="w-4 h-4 shrink-0" />
          <span>
            {lang === 'bn' ? 'মেয়াদ' : 'Overdue'}
            {sectionOverdueCount > 0 ? ` (${sectionOverdueCount})` : ''}
          </span>
        </button>
      </div>

      {/* TallyKhata Minimal Customer Rows: Serial + Photo + Name ONLY on Left, Red Due Amount on Right */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs sm:text-sm font-bold text-slate-500">
          <span>{lang === 'bn' ? 'সিরিয়াল ও কাস্টমার' : 'Serial & Customer'}</span>
          <span>{lang === 'bn' ? 'বাকি' : 'Due'}</span>
        </div>
        <div className="divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-base font-semibold text-slate-500">
              {lang === 'bn' ? 'কোনো বাকি কাস্টমার পাওয়া যায়নি' : 'No credit customers found'}
            </div>
          ) : (
            filtered.map((c) => {
              const ident = resolveCustomerIdentity(store.id, c, creditCustomers);
              const dueVal = customerStatsMap.get(c.id)?.effectiveDue ?? c.due;
              return (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openCustomerAccount(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openCustomerAccount(c);
                    }
                  }}
                  className="min-h-[68px] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-rose-50/40 active:bg-rose-50/70 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                    <span className="min-w-[34px] h-9 px-2 rounded-lg bg-rose-50 text-[#991B1B] border border-rose-200/80 font-mono text-sm sm:text-base font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                      {ident.serialNo}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPhotoModalMode({ customer: c, forceCamera: true });
                      }}
                      title={lang === 'bn' ? 'ছবি তুলুন / দেখুন' : 'Take / Update Photo'}
                      className="relative w-12 h-12 rounded-full overflow-hidden shrink-0 border-2 border-rose-200 bg-rose-50 text-[#991B1B] flex items-center justify-center transition-transform hover:scale-105"
                    >
                      {ident.photoUrl ? (
                        <img src={ident.photoUrl} alt={c.name} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-sm sm:text-base font-extrabold">{ident.initials}</span>
                      )}
                      <span className="absolute bottom-0 right-0 w-4 h-4 rounded-tl-md bg-slate-900/75 text-white flex items-center justify-center">
                        <Camera className="w-2.5 h-2.5" />
                      </span>
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="text-base sm:text-lg font-extrabold text-slate-900 truncate leading-snug">
                        {c.name}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-lg sm:text-xl font-extrabold tabular-nums text-[#C62828]">
                      {formatMoney(dueVal)}
                    </div>
                    <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {sharedModals}
    </div>
  );
};
