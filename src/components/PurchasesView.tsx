import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  BarChart3,
  Calendar,
  Camera,
  CheckCircle2,
  ImagePlus,
  Lock,
  Package,
  Plus,
  Printer,
  ScanBarcode,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import {
  deleteSharedPurchaseFeedNote,
  extractCustomCategoriesFromNotes,
  extractSharedPurchasesFromNotes,
  formatShortDateLabel,
  formatTimeLabel,
  getTxTimestamp,
  syncCustomCategoryNote,
  syncSharedImageChunks,
  syncSharedProductMetaNote,
  syncSharedPurchaseFeedNote,
} from '../utils/customerArchive';
import { BusinessNote, Language, Product, Purchase, StoreConfig, Supplier, UserRole } from '../types';
import { CATEGORIES, UNITS, formatMoney, generateDocId, getCategoryLabel, getTodayISO } from '../i18n';
import { BD_GROCERY_CATALOG, CATEGORY_IMAGES, inferProductOriginType } from '../data/bdGroceryCatalog';
import {
  detectCompanyFromBarcodePrefix,
  findMatchByBarcode,
  isReadableProductLabel,
  normalizeScannedBarcodeText,
  resolveProductDisplay,
  saveProductMetaOverride,
} from '../utils/productMeta';
import { compressProductImageFile } from '../utils/imageCompress';
import { ProductThumb } from './ProductThumb';
import { PrinterSelectModal } from './PrinterSelectModal';
import { PinConfirmModal } from './PinConfirmModal';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

const BarcodeScannerModal = lazy(() =>
  import('./BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);

interface Props {
  store: StoreConfig;
  products: Product[];
  suppliers: Supplier[];
  purchases: Purchase[];
  notes?: BusinessNote[];
  metaSyncTick?: number;
  userRole?: UserRole;
  openNewModalNonce?: number;
  lang: Language;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

interface PurchaseLineItem {
  key: string;
  productId?: string;
  catalogId?: string;
  name: string;
  company: string;
  barcode: string;
  category: string;
  unit: string;
  qty: number;
  qtyText: string;
  minStock: number;
  minStockText: string;
  purchasePrice: number;
  buyPriceText: string;
  sellingPrice: number;
  sellPriceText: string;
  defaultDiscount: number;
  discountText: string;
  imageUrl: string;
  isCustomImage?: boolean;
  imageRemoved?: boolean;
}

interface ParsedPurchaseItem {
  name: string;
  qty: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
}

function parsePurchaseItemsSummary(itemsStr: string, fallbackTotal: number): ParsedPurchaseItem[] {
  const rawParts = String(itemsStr || '')
    .split(/[,|\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawParts.length === 0) return [];

  const preliminary = rawParts.map((part) => {
    // Format: "নাম (qty unit × ৳price)" or "নাম (qty unit)"
    const parenMatch = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(part);
    if (parenMatch) {
      const cleanName = parenMatch[1].trim() || part;
      const inner = parenMatch[2].trim();
      const multSplit = inner.split(/[×x*]/i);
      const qtySide = (multSplit[0] || '').trim();
      const priceSide = (multSplit[1] || '').replace(/৳|tk|bdt/gi, '').trim();

      const qtyMatch = /^([\d০-৯.,]+)\s*(.*)$/.exec(bnToEnDigits(qtySide));
      const qty = qtyMatch ? Math.max(0, parseFlexNumber(qtyMatch[1])) : 1;
      const unitRaw = qtyMatch ? qtyMatch[2].trim() : '';
      // Extract original unit token from raw qtySide (may contain Bangla chars)
      const origQtyParts = qtySide.split(/\s+/);
      const unit = origQtyParts.length > 1 ? origQtyParts.slice(1).join(' ') : unitRaw || 'পিস';
      const unitPrice = priceSide ? Math.max(0, parseFlexNumber(priceSide)) : 0;
      const lineTotal = unitPrice > 0 ? Number((qty * unitPrice).toFixed(2)) : 0;

      return {
        name: cleanName,
        qty: qty > 0 ? qty : 1,
        unit,
        unitPrice,
        lineTotal,
      };
    }

    return {
      name: part,
      qty: 1,
      unit: '',
      unitPrice: 0,
      lineTotal: 0,
    };
  });

  const knownSum = preliminary.reduce((s, i) => s + i.lineTotal, 0);
  const unknownItems = preliminary.filter((i) => i.lineTotal <= 0);
  if (unknownItems.length > 0 && fallbackTotal > knownSum) {
    const rem = Number(((fallbackTotal - knownSum) / unknownItems.length).toFixed(2));
    unknownItems.forEach((u) => {
      u.lineTotal = rem;
      u.unitPrice = u.qty > 0 ? Number((rem / u.qty).toFixed(2)) : rem;
    });
  }

  return preliminary;
}

export const PurchasesView: React.FC<Props> = ({
  store,
  products,
  suppliers,
  purchases,
  notes = [],
  metaSyncTick = 0,
  userRole = 'owner',
  openNewModalNonce = 0,
  lang,
  onToast,
}) => {
  const canManagePurchases = userRole === 'owner';
  const savedCustomCategories = useMemo(
    () => extractCustomCategoriesFromNotes(store.id, notes),
    [store.id, notes]
  );
  const effectivePurchases = useMemo(() => {
    const map = new Map<string, Purchase>();
    extractSharedPurchasesFromNotes(store.ownerUid, notes).forEach((p) => {
      if (p.id) map.set(p.id, p);
    });
    purchases.forEach((p) => {
      if (p.id) map.set(p.id, p);
    });
    return Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [purchases, store.ownerUid, notes]);
  const today = getTodayISO(0);
  const currentMonth = today.slice(0, 7);

  const [subTab, setSubTab] = useState<'daily_monthly' | 'auto_summary' | 'history'>('daily_monthly');
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [summaryScope, setSummaryScope] = useState<'today' | 'month' | 'all'>('month');
  const [summaryFocus, setSummaryFocus] = useState<'both' | 'items' | 'suppliers'>('both');
  const [expandedDayDate, setExpandedDayDate] = useState<string | null>(today);
  const [pinDeletePurTarget, setPinDeletePurTarget] = useState<Purchase | null>(null);
  const summaryPrintRef = useRef<HTMLDivElement>(null);
  const [showPrinterModal, setShowPrinterModal] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  useEffect(() => {
    if (openNewModalNonce > 0 && canManagePurchases) {
      setShowModal(true);
    }
  }, [openNewModalNonce, canManagePurchases]);

  // Purchase source & supplier fields (100% cash purchases — no supplier due)
  const [purchaseSource, setPurchaseSource] = useState<'supplier' | 'local_market'>('supplier');
  const [sName, setSName] = useState('');
  const [sCompany, setSCompany] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sItemsNote, setSItemsNote] = useState('');
  const [sTotal, setSTotal] = useState('');

  // Product picker & barcode lookup state inside "নতুন ক্রয়"
  const [productQuery, setProductQuery] = useState('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [purchaseCart, setPurchaseCart] = useState<PurchaseLineItem[]>([]);

  // Quick form when an unknown barcode is scanned OR manual add clicked
  const [pendingUnknownBarcode, setPendingUnknownBarcode] = useState<string | null>(null);
  const [unknownName, setUnknownName] = useState('');
  const [unknownCompany, setUnknownCompany] = useState('');
  const [unknownCategory, setUnknownCategory] = useState('others');
  const [unknownCustomCategory, setUnknownCustomCategory] = useState('');
  const [unknownUnit, setUnknownUnit] = useState(lang === 'bn' ? 'পিস' : 'pcs');
  const [unknownQty, setUnknownQty] = useState('1');
  const [unknownMinStock, setUnknownMinStock] = useState('5');
  const [unknownBuyPrice, setUnknownBuyPrice] = useState('');
  const [unknownSellPrice, setUnknownSellPrice] = useState('');
  const [unknownDiscount, setUnknownDiscount] = useState('');
  const [unknownImageUrl, setUnknownImageUrl] = useState('');
  const unknownPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const cartPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [cartPhotoTargetIdx, setCartPhotoTargetIdx] = useState<number | null>(null);

  const cleanedSupRef = useRef<Set<string>>(new Set());

  // Clean up any legacy supplier due documents automatically since all purchases are cash-only
  useEffect(() => {
    const legacySuppliers = suppliers.filter((s) => !cleanedSupRef.current.has(s.id));
    if (legacySuppliers.length === 0 || !canManagePurchases) return;

    const batch = writeBatch(db);
    legacySuppliers.forEach((s) => {
      cleanedSupRef.current.add(s.id);
      batch.delete(doc(db, 'stores', store.id, 'suppliers', s.id));
    });
    batch.commit().catch((err) => {
      console.warn('Auto-clean legacy supplier docs skipped:', err);
    });
  }, [suppliers, store.id, canManagePurchases]);

  const totalPurchased = effectivePurchases.reduce((a, p) => a + p.totalAmount, 0);
  const todayPurchases = useMemo(
    () => effectivePurchases.filter((p) => p.date === today),
    [effectivePurchases, today]
  );
  const todayTotalAmount = todayPurchases.reduce((a, p) => a + p.totalAmount, 0);

  // Monthly & Daily Auto-Closed Breakdown
  const monthPurchases = useMemo(
    () => effectivePurchases.filter((p) => (p.date || '').startsWith(selectedMonth)),
    [effectivePurchases, selectedMonth]
  );

  const monthStats = useMemo(() => {
    const total = monthPurchases.reduce((s, p) => s + p.totalAmount, 0);
    const paid = monthPurchases.reduce((s, p) => s + p.paidAmount, 0);
    const due = monthPurchases.reduce((s, p) => s + p.dueAmount, 0);

    const dayMap = new Map<
      string,
      {
        date: string;
        isAutoClosed: boolean;
        entries: Purchase[];
        total: number;
        paid: number;
        due: number;
      }
    >();

    monthPurchases.forEach((p) => {
      const existing = dayMap.get(p.date) || {
        date: p.date,
        isAutoClosed: p.date < today,
        entries: [],
        total: 0,
        paid: 0,
        due: 0,
      };
      existing.entries.push(p);
      existing.total = Number((existing.total + p.totalAmount).toFixed(2));
      existing.paid = Number((existing.paid + p.paidAmount).toFixed(2));
      existing.due = Number((existing.due + p.dueAmount).toFixed(2));
      dayMap.set(p.date, existing);
    });

    const dailyGroups = Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date));
    const autoClosedDaysCount = dailyGroups.filter((d) => d.isAutoClosed).length;

    return {
      total,
      paid,
      due,
      dailyGroups,
      autoClosedDaysCount,
    };
  }, [monthPurchases, today]);

  const currentMonthTotal = useMemo(
    () =>
      effectivePurchases
        .filter((p) => (p.date || '').startsWith(currentMonth))
        .reduce((a, p) => a + p.totalAmount, 0),
    [effectivePurchases, currentMonth]
  );

  // Automatic Item-wise & Supplier-wise Summary (Today / Selected Month / All Time)
  const scopedPurchases = useMemo(() => {
    if (summaryScope === 'today') return effectivePurchases.filter((p) => p.date === today);
    if (summaryScope === 'month') return effectivePurchases.filter((p) => (p.date || '').startsWith(selectedMonth));
    return effectivePurchases;
  }, [effectivePurchases, summaryScope, today, selectedMonth]);

  const autoSummaryData = useMemo(() => {
    const itemMap = new Map<
      string,
      {
        name: string;
        qtyByUnit: Map<string, number>;
        purchaseCount: number;
        totalAmount: number;
      }
    >();

    const supMap = new Map<
      string,
      {
        key: string;
        supplierName: string;
        company: string;
        phone: string;
        purchaseCount: number;
        totalAmount: number;
        paidAmount: number;
        dueAmount: number;
        itemNames: Set<string>;
      }
    >();

    scopedPurchases.forEach((p) => {
      const parsedItems = parsePurchaseItemsSummary(p.items, p.totalAmount);
      parsedItems.forEach((pi) => {
        const key = pi.name.trim().toLowerCase();
        const curr = itemMap.get(key) || {
          name: pi.name.trim(),
          qtyByUnit: new Map<string, number>(),
          purchaseCount: 0,
          totalAmount: 0,
        };
        const unitKey = pi.unit || (lang === 'bn' ? 'পিস' : 'pcs');
        curr.qtyByUnit.set(unitKey, Number(((curr.qtyByUnit.get(unitKey) || 0) + pi.qty).toFixed(2)));
        curr.purchaseCount += 1;
        curr.totalAmount = Number((curr.totalAmount + pi.lineTotal).toFixed(2));
        itemMap.set(key, curr);
      });

      const supKey = `${p.supplierName.trim().toLowerCase()}::${p.company.trim().toLowerCase()}`;
      const curSup = supMap.get(supKey) || {
        key: supKey,
        supplierName: p.supplierName,
        company: p.company,
        phone: p.phone,
        purchaseCount: 0,
        totalAmount: 0,
        paidAmount: 0,
        dueAmount: 0,
        itemNames: new Set<string>(),
      };
      curSup.purchaseCount += 1;
      curSup.totalAmount = Number((curSup.totalAmount + p.totalAmount).toFixed(2));
      curSup.paidAmount = Number((curSup.paidAmount + p.paidAmount).toFixed(2));
      curSup.dueAmount = Number((curSup.dueAmount + p.dueAmount).toFixed(2));
      parsedItems.forEach((pi) => curSup.itemNames.add(pi.name.trim()));
      supMap.set(supKey, curSup);
    });

    const itemRows = Array.from(itemMap.values())
      .map((entry) => {
        const qtyLabel = Array.from(entry.qtyByUnit.entries())
          .map(([u, q]) => `${q} ${u}`)
          .join(' + ');
        const totalQty = Array.from(entry.qtyByUnit.values()).reduce((s, q) => s + q, 0);
        const avgPrice = totalQty > 0 ? Number((entry.totalAmount / totalQty).toFixed(2)) : 0;
        return {
          name: entry.name,
          qtyLabel,
          purchaseCount: entry.purchaseCount,
          avgPrice,
          totalAmount: entry.totalAmount,
        };
      })
      .sort((a, b) => b.totalAmount - a.totalAmount);

    const supplierRows = Array.from(supMap.values())
      .map((s) => ({
        ...s,
        itemsList: Array.from(s.itemNames).slice(0, 6).join(', '),
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount);

    const totalScopeAmount = scopedPurchases.reduce((acc, p) => acc + p.totalAmount, 0);
    const totalScopePaid = scopedPurchases.reduce((acc, p) => acc + p.totalAmount, 0);

    return {
      itemRows,
      supplierRows,
      totalScopeAmount,
      totalScopePaid,
    };
  }, [scopedPurchases, lang]);

  // Unified searchable list: branch products + Bangladeshi master catalog
  const unifiedCatalog = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        productId?: string;
        catalogId?: string;
        name: string;
        company: string;
        barcode: string;
        category: string;
        unit: string;
        minStock: number;
        purchasePrice: number;
        sellingPrice: number;
        defaultDiscount: number;
        imageUrl: string;
        isCustomImage?: boolean;
        stock?: number;
      }
    >();

    products.forEach((p) => {
      const meta = resolveProductDisplay(store.id, p);
      map.set(p.name.trim().toLowerCase(), {
        key: `inv_${p.id}`,
        productId: p.id,
        name: p.name,
        company: meta.company,
        barcode: meta.barcode,
        category: p.category,
        unit: p.unit,
        minStock: p.minStock ?? 5,
        purchasePrice: p.purchasePrice,
        sellingPrice: p.sellingPrice,
        defaultDiscount: meta.defaultDiscount || 0,
        imageUrl: meta.imageUrl,
        isCustomImage: meta.isCustomImage,
        stock: p.stock,
      });
    });

    BD_GROCERY_CATALOG.forEach((item) => {
      const k = item.name.trim().toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          key: `cat_${item.id}`,
          catalogId: item.id,
          name: item.name,
          company: item.company,
          barcode: item.barcode,
          category: item.category,
          unit: item.unit,
          minStock: item.minStock ?? 5,
          purchasePrice: item.purchasePrice,
          sellingPrice: item.sellingPrice,
          defaultDiscount: 0,
          imageUrl: CATEGORY_IMAGES[item.imageGroup],
        });
      }
    });

    return Array.from(map.values());
  }, [products, store.id, notes, metaSyncTick]);

  const productVisualByName = useMemo(() => {
    const map = new Map<string, { imageUrl: string; category: string; isCustomImage?: boolean }>();
    unifiedCatalog.forEach((item) => {
      const k = item.name.trim().toLowerCase();
      if (!k) return;
      map.set(k, {
        imageUrl: item.imageUrl,
        category: item.category,
        isCustomImage: item.isCustomImage,
      });
    });
    return map;
  }, [unifiedCatalog]);

  const resolvePurchaseItemVisual = (itemName: string) => {
    const norm = itemName.trim().toLowerCase();
    if (!norm) return { imageUrl: '', category: 'others', isCustomImage: false };
    const exact = productVisualByName.get(norm);
    if (exact) return exact;
    for (const [k, v] of productVisualByName.entries()) {
      if (k.includes(norm) || norm.includes(k)) {
        return v;
      }
    }
    return { imageUrl: '', category: 'others', isCustomImage: false };
  };

  const renderPurchaseItemsWithPhotos = (p: Purchase) => {
    const parsed = parsePurchaseItemsSummary(p.items, p.totalAmount);
    if (parsed.length === 0) {
      return <div className="text-slate-600 mt-0.5 break-words">{p.items}</div>;
    }
    return (
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {parsed.map((it, idx) => {
          const visual = resolvePurchaseItemVisual(it.name);
          return (
            <div
              key={`${p.id}-it-${idx}`}
              className="inline-flex items-center gap-1.5 pr-2 pl-1 py-1 rounded-xl bg-slate-50 border border-slate-200 max-w-full"
            >
              <ProductThumb
                imageUrl={visual.imageUrl}
                name={it.name}
                category={visual.category}
                isCustomImage={visual.isCustomImage}
                size="sm"
              />
              <div className="min-w-0 leading-tight">
                <div className="text-[11px] font-bold text-slate-900 truncate max-w-[165px]">
                  {it.name}
                </div>
                <div className="text-[10px] text-slate-600 tabular-nums">
                  {it.qty > 0 ? `${it.qty} ${it.unit}` : ''}
                  {it.unitPrice > 0 ? `${it.qty > 0 ? ' × ' : ''}${formatMoney(it.unitPrice)}` : ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const filteredPickerItems = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return unifiedCatalog.slice(0, 30);
    return unifiedCatalog
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.company.toLowerCase().includes(q) ||
          (item.barcode && item.barcode.includes(q))
      )
      .slice(0, 30);
  }, [unifiedCatalog, productQuery]);

  const syncTotalFromCart = (nextCart: PurchaseLineItem[]) => {
    const sum = nextCart.reduce((acc, item) => acc + item.qty * item.purchasePrice, 0);
    if (sum > 0) {
      setSTotal(String(Number(sum.toFixed(2))));
    } else if (nextCart.length === 0) {
      setSTotal('');
    }
  };

  const addItemToPurchaseCart = (
    entry: Omit<
      PurchaseLineItem,
      'qty' | 'qtyText' | 'minStockText' | 'buyPriceText' | 'sellPriceText' | 'discountText'
    > & { initialQty?: number }
  ) => {
    const addQty = entry.initialQty && entry.initialQty > 0 ? Number(entry.initialQty.toFixed(2)) : 1;
    const resolvedMin = Math.max(0, Math.round(entry.minStock ?? 5));
    const { initialQty: _ignoredQty, ...baseEntry } = entry;
    setPurchaseCart((prev) => {
      const idx = prev.findIndex(
        (i) =>
          (baseEntry.barcode && i.barcode === baseEntry.barcode) ||
          i.name.trim().toLowerCase() === baseEntry.name.trim().toLowerCase()
      );
      let next: PurchaseLineItem[];
      if (idx >= 0) {
        next = [...prev];
        const nextQty = Number((next[idx].qty + addQty).toFixed(2));
        next[idx] = {
          ...next[idx],
          qty: nextQty,
          qtyText: String(nextQty),
          minStock: resolvedMin,
          minStockText: String(resolvedMin),
        };
      } else {
        next = [
          ...prev,
          {
            ...baseEntry,
            qty: addQty,
            qtyText: String(addQty),
            minStock: resolvedMin,
            minStockText: String(resolvedMin),
            buyPriceText: baseEntry.purchasePrice > 0 ? String(baseEntry.purchasePrice) : '',
            sellPriceText: baseEntry.sellingPrice > 0 ? String(baseEntry.sellingPrice) : '',
            discountText: baseEntry.defaultDiscount > 0 ? String(baseEntry.defaultDiscount) : '',
          },
        ];
      }
      syncTotalFromCart(next);
      return next;
    });

    if (baseEntry.company) {
      setSCompany((prev) => (prev.trim() ? prev : baseEntry.company));
    }
    setProductQuery('');
    setShowProductDropdown(false);
  };

  const handleUnknownPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressProductImageFile(file);
      setUnknownImageUrl(compressed);
    } catch {
      onToast(lang === 'bn' ? 'ছবি লোড করা যায়নি' : 'Failed to load photo', 'warning');
    }
  };

  const handleCartItemPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetIdx = cartPhotoTargetIdx;
    e.target.value = '';
    setCartPhotoTargetIdx(null);
    if (!file || targetIdx === null) return;
    try {
      const compressed = await compressProductImageFile(file);
      updateCartQtyOrPrice(targetIdx, {
        imageUrl: compressed,
        isCustomImage: true,
        imageRemoved: false,
      });
    } catch {
      onToast(lang === 'bn' ? 'ছবি লোড করা যায়নি' : 'Failed to load photo', 'warning');
    }
  };

  const handleBarcodeMatch = (rawCode: string) => {
    const code = normalizeScannedBarcodeText(rawCode);
    if (!code) return;
    setShowScanner(false);

    const matched = findMatchByBarcode(store.id, code, products);
    if (matched) {
      const existingProd = matched.productId ? products.find((p) => p.id === matched.productId) : undefined;
      addItemToPurchaseCart({
        key: matched.productId || matched.catalogItem?.id || code,
        productId: matched.productId,
        catalogId: matched.catalogItem?.id,
        name: matched.name,
        company: matched.company,
        barcode: matched.barcode,
        category: matched.category,
        unit: matched.unit,
        minStock: existingProd?.minStock ?? matched.catalogItem?.minStock ?? 5,
        purchasePrice: matched.purchasePrice,
        sellingPrice: matched.sellingPrice,
        defaultDiscount: matched.defaultDiscount || 0,
        imageUrl: matched.imageUrl,
        isCustomImage: matched.isCustomImage,
      });
      if (matched.company && purchaseSource === 'supplier') {
        setSCompany(matched.company);
      }
      onToast(
        lang === 'bn'
          ? `স্ক্যান সফল: ${matched.name} (${matched.company})`
          : `Scanned: ${matched.name} (${matched.company})`
      );
      return;
    }

    const detectedCompany = detectCompanyFromBarcodePrefix(code);
    setPendingUnknownBarcode(code);
    setShowManualEntry(false);
    setUnknownName(isReadableProductLabel(code) ? code : '');
    setUnknownCompany(detectedCompany);
    setUnknownQty('1');
    setUnknownMinStock('5');
    setUnknownBuyPrice('');
    setUnknownSellPrice('');
    setUnknownDiscount('');
    setUnknownImageUrl('');
    if (detectedCompany && purchaseSource === 'supplier') {
      setSCompany((prev) => (prev.trim() ? prev : detectedCompany));
    }
    onToast(
      lang === 'bn'
        ? `বারকোড (${code}) পাওয়া গেছে — একবার নাম, পরিমাণ, কম স্টক সীমা ও দাম দিয়ে যোগ করুন`
        : `Barcode (${code}) captured — enter details once`,
      'warning'
    );
  };

  const buildPendingManualLineItem = (): PurchaseLineItem | null => {
    if (!unknownName.trim()) return null;
    const qtyVal = parseFlexNumber(unknownQty);
    const resolvedQty = qtyVal > 0 ? Number(qtyVal.toFixed(2)) : 1;
    const minVal = unknownMinStock.trim() ? Math.max(0, Math.round(parseFlexNumber(unknownMinStock))) : 5;
    const buy = Math.max(0, parseFlexNumber(unknownBuyPrice));
    const sellRaw = parseFlexNumber(unknownSellPrice);
    const sell = sellRaw > 0 ? sellRaw : Math.round(buy * 1.12);
    const disc = Math.max(0, parseFlexNumber(unknownDiscount));
    const comp =
      unknownCompany.trim() ||
      (purchaseSource === 'local_market' ? 'খোলা / লোকাল বাজার' : sCompany.trim()) ||
      'বাংলাদেশ স্ট্যান্ডার্ড ব্র্যান্ড';
    const bc = pendingUnknownBarcode || '';
    const resolvedCategory =
      unknownCategory === '__custom__'
        ? unknownCustomCategory.trim().slice(0, 40) || 'others'
        : unknownCategory.trim().slice(0, 40) || 'others';
    const resolvedUnit = unknownUnit.trim().slice(0, 30) || (lang === 'bn' ? 'পিস' : 'pcs');
    const cleanImg = unknownImageUrl.trim();

    return {
      key: `new_${bc || generateDocId('pitem')}`,
      name: unknownName.trim(),
      company: comp,
      barcode: bc,
      category: resolvedCategory,
      unit: resolvedUnit,
      qty: resolvedQty,
      qtyText: String(resolvedQty),
      minStock: minVal,
      minStockText: String(minVal),
      purchasePrice: buy,
      buyPriceText: buy > 0 ? String(buy) : '',
      sellingPrice: sell,
      sellPriceText: sell > 0 ? String(sell) : '',
      defaultDiscount: disc,
      discountText: disc > 0 ? String(disc) : '',
      imageUrl: cleanImg,
      isCustomImage: Boolean(cleanImg),
    };
  };

  const handleAddUnknownOrManualProduct = () => {
    if (!unknownName.trim()) {
      onToast(lang === 'bn' ? 'পণ্যের নাম লিখুন' : 'Please enter product name', 'warning');
      return;
    }
    const qtyParsed = parseFlexNumber(unknownQty);
    if (unknownQty.trim() && qtyParsed <= 0) {
      onToast(
        lang === 'bn' ? 'ক্রয়ের পরিমাণ ০-এর বেশি হতে হবে (যেমন: ৫, ১০, ২০)' : 'Purchased quantity must be greater than 0',
        'warning'
      );
      return;
    }
    const built = buildPendingManualLineItem();
    if (!built) return;

    addItemToPurchaseCart({
      key: built.key,
      name: built.name,
      company: built.company,
      barcode: built.barcode,
      category: built.category,
      unit: built.unit,
      initialQty: built.qty,
      minStock: built.minStock,
      purchasePrice: built.purchasePrice,
      sellingPrice: built.sellingPrice,
      defaultDiscount: built.defaultDiscount,
      imageUrl: built.imageUrl,
      isCustomImage: built.isCustomImage,
    });
    if (purchaseSource === 'supplier') {
      setSCompany((prev) => prev.trim() || built.company);
    }
    setPendingUnknownBarcode(null);
    setShowManualEntry(false);
    setUnknownName('');
    setUnknownCompany('');
    setUnknownCategory('others');
    setUnknownCustomCategory('');
    setUnknownQty('1');
    setUnknownMinStock('5');
    setUnknownBuyPrice('');
    setUnknownSellPrice('');
    setUnknownDiscount('');
    setUnknownImageUrl('');
  };

  const updateCartQtyOrPrice = (idx: number, patch: Partial<PurchaseLineItem>) => {
    setPurchaseCart((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], ...patch };
      syncTotalFromCart(copy);
      return copy;
    });
  };

  const removeCartItem = (idx: number) => {
    setPurchaseCart((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      syncTotalFromCart(next);
      return next;
    });
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    // Auto-include any filled manual product inside the yellow box even if user skipped "তালিকায় যোগ"
    let effectiveCart = [...purchaseCart];
    if ((showManualEntry || pendingUnknownBarcode) && unknownName.trim()) {
      const pendingItem = buildPendingManualLineItem();
      if (pendingItem) {
        const dupIdx = effectiveCart.findIndex(
          (i) => i.name.trim().toLowerCase() === pendingItem.name.trim().toLowerCase()
        );
        if (dupIdx >= 0) {
          const mergedQty = Number((effectiveCart[dupIdx].qty + pendingItem.qty).toFixed(2));
          effectiveCart[dupIdx] = {
            ...effectiveCart[dupIdx],
            qty: mergedQty,
            qtyText: String(mergedQty),
            minStock: pendingItem.minStock,
            minStockText: String(pendingItem.minStock),
          };
        } else {
          effectiveCart.push(pendingItem);
        }
      }
    }

    if (effectiveCart.some((i) => i.qty <= 0)) {
      onToast(
        lang === 'bn' ? 'প্রতিটি পণ্যের পরিমাণ ০-এর বেশি হতে হবে।' : 'Every item quantity must be greater than 0.',
        'warning'
      );
      return;
    }
    const cartSum = effectiveCart.reduce((acc, i) => acc + i.qty * i.purchasePrice, 0);
    const parsedTotal = parseFlexNumber(sTotal);
    const tot = parsedTotal > 0 ? parsedTotal : Number(cartSum.toFixed(2)) || 0;
    if (tot <= 0) {
      onToast(
        lang === 'bn' ? 'অন্তত ১টি পণ্য যোগ করুন বা মোট বিল লিখুন।' : 'Add at least 1 product or enter total bill.',
        'warning'
      );
      return;
    }

    // Shop owner purchases 100% in cash — zero supplier due
    const paid = tot;
    const due = 0;
    const ts = serverTimestamp();
    const batch = writeBatch(db);

    const resolvedSupplierName =
      sName.trim() || (purchaseSource === 'local_market' ? 'লোকাল মার্কেট' : '');
    if (!resolvedSupplierName) {
      onToast(lang === 'bn' ? 'সাপ্লায়ার / ডিলার বা লোকাল মার্কেটের নাম দিন।' : 'Enter supplier or local market name.', 'warning');
      return;
    }

    const resolvedCompany =
      sCompany.trim() ||
      (purchaseSource === 'local_market'
        ? 'লোকাল মার্কেট / খুচরা বাজার'
        : effectiveCart.find((i) => i.company)?.company || 'স্থানীয় ডিলার / সরবরাহকারী');
    const resolvedPhone = sPhone.trim() ? bnToEnDigits(sPhone.trim()) : 'N/A';

    const itemsSummary =
      effectiveCart.length > 0
        ? effectiveCart
            .map((i) => `${i.name} (${i.qty} ${i.unit} × ৳${i.purchasePrice})`)
            .join(', ')
            .slice(0, 595)
        : sItemsNote.trim().slice(0, 595);

    if (!itemsSummary) {
      onToast(lang === 'bn' ? 'ক্রয়কৃত পণ্যের বিবরণ বা তালিকা দিন।' : 'Please add purchased products.', 'warning');
      return;
    }

    const { supManagerEmails: mgrEmails, authorizedEmails: authEmails } = getStoreEmailLists(store);
    const purId = generateDocId('pur');
    batch.set(doc(db, 'stores', store.id, 'purchases', purId), {
      ownerUid: store.ownerUid,
      date: getTodayISO(0),
      supplierId: '',
      supplierName: resolvedSupplierName,
      company: resolvedCompany,
      phone: resolvedPhone,
      items: itemsSummary,
      totalAmount: tot,
      paidAmount: paid,
      dueAmount: due,
      managerEmails: mgrEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    // Automatically add / update every purchased product in Stock Products (stores/{storeId}/products) + productMeta
    const postCommitCloudTasks: Array<() => Promise<void>> = [];
    effectiveCart.forEach((item) => {
      const existingProd =
        (item.productId ? products.find((p) => p.id === item.productId) : undefined) ||
        products.find((p) => p.name.trim().toLowerCase() === item.name.trim().toLowerCase());
      const resolvedMinStock = Math.max(0, Math.round(item.minStock ?? 5));
      const resolvedOrigin: 'brand' | 'local' =
        purchaseSource === 'local_market' ? 'local' : inferProductOriginType(item.name, item.company);

      if (existingProd) {
        const nextStock = Number((existingProd.stock + item.qty).toFixed(2));
        batch.update(doc(db, 'stores', store.id, 'products', existingProd.id), {
          stock: nextStock,
          minStock: resolvedMinStock,
          category: (item.category || existingProd.category).trim().slice(0, 40),
          unit: (item.unit || existingProd.unit).trim().slice(0, 30),
          purchasePrice: item.purchasePrice > 0 ? item.purchasePrice : existingProd.purchasePrice,
          sellingPrice: item.sellingPrice > 0 ? item.sellingPrice : existingProd.sellingPrice,
          ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
          updatedAt: ts,
        });
        const imgPatch = item.imageRemoved
          ? ''
          : item.isCustomImage
          ? item.imageUrl
          : undefined;
        const resolvedSell = item.sellingPrice > 0 ? item.sellingPrice : existingProd.sellingPrice;
        const resolvedBuy = item.purchasePrice > 0 ? item.purchasePrice : existingProd.purchasePrice;
        const metaPayload = {
          productId: existingProd.id,
          name: item.name,
          company: item.company,
          barcode: item.barcode,
          category: item.category || existingProd.category,
          unit: item.unit || existingProd.unit,
          purchasePrice: resolvedBuy,
          sellingPrice: resolvedSell,
          imageUrl: imgPatch,
          defaultDiscount: item.defaultDiscount,
          productType: resolvedOrigin,
        };
        saveProductMetaOverride(store.id, existingProd.id, metaPayload);
        saveProductMetaOverride(store.id, item.name.trim().toLowerCase(), metaPayload);
        postCommitCloudTasks.push(() => syncSharedProductMetaNote(store, existingProd.id, metaPayload));
        if (item.imageRemoved) {
          postCommitCloudTasks.push(() => syncSharedImageChunks(store, 'prod', existingProd.id, ''));
        } else if (imgPatch && imgPatch.startsWith('data:image/')) {
          postCommitCloudTasks.push(() => syncSharedImageChunks(store, 'prod', existingProd.id, imgPatch));
        }
        if (item.barcode?.trim()) {
          const bcKey = `bc_${bnToEnDigits(normalizeScannedBarcodeText(item.barcode)).toLowerCase()}`;
          saveProductMetaOverride(store.id, bcKey, metaPayload);
          postCommitCloudTasks.push(() => syncSharedProductMetaNote(store, bcKey, metaPayload));
        }
      } else {
        const newProdId = item.catalogId || generateDocId('prod');
        const resolvedSell = item.sellingPrice > 0 ? item.sellingPrice : Math.round(item.purchasePrice * 1.12);
        const resolvedCat = (item.category || 'others').trim().slice(0, 40);
        const resolvedUnit = (item.unit || 'পিস').trim().slice(0, 30);
        batch.set(doc(db, 'stores', store.id, 'products', newProdId), {
          ownerUid: store.ownerUid,
          name: item.name,
          category: resolvedCat,
          unit: resolvedUnit,
          purchasePrice: item.purchasePrice,
          sellingPrice: resolvedSell,
          stock: item.qty,
          minStock: resolvedMinStock,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
        if (resolvedCat && !CATEGORIES.some((c) => c.id === resolvedCat)) {
          postCommitCloudTasks.push(() => syncCustomCategoryNote(store, resolvedCat));
        }
        const newImgPatch = item.isCustomImage ? item.imageUrl : '';
        const metaPayload = {
          productId: newProdId,
          name: item.name,
          company: item.company,
          barcode: item.barcode,
          category: resolvedCat,
          unit: resolvedUnit,
          purchasePrice: item.purchasePrice,
          sellingPrice: resolvedSell,
          imageUrl: newImgPatch,
          defaultDiscount: item.defaultDiscount,
          productType: resolvedOrigin,
        };
        saveProductMetaOverride(store.id, newProdId, metaPayload);
        saveProductMetaOverride(store.id, item.name.trim().toLowerCase(), metaPayload);
        postCommitCloudTasks.push(() => syncSharedProductMetaNote(store, newProdId, metaPayload));
        if (newImgPatch.startsWith('data:image/')) {
          postCommitCloudTasks.push(() => syncSharedImageChunks(store, 'prod', newProdId, newImgPatch));
        }
        if (item.barcode?.trim()) {
          const bcKey = `bc_${bnToEnDigits(normalizeScannedBarcodeText(item.barcode)).toLowerCase()}`;
          saveProductMetaOverride(store.id, bcKey, metaPayload);
          postCommitCloudTasks.push(() => syncSharedProductMetaNote(store, bcKey, metaPayload));
        }
      }
    });

    try {
      await batch.commit();
      void Promise.allSettled([
        ...postCommitCloudTasks.map((fn) => fn()),
        syncSharedPurchaseFeedNote(store, {
          id: purId,
          date: getTodayISO(0),
          supplierName: resolvedSupplierName,
          company: resolvedCompany,
          phone: resolvedPhone,
          items: itemsSummary,
          totalAmount: tot,
          paidAmount: paid,
          dueAmount: 0,
        }),
      ]);
      setShowModal(false);
      setPurchaseSource('supplier');
      setSName('');
      setSCompany('');
      setSPhone('');
      setSItemsNote('');
      setSTotal('');
      setPurchaseCart([]);
      setPendingUnknownBarcode(null);
      setShowManualEntry(false);
      setUnknownName('');
      setUnknownCompany('');
      setUnknownQty('1');
      setUnknownMinStock('5');
      setUnknownBuyPrice('');
      setUnknownSellPrice('');
      setUnknownDiscount('');
      setUnknownImageUrl('');
      onToast(
        lang === 'bn'
          ? 'নগদ ক্রয় সংরক্ষিত ও স্টক প্রোডাক্ট লিস্টে যোগ হয়েছে!'
          : 'Cash purchase saved & synced to Stock Products!'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/purchases/${purId}`);
    }
  };

  const handleDeletePurchaseEntry = async (pur: Purchase) => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'stores', store.id, 'purchases', pur.id));

    try {
      await batch.commit();
      void deleteSharedPurchaseFeedNote(store.id, pur.id);
      setPinDeletePurTarget(null);
      onToast(lang === 'bn' ? 'ক্রয় এন্ট্রি মুছে ফেলা হয়েছে' : 'Purchase entry deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/purchases/${pur.id}`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Summary Dashboard (Cash-Only Purchases — No Supplier Due Card) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white border-2 border-blue-400 rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-bold text-blue-100">
            {lang === 'bn' ? 'মাসিক ক্রয় (অটো যোগ)' : 'Monthly Purchase (Auto)'}
          </div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums">{formatMoney(currentMonthTotal)}</div>
          <div className="mt-1 text-[11px] font-semibold text-blue-100 tabular-nums">
            {lang === 'bn'
              ? `আজ: ${formatMoney(todayTotalAmount)} · সর্বমোট: ${formatMoney(totalPurchased)}`
              : `Today: ${formatMoney(todayTotalAmount)} · Total: ${formatMoney(totalPurchased)}`}
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white border-2 border-emerald-400 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm">
          <div>
            <div className="text-xs font-bold text-emerald-100">
              {lang === 'bn' ? 'মোট নগদ ক্রয় এন্ট্রি' : 'Total Cash Purchases'}
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">{effectivePurchases.length}</div>
            <div className="mt-0.5 text-[11px] font-semibold text-emerald-100 tabular-nums">
              {lang === 'bn' ? `আজ: ${todayPurchases.length} টি ক্রয়` : `Today: ${todayPurchases.length} entries`}
            </div>
          </div>
          {canManagePurchases ? (
            <button
              type="button"
              onClick={() => {
                setPendingUnknownBarcode(null);
                setShowManualEntry(false);
                setUnknownName('');
                setUnknownCompany('');
                setUnknownQty('1');
                setUnknownMinStock('5');
                setUnknownImageUrl('');
                setShowModal(true);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 border-2 border-yellow-200 text-xs font-extrabold flex items-center gap-1.5 shadow-sm whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'নতুন ক্রয়' : 'Record Purchase'}</span>
            </button>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-white/15 border border-white/25 text-[11px] font-bold text-white whitespace-nowrap">
              {lang === 'bn' ? 'শুধু মালিক ক্রয় এন্ট্রি দেবেন' : 'Owner Only Entry'}
            </span>
          )}
        </div>
      </div>

      {!canManagePurchases && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs font-bold text-amber-900">
          {lang === 'bn'
            ? 'শুধু মালিক নতুন ক্রয় এন্ট্রি দিতে পারবেন · এখানে আপনি মালিকের সব ক্রয়ের লাইভ হিসাব দেখতে পারবেন'
            : 'Only the Owner can record new purchases · Live read-only purchase view'}
        </div>
      )}

      {/* Sub-Tabs (No Supplier Due Tab) */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-200/80 border border-slate-300 w-fit">
        {(
          [
            { id: 'daily_monthly', bn: 'দৈনিক ও মাসিক (অটো)', en: 'Daily & Monthly (Auto)' },
            { id: 'auto_summary', bn: 'অটো সামারি (আইটেম ও সাপ্লায়ার)', en: 'Auto Summary' },
            { id: 'history', bn: `ক্রয়ের ইতিহাস (${effectivePurchases.length})`, en: `History (${effectivePurchases.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              subTab === tab.id ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            {lang === 'bn' ? tab.bn : tab.en}
          </button>
        ))}
      </div>

      {/* TAB 1: Auto Daily Close + Auto Monthly Accumulation */}
      {subTab === 'daily_monthly' && (
        <div className="space-y-4">
          {/* Today's Open Daily Purchase Box */}
          <div className="bg-white border-2 border-emerald-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-700" />
                <span className="text-xs sm:text-sm font-extrabold text-emerald-950">
                  {lang === 'bn' ? `আজকের দৈনিক ক্রয় হিসাব (${formatShortDateLabel(today)})` : `Today's Daily Purchases (${today})`}
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                {lang === 'bn' ? 'আজ চালু · দিন শেষে অটো ক্লোজ' : 'Open Today · Auto-Closes Daily'}
              </span>
            </div>

            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'আজকের মোট নগদ ক্রয়' : 'Today Total Cash'}</div>
                  <div className="font-extrabold text-slate-900 text-sm tabular-nums mt-0.5">
                    {formatMoney(todayTotalAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[11px] text-emerald-800">{lang === 'bn' ? 'আজকের ক্রয় সংখ্যা' : 'Today Entries'}</div>
                  <div className="font-extrabold text-emerald-700 text-sm tabular-nums mt-0.5">
                    {todayPurchases.length} {lang === 'bn' ? 'টি চালান' : 'entries'}
                  </div>
                </div>
              </div>

              {todayPurchases.length === 0 ? (
                <div className="text-xs text-slate-500 py-2">
                  {lang === 'bn' ? 'আজ এখনো কোনো ক্রয় এন্ট্রি করা হয়নি।' : 'No purchases recorded today yet.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {todayPurchases.map((p) => (
                    <div key={p.id} className="p-3 flex items-start justify-between gap-2.5 text-xs bg-white">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900">
                          {p.supplierName} {p.company ? <span className="text-indigo-700">· {p.company}</span> : null}
                        </div>
                        {renderPurchaseItemsWithPhotos(p)}
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="font-extrabold text-slate-900">{formatMoney(p.totalAmount)}</div>
                        <div className="text-[10px] font-bold text-emerald-700">
                          {lang === 'bn' ? 'নগদ শোধ' : 'Cash Paid'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Monthly Auto-Accumulated Card + Auto-Closed Daily Archive */}
          <div className="bg-white border-2 border-indigo-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold text-indigo-950">
                  {lang === 'bn' ? 'মাসিক ক্রয় হিসাব (দৈনিক অটো ক্লোজ হয়ে যোগ)' : 'Monthly Purchase Ledger (Auto-Accumulated)'}
                </h3>
                <p className="text-[11px] text-indigo-800">
                  {lang === 'bn'
                    ? 'প্রতিদিনের হিসাব রাত ১২টার পর অটো ক্লোজ হয়ে এই মাসের মোট হিসাবে যুক্ত হয়'
                    : 'Every daily account auto-closes at day end and rolls into the monthly total'}
                </p>
              </div>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value || currentMonth)}
                className="min-h-[36px] px-2.5 rounded-xl border border-indigo-300 bg-white text-xs font-bold text-slate-800 tabular-nums"
              />
            </div>

            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-indigo-600 text-white">
                  <div className="text-[11px] text-indigo-100">{lang === 'bn' ? 'মাসের মোট নগদ ক্রয়' : 'Monthly Total'}</div>
                  <div className="text-base font-extrabold tabular-nums mt-0.5">{formatMoney(monthStats.total)}</div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] text-emerald-800">{lang === 'bn' ? 'মোট ক্রয় চালান' : 'Purchase Entries'}</div>
                  <div className="text-base font-extrabold text-emerald-700 tabular-nums mt-0.5">
                    {monthPurchases.length} {lang === 'bn' ? 'টি' : 'entries'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                  <div className="text-[11px] text-slate-600">{lang === 'bn' ? 'অটো-ক্লোজড দিন' : 'Auto-Closed Days'}</div>
                  <div className="text-base font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {monthStats.autoClosedDaysCount} {lang === 'bn' ? 'দিন' : 'days'}
                  </div>
                </div>
              </div>

              {monthStats.dailyGroups.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  {lang === 'bn' ? 'এই মাসে কোনো ক্রয় হিসাব পাওয়া যায়নি।' : 'No purchases found for this month.'}
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                  {monthStats.dailyGroups.map((day) => {
                    const isOpen = expandedDayDate === day.date;
                    return (
                      <div key={day.date} className="bg-white">
                        <button
                          type="button"
                          onClick={() => setExpandedDayDate(isOpen ? null : day.date)}
                          className="w-full p-3.5 text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-extrabold text-slate-900">
                              {formatShortDateLabel(day.date)}
                            </span>
                            {day.isAutoClosed ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[10px] font-bold">
                                <Lock className="w-2.5 h-2.5" />
                                <span>{lang === 'bn' ? 'অটো ক্লোজড' : 'Auto-Closed'}</span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                {lang === 'bn' ? 'আজ চালু' : 'Open Today'}
                              </span>
                            )}
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              ({day.entries.length} {lang === 'bn' ? 'টি ক্রয়' : 'entries'})
                            </span>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <div className="text-xs font-extrabold text-slate-900">{formatMoney(day.total)}</div>
                            <div className="text-[10px] font-semibold text-emerald-700">
                              {lang === 'bn' ? 'নগদ শোধ' : 'Cash Paid'}
                            </div>
                          </div>
                        </button>

                        {isOpen && (
                          <div className="border-t border-slate-100 bg-slate-50/70 divide-y divide-slate-100 px-3.5 py-1.5">
                            {day.entries.map((p) => (
                              <div key={p.id} className="py-2.5 flex items-start justify-between gap-2.5 text-xs">
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold text-slate-900">
                                    {p.supplierName} {p.company ? <span className="text-indigo-700">· {p.company}</span> : null}
                                  </div>
                                  {renderPurchaseItemsWithPhotos(p)}
                                </div>
                                <div className="text-right shrink-0 tabular-nums">
                                  <div className="font-bold text-slate-900">{formatMoney(p.totalAmount)}</div>
                                  <div className="text-[10px] text-emerald-700">
                                    {lang === 'bn' ? 'নগদ শোধ' : 'Cash Paid'}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Automatic Item-wise & Supplier-wise Summary */}
      {subTab === 'auto_summary' && (
        <div className="space-y-4">
          <div className="bg-white border-2 border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <BarChart3 className="w-4 h-4 text-indigo-700" />
                <span className="text-sm font-extrabold text-slate-900">
                  {lang === 'bn' ? 'অটো ক্রয় সামারি (আইটেম ও সাপ্লায়ার ওয়াইজ)' : 'Auto Purchase Summary (Item & Supplier)'}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex rounded-xl bg-slate-100 border border-slate-200 p-0.5 text-xs font-bold">
                  {(
                    [
                      { id: 'today', bn: 'আজকের', en: 'Today' },
                      { id: 'month', bn: 'মাসিক (অটো)', en: 'Monthly' },
                      { id: 'all', bn: 'সর্বমোট', en: 'All Time' },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setSummaryScope(sc.id)}
                      className={`px-2.5 py-1 rounded-lg transition-colors ${
                        summaryScope === sc.id ? 'bg-indigo-600 text-white' : 'text-slate-700'
                      }`}
                    >
                      {lang === 'bn' ? sc.bn : sc.en}
                    </button>
                  ))}
                </div>
                {summaryScope === 'month' && (
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value || currentMonth)}
                    className="min-h-[34px] px-2.5 rounded-xl border border-indigo-200 text-xs font-bold tabular-nums"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setShowPrinterModal(true)}
                  className="min-h-[34px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'প্রিন্ট / প্রিন্টার' : 'Print'}</span>
                </button>
              </div>
            </div>

            {/* Focus switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSummaryFocus('both')}
                  className={`px-3 py-1 rounded-lg font-bold border ${
                    summaryFocus === 'both' ? 'bg-slate-900 border-slate-900 text-white' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  {lang === 'bn' ? 'আইটেম + সাপ্লায়ার উভয়ই' : 'Both'}
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryFocus('items')}
                  className={`px-3 py-1 rounded-lg font-bold border flex items-center gap-1 ${
                    summaryFocus === 'items' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? `আইটেম ওয়াইজ (${autoSummaryData.itemRows.length})` : 'Item-Wise'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryFocus('suppliers')}
                  className={`px-3 py-1 rounded-lg font-bold border flex items-center gap-1 ${
                    summaryFocus === 'suppliers' ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? `সাপ্লায়ার ওয়াইজ (${autoSummaryData.supplierRows.length})` : 'Supplier-Wise'}</span>
                </button>
              </div>

              <div className="font-bold text-slate-700 tabular-nums">
                {lang === 'bn' ? 'মোট নগদ ক্রয়:' : 'Total Cash:'}{' '}
                <span className="text-indigo-700">{formatMoney(autoSummaryData.totalScopeAmount)}</span>
              </div>
            </div>
          </div>

          <div id="voucher-print-area" ref={summaryPrintRef} className="bg-white border border-slate-300 rounded-xl p-3 sm:p-4 space-y-4">
            {/* Item-Wise Auto Summary Table */}
            {(summaryFocus === 'both' || summaryFocus === 'items') && (
              <div className="bg-white border-2 border-emerald-200 rounded-2xl overflow-hidden shadow-xs">
                <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                  <span className="text-xs sm:text-sm font-extrabold text-emerald-950">
                    {lang === 'bn' ? '১. আইটেম / পণ্য ওয়াইজ অটো ক্রয় সামারি' : '1. Item-Wise Purchase Summary'}
                  </span>
                  <span className="text-[11px] font-bold text-emerald-800 tabular-nums">
                    {autoSummaryData.itemRows.length} {lang === 'bn' ? 'টি আইটেম' : 'items'}
                  </span>
                </div>
                {autoSummaryData.itemRows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {lang === 'bn' ? 'নির্বাচিত সময়ে কোনো পণ্য ক্রয় নেই।' : 'No purchased items in this period.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-[11px] font-bold text-slate-700">
                          <th className="py-2.5 px-3 text-left w-12">{lang === 'bn' ? 'নং' : '#'}</th>
                          <th className="py-2.5 px-3 text-left">{lang === 'bn' ? 'পণ্যের নাম' : 'Item Name'}</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">{lang === 'bn' ? 'মোট পরিমাণ' : 'Total Qty'}</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">{lang === 'bn' ? 'গড় দর' : 'Avg Rate'}</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">{lang === 'bn' ? 'মোট টাকা' : 'Total'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {autoSummaryData.itemRows.map((row, idx) => {
                          const visual = resolvePurchaseItemVisual(row.name);
                          return (
                            <tr key={`${row.name}-${idx}`} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-mono font-bold text-slate-500">{idx + 1}.</td>
                              <td className="py-2.5 px-3 font-bold text-slate-900">
                                <div className="flex items-center gap-2">
                                  <ProductThumb
                                    imageUrl={visual.imageUrl}
                                    name={row.name}
                                    category={visual.category}
                                    isCustomImage={visual.isCustomImage}
                                    size="sm"
                                  />
                                  <div className="min-w-0">
                                    <span>{row.name}</span>
                                    <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                                      ({row.purchaseCount} {lang === 'bn' ? 'বার' : 'x'})
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                                {row.qtyLabel}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                                {row.avgPrice > 0 ? formatMoney(row.avgPrice) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                                {formatMoney(row.totalAmount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Supplier-Wise Auto Summary Table */}
            {(summaryFocus === 'both' || summaryFocus === 'suppliers') && (
              <div className="bg-white border-2 border-indigo-200 rounded-2xl overflow-hidden shadow-xs">
                <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between">
                  <span className="text-xs sm:text-sm font-extrabold text-indigo-950">
                    {lang === 'bn' ? '২. সাপ্লায়ার ওয়াইজ অটো ক্রয় সামারি' : '2. Supplier-Wise Purchase Summary'}
                  </span>
                  <span className="text-[11px] font-bold text-indigo-800 tabular-nums">
                    {autoSummaryData.supplierRows.length} {lang === 'bn' ? 'জন সাপ্লায়ার' : 'suppliers'}
                  </span>
                </div>
                {autoSummaryData.supplierRows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {lang === 'bn' ? 'নির্বাচিত সময়ে কোনো সাপ্লায়ার ক্রয় নেই।' : 'No supplier purchases in this period.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {autoSummaryData.supplierRows.map((row, idx) => (
                      <div key={row.key} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-extrabold text-slate-900">
                            {idx + 1}. {row.supplierName} <span className="font-semibold text-indigo-700">· {row.company}</span>
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 break-words">
                            {lang === 'bn' ? 'ক্রয়কৃত পণ্য:' : 'Items:'} {row.itemsList || '—'}
                          </div>
                          <div className="text-[10px] text-slate-500 tabular-nums mt-0.5">
                            {row.purchaseCount} {lang === 'bn' ? 'টি চালান' : 'invoices'} · {row.phone}
                          </div>
                        </div>
                        <div className="text-left sm:text-right shrink-0 tabular-nums space-y-0.5">
                          <div className="font-extrabold text-slate-900">
                            {lang === 'bn' ? 'মোট ক্রয়:' : 'Total:'} {formatMoney(row.totalAmount)}
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-700">
                            {lang === 'bn' ? 'নগদ পরিশোধ' : 'Cash Paid'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Purchase History */}
      {subTab === 'history' && (
        <div className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
          {effectivePurchases.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {lang === 'bn' ? 'কোনো ক্রয়ের ইতিহাস নেই' : 'No purchase history'}
            </div>
          ) : (
            [...effectivePurchases]
              .sort((a, b) => b.date.localeCompare(a.date) || getTxTimestamp(b) - getTxTimestamp(a))
              .map((p) => {
                const pTime = formatTimeLabel(getTxTimestamp(p), lang);
                return (
                  <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900">
                        {p.supplierName} {p.company ? <span className="font-semibold text-indigo-700">· {p.company}</span> : null}
                      </div>
                      {renderPurchaseItemsWithPhotos(p)}
                      <div className="text-[11px] text-slate-500 tabular-nums mt-1">
                        {formatShortDateLabel(p.date)}{pTime ? ` · ${pTime}` : ''} · {p.phone}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-bold tabular-nums">{formatMoney(p.totalAmount)}</div>
                        <div className="text-xs tabular-nums text-emerald-700 font-semibold">
                          {lang === 'bn' ? 'নগদ পরিশোধ' : 'Cash Paid'}
                        </div>
                      </div>
                      {canManagePurchases && (
                        <button
                          type="button"
                          onClick={() => setPinDeletePurTarget(p)}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title={lang === 'bn' ? 'পিন দিয়ে এন্ট্রি মুছুন' : 'Delete purchase (PIN)'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
          )}
        </div>
      )}

      {/* Record New Purchase Modal with Smart Barcode & Product Picker */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-700 to-emerald-700 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">{lang === 'bn' ? 'নতুন ক্রয় এন্ট্রি (বারকোড ও অটো-স্টক)' : 'Record Purchase'}</h3>
                <p className="text-[11px] text-emerald-100">
                  {lang === 'bn'
                    ? 'প্রোডাক্টের নামে ক্লিক বা বারকোড স্ক্যান করলে নাম ও কোম্পানি অটো চলে আসবে'
                    : 'Tap product or scan barcode to auto-fill product & company'}
                </p>
              </div>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePurchase} className="p-5 space-y-4">
              {/* Smart Product Name & Barcode Scanner Box */}
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 border-2 border-indigo-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-indigo-950">
                    {lang === 'bn'
                      ? 'প্রোডাক্টের নাম / বারকোড স্ক্যান করুন *'
                      : 'Product Name / Scan Barcode *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingUnknownBarcode(null);
                      setUnknownImageUrl('');
                      setShowManualEntry((v) => !v);
                    }}
                    className="text-[11px] font-bold text-indigo-700 hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'নতুন পণ্য হাতে লিখুন' : 'Add Manual Product'}</span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={productQuery}
                      onFocus={() => setShowProductDropdown(true)}
                      onChange={(e) => {
                        setProductQuery(e.target.value);
                        setShowProductDropdown(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && productQuery.trim()) {
                          e.preventDefault();
                          handleBarcodeMatch(productQuery.trim());
                        }
                      }}
                      placeholder={
                        lang === 'bn'
                          ? 'এখানে ক্লিক করে পণ্য বাছাই করুন বা বারকোড স্ক্যান করুন...'
                          : 'Click to pick product or scan barcode...'
                      }
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-indigo-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="min-h-[42px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'স্ক্যানার' : 'Scan'}</span>
                  </button>
                </div>

                {showProductDropdown && (
                  <div className="bg-white border border-indigo-200 rounded-xl overflow-hidden shadow-md">
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-600">
                      <span>{lang === 'bn' ? 'বাংলাদেশি মুদি পণ্যের তালিকা (ক্লিক করলে অটো যোগ হবে)' : 'Select Product'}</span>
                      <button
                        type="button"
                        onClick={() => setShowProductDropdown(false)}
                        className="text-red-600 hover:underline"
                      >
                        {lang === 'bn' ? 'বন্ধ' : 'Close'}
                      </button>
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {filteredPickerItems.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-500">
                          {lang === 'bn' ? 'কোনো পণ্য মেলেনি — "নতুন পণ্য হাতে লিখুন" ব্যবহার করুন' : 'No matching products'}
                        </div>
                      ) : (
                        filteredPickerItems.map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() =>
                              addItemToPurchaseCart({
                                key: item.key,
                                productId: item.productId,
                                catalogId: item.catalogId,
                                name: item.name,
                                company: item.company,
                                barcode: item.barcode,
                                category: item.category,
                                unit: item.unit,
                                minStock: item.minStock,
                                purchasePrice: item.purchasePrice,
                                sellingPrice: item.sellingPrice,
                                defaultDiscount: item.defaultDiscount,
                                imageUrl: item.imageUrl,
                                isCustomImage: item.isCustomImage,
                              })
                            }
                            className="w-full px-3 py-2 text-left flex items-center justify-between gap-2.5 hover:bg-emerald-50 transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <ProductThumb
                                imageUrl={item.imageUrl}
                                name={item.name}
                                category={item.category}
                                isCustomImage={item.isCustomImage}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900 truncate">{item.name}</div>
                                <div className="text-[11px] text-indigo-700 font-semibold truncate">
                                  {item.company} · {getCategoryLabel(item.category, lang)}
                                  {item.barcode ? ` · ${item.barcode}` : ''}
                                </div>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-emerald-700 tabular-nums shrink-0">
                              {formatMoney(item.purchasePrice)}/{item.unit}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {(pendingUnknownBarcode || showManualEntry) && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                      <span>
                        {pendingUnknownBarcode
                          ? `নতুন বারকোড: ${pendingUnknownBarcode}`
                          : lang === 'bn'
                          ? 'নতুন পণ্যের বিবরণ লিখুন'
                          : 'Add New Product Details'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingUnknownBarcode(null);
                          setShowManualEntry(false);
                        }}
                        className="text-amber-700"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={unknownName}
                        onChange={(e) => setUnknownName(e.target.value)}
                        placeholder={lang === 'bn' ? 'পণ্যের নাম লিখুন *' : 'Product Name *'}
                        className="min-h-[36px] px-2.5 rounded-lg border border-amber-300 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={unknownCompany}
                        onChange={(e) => setUnknownCompany(e.target.value)}
                        placeholder={lang === 'bn' ? 'কোম্পানির নাম লিখুন' : 'Company Name'}
                        className="min-h-[36px] px-2.5 rounded-lg border border-amber-300 bg-white text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-amber-900 mb-0.5">{lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</label>
                        <select
                          value={unknownCategory}
                          onChange={(e) => setUnknownCategory(e.target.value)}
                          className="w-full min-h-[34px] px-2 rounded-lg border border-amber-300 bg-white text-xs"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>{lang === 'bn' ? c.bn : c.en}</option>
                          ))}
                          {savedCustomCategories.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                          <option value="__custom__">{lang === 'bn' ? '+ নিজে লিখুন (বাংলা/EN)' : '+ Custom Category'}</option>
                        </select>
                        {unknownCategory === '__custom__' && (
                          <input
                            type="text"
                            maxLength={40}
                            value={unknownCustomCategory}
                            onChange={(e) => setUnknownCustomCategory(e.target.value)}
                            placeholder={lang === 'bn' ? 'ক্যাটাগরি লিখুন...' : 'Type category...'}
                            className="mt-1 w-full min-h-[32px] px-2 rounded-lg border border-amber-300 bg-white text-xs"
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-[10px] text-amber-900 mb-0.5">{lang === 'bn' ? 'একক (কেজি/পিস/প্যাকেট/বোতল)' : 'Unit'}</label>
                        <input
                          type="text"
                          list="pur-units-list"
                          maxLength={30}
                          value={unknownUnit}
                          onChange={(e) => setUnknownUnit(e.target.value)}
                          placeholder={lang === 'bn' ? 'কেজি / পিস / প্যাকেট / বোতল' : 'kg / pcs / pack / bottle'}
                          className="w-full min-h-[34px] px-2 rounded-lg border border-amber-300 bg-white text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-amber-950 mb-0.5">
                          {lang === 'bn' ? `ক্রয়ের পরিমাণ (${unknownUnit || 'পিস'}) *` : `Purchased Qty (${unknownUnit || 'pcs'}) *`}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={unknownQty}
                          onChange={(e) => setUnknownQty(sanitizeFlexDecimalInput(e.target.value))}
                          placeholder={lang === 'bn' ? 'যেমন: ১০ বা 10' : 'e.g. 10'}
                          className="w-full min-h-[34px] px-2 rounded-lg border-2 border-emerald-400 bg-white text-xs font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-amber-900 mb-0.5">{lang === 'bn' ? 'ক্রয় মূল্য (৳)' : 'Buy Price'}</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={unknownBuyPrice}
                          onChange={(e) => setUnknownBuyPrice(sanitizeFlexDecimalInput(e.target.value))}
                          placeholder={lang === 'bn' ? 'যেমন: ১০০ বা 100' : '0'}
                          className="w-full min-h-[34px] px-2 rounded-lg border border-amber-300 bg-white text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-amber-900 mb-0.5">{lang === 'bn' ? 'বিক্রয় মূল্য (৳)' : 'Sell Price'}</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={unknownSellPrice}
                          onChange={(e) => setUnknownSellPrice(sanitizeFlexDecimalInput(e.target.value))}
                          placeholder={lang === 'bn' ? 'যেমন: ১২০ বা 120' : '0'}
                          className="w-full min-h-[34px] px-2 rounded-lg border border-amber-300 bg-white text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-amber-950 mb-0.5">
                          {lang === 'bn' ? 'কম স্টক সতর্ক সীমা' : 'Low Stock Alert'}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={unknownMinStock}
                          onChange={(e) => setUnknownMinStock(sanitizeFlexDecimalInput(e.target.value))}
                          placeholder={lang === 'bn' ? 'যেমন: ৫ বা 5' : 'e.g. 5'}
                          className="w-full min-h-[34px] px-2 rounded-lg border border-amber-400 bg-white text-xs font-bold tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-3 p-2.5 rounded-lg bg-white border border-amber-200">
                      <ProductThumb
                        imageUrl={unknownImageUrl || undefined}
                        name={unknownName || 'Product'}
                        category={unknownCategory}
                        isCustomImage={Boolean(unknownImageUrl)}
                        size="md"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="text-[11px] font-bold text-slate-700">
                          {lang === 'bn'
                            ? 'পণ্যের ছবি (ঐচ্ছিক — কোনো ছবি ডিফল্ট থাকবে না)'
                            : 'Product Photo (Optional — none selected by default)'}
                        </div>
                        <input
                          ref={unknownPhotoInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleUnknownPhotoChange}
                          className="hidden"
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => unknownPhotoInputRef.current?.click()}
                            className="min-h-[30px] px-2.5 rounded-lg bg-[#184453] hover:bg-[#14323A] text-white text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>{unknownImageUrl ? (lang === 'bn' ? 'ছবি পরিবর্তন' : 'Change Photo') : (lang === 'bn' ? 'ছবি দিন / ক্যামেরা' : 'Add Photo / Camera')}</span>
                          </button>
                          {unknownImageUrl && (
                            <button
                              type="button"
                              onClick={() => setUnknownImageUrl('')}
                              className="min-h-[30px] px-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold"
                            >
                              {lang === 'bn' ? 'সরান' : 'Remove'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label className="block text-[10px] text-amber-900 mb-0.5">
                          {lang === 'bn' ? 'বিক্রয়ের সময় ছাড় / ডিসকাউন্ট (৳)' : 'Default Sale Discount (৳)'}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={unknownDiscount}
                          onChange={(e) => setUnknownDiscount(sanitizeFlexDecimalInput(e.target.value))}
                          placeholder={lang === 'bn' ? 'ফাঁকা বা ০' : '0'}
                          className="w-full min-h-[34px] px-2.5 rounded-lg border border-amber-300 bg-white text-xs tabular-nums"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddUnknownOrManualProduct}
                        className="min-h-[34px] px-4 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                      >
                        {lang === 'bn' ? 'তালিকায় যোগ' : 'Add to List'}
                      </button>
                    </div>
                  </div>
                )}

                <input
                  ref={cartPhotoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCartItemPhotoChange}
                  className="hidden"
                />

                {purchaseCart.length > 0 && (
                  <div className="bg-white border border-indigo-200 rounded-xl divide-y divide-slate-100">
                    {purchaseCart.map((item, idx) => (
                      <div key={`${item.key}-${idx}`} className="p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <ProductThumb
                              imageUrl={item.imageUrl}
                              name={item.name}
                              category={item.category}
                              isCustomImage={item.isCustomImage}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span className="truncate">{item.name}</span>
                              </div>
                              <div className="text-[11px] font-semibold text-indigo-700 truncate">
                                {item.company}
                                {item.barcode ? ` · ${item.barcode}` : ''}
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCartPhotoTargetIdx(idx);
                                    cartPhotoInputRef.current?.click();
                                  }}
                                  className="px-2 py-0.5 rounded-md bg-[#184453]/10 hover:bg-[#184453]/20 text-[#184453] text-[10px] font-bold inline-flex items-center gap-1"
                                >
                                  <ImagePlus className="w-3 h-3" />
                                  <span>{item.imageUrl ? (lang === 'bn' ? 'ছবি বদলান' : 'Change Photo') : (lang === 'bn' ? 'ছবি যোগ করুন' : 'Add Photo')}</span>
                                </button>
                                {item.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateCartQtyOrPrice(idx, {
                                        imageUrl: '',
                                        isCustomImage: false,
                                        imageRemoved: true,
                                      })
                                    }
                                    className="px-1.5 py-0.5 rounded-md bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-bold"
                                  >
                                    {lang === 'bn' ? 'ছবি সরান' : 'Remove'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                              {formatMoney(item.qty * item.purchasePrice)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeCartItem(idx)}
                              className="p-1 text-slate-400 hover:text-red-600"
                              aria-label="Remove"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</label>
                            <input
                              type="text"
                              list="pur-cats-list"
                              maxLength={40}
                              value={
                                CATEGORIES.find((c) => c.id === item.category)
                                  ? lang === 'bn'
                                    ? CATEGORIES.find((c) => c.id === item.category)!.bn
                                    : CATEGORIES.find((c) => c.id === item.category)!.en
                                  : item.category
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                const matched = CATEGORIES.find(
                                  (c) => c.id === raw || c.bn === raw || c.en.toLowerCase() === raw.toLowerCase()
                                );
                                updateCartQtyOrPrice(idx, {
                                  category: matched ? matched.id : raw.slice(0, 40),
                                });
                              }}
                              className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'একক (বাংলা/EN)' : 'Unit'}</label>
                            <input
                              type="text"
                              list="pur-units-list"
                              maxLength={30}
                              value={item.unit}
                              onChange={(e) => updateCartQtyOrPrice(idx, { unit: e.target.value })}
                              className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'পরিমাণ' : 'Qty'} ({item.unit})</label>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextQty = Math.max(1, Number((item.qty - 1).toFixed(2)));
                                  updateCartQtyOrPrice(idx, { qty: nextQty, qtyText: String(nextQty) });
                                }}
                                className="w-7 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-700 shrink-0"
                              >
                                −
                              </button>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={item.qtyText}
                                onChange={(e) => {
                                  const clean = sanitizeFlexDecimalInput(e.target.value);
                                  updateCartQtyOrPrice(idx, { qtyText: clean, qty: parseFlexNumber(clean) });
                                }}
                                placeholder={lang === 'bn' ? 'পরিমাণ' : 'Qty'}
                                className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 text-xs font-bold text-center tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextQty = Number(((item.qty || 0) + 1).toFixed(2));
                                  updateCartQtyOrPrice(idx, { qty: nextQty, qtyText: String(nextQty) });
                                }}
                                className="w-7 h-8 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-extrabold text-emerald-700 shrink-0"
                              >
                                +
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'ক্রয় মূল্য (৳)' : 'Buy Price'}</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.buyPriceText}
                              onChange={(e) => {
                                const clean = sanitizeFlexDecimalInput(e.target.value);
                                updateCartQtyOrPrice(idx, { buyPriceText: clean, purchasePrice: parseFlexNumber(clean) });
                              }}
                              placeholder="0"
                              className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 text-xs font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'বিক্রয় মূল্য (৳)' : 'Sell Price'}</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.sellPriceText}
                              onChange={(e) => {
                                const clean = sanitizeFlexDecimalInput(e.target.value);
                                updateCartQtyOrPrice(idx, { sellPriceText: clean, sellingPrice: parseFlexNumber(clean) });
                              }}
                              placeholder="0"
                              className="w-full min-h-[32px] px-2 rounded-lg border border-emerald-300 bg-emerald-50/40 text-xs font-bold text-emerald-800 tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'কম স্টক সতর্ক সীমা' : 'Low Stock Alert'}</label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={item.minStockText}
                              onChange={(e) => {
                                const clean = sanitizeFlexDecimalInput(e.target.value);
                                updateCartQtyOrPrice(idx, {
                                  minStockText: clean,
                                  minStock: Math.max(0, Math.round(parseFlexNumber(clean))),
                                });
                              }}
                              placeholder="5"
                              className="w-full min-h-[32px] px-2 rounded-lg border border-amber-300 bg-amber-50/40 text-xs font-bold text-amber-900 tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'বিক্রয়ে ছাড় (৳)' : 'Sale Discount'}</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.discountText}
                              onChange={(e) => {
                                const clean = sanitizeFlexDecimalInput(e.target.value);
                                updateCartQtyOrPrice(idx, { discountText: clean, defaultDiscount: parseFlexNumber(clean) });
                              }}
                              placeholder="0"
                              className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Source Switcher: Supplier/Dealer OR Local Market */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-800">
                    {lang === 'bn' ? 'ক্রয়ের উৎস নির্বাচন করুন' : 'Purchase Source'}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPurchaseSource('supplier');
                        if (sName === 'লোকাল মার্কেট') {
                          setSName('');
                          setSCompany('');
                          setSPhone('');
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                        purchaseSource === 'supplier'
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {lang === 'bn' ? 'সাপ্লায়ার / ডিলার' : 'Supplier / Dealer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPurchaseSource('local_market');
                        setSName('লোকাল মার্কেট');
                        setSCompany('লোকাল মার্কেট / খুচরা বাজার');
                        setSPhone('N/A');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                        purchaseSource === 'local_market'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {lang === 'bn' ? 'খোলা মার্কেট / নগদ' : 'Open Market'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {purchaseSource === 'local_market'
                        ? lang === 'bn'
                          ? 'মার্কেট / বাজারের নাম *'
                          : 'Market Name *'
                        : lang === 'bn'
                        ? 'সাপ্লায়ার / ডিলার নাম *'
                        : 'Supplier / Dealer Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={sName}
                      onChange={(e) => setSName(e.target.value)}
                      placeholder={purchaseSource === 'local_market' ? 'যেমন: লোকাল মার্কেট / কারওয়ান বাজার' : 'যেমন: আব্দুল করিম'}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'কোম্পানি / বাজারের বিবরণ *' : 'Company / Market Info *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={sCompany}
                      onChange={(e) => setSCompany(e.target.value)}
                      placeholder={lang === 'bn' ? 'বারকোড স্ক্যানে অটো আসবে' : 'Auto-filled on scan'}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-300 bg-white text-sm font-semibold text-indigo-900"
                    />
                  </div>
                </div>

                <input
                  type="tel"
                  required={purchaseSource === 'supplier'}
                  value={sPhone}
                  onChange={(e) => setSPhone(e.target.value)}
                  placeholder={
                    purchaseSource === 'local_market'
                      ? lang === 'bn'
                        ? 'মোবাইল নম্বর (ঐচ্ছিক / N/A)'
                        : 'Phone (Optional / N/A)'
                      : lang === 'bn'
                      ? 'মোবাইল নম্বর *'
                      : 'Phone *'
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm tabular-nums"
                />
              </div>

              {purchaseCart.length === 0 && (
                <textarea
                  rows={2}
                  value={sItemsNote}
                  onChange={(e) => setSItemsNote(e.target.value)}
                  placeholder={lang === 'bn' ? 'ক্রয়কৃত পণ্যের অতিরিক্ত বিবরণ (ঐচ্ছিক)...' : 'Extra items note...'}
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                />
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'মোট ক্রয় বিল (৳ — নগদ পরিশোধ) *' : 'Total Cash Bill (৳) *'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={sTotal}
                  onChange={(e) => setSTotal(sanitizeFlexDecimalInput(e.target.value))}
                  placeholder={lang === 'bn' ? 'যেমন: ৫০০ বা 500' : 'Total'}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-emerald-300 bg-emerald-50/30 text-sm font-bold tabular-nums"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'সংরক্ষণ ও স্টক যোগ' : 'Save & Update Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            lang={lang}
            onDetected={handleBarcodeMatch}
            onClose={() => setShowScanner(false)}
          />
        </Suspense>
      )}

      <datalist id="pur-units-list">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <datalist id="pur-cats-list">
        {CATEGORIES.map((c) => (
          <option key={c.id} value={lang === 'bn' ? c.bn : c.en} />
        ))}
        {savedCustomCategories.map((cat) => (
          <option key={cat} value={cat} />
        ))}
      </datalist>

      <PrinterSelectModal
        open={showPrinterModal}
        onClose={() => setShowPrinterModal(false)}
        getSourceElement={() => summaryPrintRef.current}
        title={lang === 'bn' ? 'ক্রয় অটো সামারি রিপোর্ট' : 'Purchase Auto Summary Report'}
        defaultPaperSize="a4"
        lang={lang}
        onToast={(msg, type) => onToast(msg, type)}
      />

      <PinConfirmModal
        open={Boolean(pinDeletePurTarget)}
        expectedPin={store.ownerPin || ''}
        lang={lang}
        title={lang === 'bn' ? 'ক্রয় এন্ট্রি ডিলিট যাচাই' : 'Delete Purchase (PIN)'}
        description={
          pinDeletePurTarget
            ? lang === 'bn'
              ? `"${pinDeletePurTarget.supplierName}" (${formatMoney(pinDeletePurTarget.totalAmount)}) ক্রয় এন্ট্রি মুছতে মালিকের পুঁজি ও লাভের গোপন পিন দিন।`
              : `Enter Owner PIN to delete purchase entry.`
            : undefined
        }
        onConfirm={async () => {
          if (pinDeletePurTarget) {
            await handleDeletePurchaseEntry(pinDeletePurTarget);
          }
        }}
        onCancel={() => {
          setPinDeletePurTarget(null);
        }}
      />
    </div>
  );
};
