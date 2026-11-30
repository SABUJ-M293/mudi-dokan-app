import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { CheckCircle2, Plus, ScanBarcode, Search, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Language, Product, Purchase, StoreConfig, Supplier } from '../types';
import { CATEGORIES, UNITS, formatMoney, generateDocId, getCategoryLabel, getTodayISO } from '../i18n';
import { BD_GROCERY_CATALOG, CATEGORY_IMAGES } from '../data/bdGroceryCatalog';
import {
  detectCompanyFromBarcodePrefix,
  findMatchByBarcode,
  resolveProductDisplay,
  saveProductMetaOverride,
} from '../utils/productMeta';
import { ProductThumb } from './ProductThumb';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

interface Props {
  store: StoreConfig;
  products: Product[];
  suppliers: Supplier[];
  purchases: Purchase[];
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
  purchasePrice: number;
  buyPriceText: string;
  sellingPrice: number;
  sellPriceText: string;
  defaultDiscount: number;
  discountText: string;
  imageUrl: string;
  isCustomImage?: boolean;
}

export const PurchasesView: React.FC<Props> = ({
  store,
  products,
  suppliers,
  purchases,
  lang,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'suppliers' | 'history'>('suppliers');
  const [showModal, setShowModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [payingSupplier, setPayingSupplier] = useState<Supplier | null>(null);
  const [payAmt, setPayAmt] = useState('');

  // Purchase source & supplier fields
  const [purchaseSource, setPurchaseSource] = useState<'supplier' | 'local_market'>('supplier');
  const [selectedExistingSupId, setSelectedExistingSupId] = useState('');
  const [sName, setSName] = useState('');
  const [sCompany, setSCompany] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sItemsNote, setSItemsNote] = useState('');
  const [sTotal, setSTotal] = useState('');
  const [sPaid, setSPaid] = useState('');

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
  const [unknownBuyPrice, setUnknownBuyPrice] = useState('');
  const [unknownSellPrice, setUnknownSellPrice] = useState('');
  const [unknownDiscount, setUnknownDiscount] = useState('');

  const totalSupplierDue = suppliers.reduce((a, s) => a + s.dueAmount, 0);
  const totalPurchased = purchases.reduce((a, p) => a + p.totalAmount, 0);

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
          purchasePrice: item.purchasePrice,
          sellingPrice: item.sellingPrice,
          defaultDiscount: 0,
          imageUrl: CATEGORY_IMAGES[item.imageGroup],
        });
      }
    });

    return Array.from(map.values());
  }, [products, store.id]);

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
    entry: Omit<PurchaseLineItem, 'qty' | 'qtyText' | 'buyPriceText' | 'sellPriceText' | 'discountText'>
  ) => {
    setPurchaseCart((prev) => {
      const idx = prev.findIndex(
        (i) =>
          (entry.barcode && i.barcode === entry.barcode) ||
          i.name.trim().toLowerCase() === entry.name.trim().toLowerCase()
      );
      let next: PurchaseLineItem[];
      if (idx >= 0) {
        next = [...prev];
        const nextQty = Number((next[idx].qty + 1).toFixed(2));
        next[idx] = { ...next[idx], qty: nextQty, qtyText: String(nextQty) };
      } else {
        next = [
          ...prev,
          {
            ...entry,
            qty: 1,
            qtyText: '1',
            buyPriceText: entry.purchasePrice > 0 ? String(entry.purchasePrice) : '',
            sellPriceText: entry.sellingPrice > 0 ? String(entry.sellingPrice) : '',
            discountText: entry.defaultDiscount > 0 ? String(entry.defaultDiscount) : '',
          },
        ];
      }
      syncTotalFromCart(next);
      return next;
    });

    // Auto-fill Company field directly when a product is selected/scanned
    if (entry.company) {
      setSCompany((prev) => (prev.trim() ? prev : entry.company));
    }
    setProductQuery('');
    setShowProductDropdown(false);
  };

  const handleBarcodeMatch = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    setShowScanner(false);

    const matched = findMatchByBarcode(store.id, code, products);
    if (matched) {
      addItemToPurchaseCart({
        key: matched.productId || matched.catalogItem?.id || code,
        productId: matched.productId,
        catalogId: matched.catalogItem?.id,
        name: matched.name,
        company: matched.company,
        barcode: matched.barcode,
        category: matched.category,
        unit: matched.unit,
        purchasePrice: matched.purchasePrice,
        sellingPrice: matched.sellingPrice,
        defaultDiscount: matched.defaultDiscount || 0,
        imageUrl: matched.imageUrl,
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

    // Unknown barcode -> detect GS1 prefix & prompt quick inline entry
    const detectedCompany = detectCompanyFromBarcodePrefix(code);
    setPendingUnknownBarcode(code);
    setShowManualEntry(false);
    setUnknownName('');
    setUnknownCompany(detectedCompany);
    setUnknownBuyPrice('');
    setUnknownSellPrice('');
    setUnknownDiscount('');
    if (detectedCompany && purchaseSource === 'supplier') {
      setSCompany((prev) => (prev.trim() ? prev : detectedCompany));
    }
    onToast(
      lang === 'bn'
        ? `বারকোড (${code}) পাওয়া গেছে — একবার নাম, ক্যাটাগরি ও দাম লিখে যোগ করুন`
        : `Barcode (${code}) captured — enter details once`,
      'warning'
    );
  };

  const handleAddUnknownOrManualProduct = () => {
    if (!unknownName.trim()) return;
    const buy = Math.max(0, parseFlexNumber(unknownBuyPrice));
    const sellRaw = parseFlexNumber(unknownSellPrice);
    const sell = sellRaw > 0 ? sellRaw : Math.round(buy * 1.12);
    const disc = Math.max(0, parseFlexNumber(unknownDiscount));
    const comp =
      unknownCompany.trim() ||
      (purchaseSource === 'local_market' ? 'লোকাল মার্কেট' : sCompany.trim()) ||
      'বাংলাদেশ স্ট্যান্ডার্ড ব্র্যান্ড';
    const bc = pendingUnknownBarcode || '';
    const resolvedCategory =
      unknownCategory === '__custom__'
        ? unknownCustomCategory.trim().slice(0, 40) || 'others'
        : unknownCategory.trim().slice(0, 40) || 'others';
    const resolvedUnit = unknownUnit.trim().slice(0, 30) || (lang === 'bn' ? 'পিস' : 'pcs');

    addItemToPurchaseCart({
      key: `new_${bc || generateDocId('pitem')}`,
      name: unknownName.trim(),
      company: comp,
      barcode: bc,
      category: resolvedCategory,
      unit: resolvedUnit,
      purchasePrice: buy,
      sellingPrice: sell,
      defaultDiscount: disc,
      imageUrl: CATEGORY_IMAGES.tea_snacks,
    });
    if (purchaseSource === 'supplier') {
      setSCompany((prev) => prev.trim() || comp);
    }
    setPendingUnknownBarcode(null);
    setShowManualEntry(false);
    setUnknownName('');
    setUnknownCompany('');
    setUnknownCategory('others');
    setUnknownCustomCategory('');
    setUnknownBuyPrice('');
    setUnknownSellPrice('');
    setUnknownDiscount('');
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
    if (purchaseCart.some((i) => i.qty <= 0)) {
      onToast(
        lang === 'bn' ? 'প্রতিটি পণ্যের পরিমাণ ০-এর বেশি হতে হবে।' : 'Every item quantity must be greater than 0.',
        'warning'
      );
      return;
    }
    const cartSum = purchaseCart.reduce((acc, i) => acc + i.qty * i.purchasePrice, 0);
    const parsedTotal = parseFlexNumber(sTotal);
    const tot = parsedTotal > 0 ? parsedTotal : Number(cartSum.toFixed(2)) || 0;
    if (tot <= 0) {
      onToast(
        lang === 'bn' ? 'অন্তত ১টি পণ্য যোগ করুন বা মোট বিল লিখুন।' : 'Add at least 1 product or enter total bill.',
        'warning'
      );
      return;
    }

    const paid = Math.min(tot, Math.max(0, parseFlexNumber(sPaid)));
    const due = Math.max(0, Number((tot - paid).toFixed(2)));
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
        : purchaseCart.find((i) => i.company)?.company || 'স্থানীয় ডিলার / সরবরাহকারী');
    const resolvedPhone = sPhone.trim() ? bnToEnDigits(sPhone.trim()) : 'N/A';

    const itemsSummary =
      purchaseCart.length > 0
        ? purchaseCart
            .map((i) => `${i.name} (${i.qty} ${i.unit} × ৳${i.purchasePrice})`)
            .join(', ')
            .slice(0, 595)
        : sItemsNote.trim().slice(0, 595);

    if (!itemsSummary) {
      onToast(lang === 'bn' ? 'ক্রয়কৃত পণ্যের বিবরণ বা তালিকা দিন।' : 'Please add purchased products.', 'warning');
      return;
    }

    const mgrEmails = Array.from(new Set([store.ownerEmail, ...(store.managerEmails || [])])).slice(0, 10);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];

    const existingSup = suppliers.find(
      (s) =>
        s.id === selectedExistingSupId ||
        s.name.toLowerCase() === resolvedSupplierName.toLowerCase() ||
        (resolvedPhone !== 'N/A' && s.phone === resolvedPhone)
    );
    const supId = existingSup ? existingSup.id : generateDocId('sup');
    if (existingSup) {
      batch.update(doc(db, 'stores', store.id, 'suppliers', supId), {
        totalAmount: existingSup.totalAmount + tot,
        paidAmount: existingSup.paidAmount + paid,
        dueAmount: existingSup.dueAmount + due,
        updatedAt: ts,
      });
    } else {
      batch.set(doc(db, 'stores', store.id, 'suppliers', supId), {
        ownerUid: store.ownerUid,
        name: resolvedSupplierName,
        company: resolvedCompany,
        phone: resolvedPhone,
        totalAmount: tot,
        paidAmount: paid,
        dueAmount: due,
        managerEmails: mgrEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    const purId = generateDocId('pur');
    batch.set(doc(db, 'stores', store.id, 'purchases', purId), {
      ownerUid: store.ownerUid,
      date: getTodayISO(0),
      supplierId: supId,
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

    // Automatically update stock, sellingPrice, category, unit & defaultDiscount in Firestore + productMeta
    purchaseCart.forEach((item) => {
      const existingProd =
        (item.productId ? products.find((p) => p.id === item.productId) : undefined) ||
        products.find((p) => p.name.trim().toLowerCase() === item.name.trim().toLowerCase());

      if (existingProd) {
        const nextStock = Number((existingProd.stock + item.qty).toFixed(2));
        batch.update(doc(db, 'stores', store.id, 'products', existingProd.id), {
          stock: nextStock,
          category: (item.category || existingProd.category).trim().slice(0, 40),
          unit: (item.unit || existingProd.unit).trim().slice(0, 30),
          purchasePrice: item.purchasePrice > 0 ? item.purchasePrice : existingProd.purchasePrice,
          sellingPrice: item.sellingPrice > 0 ? item.sellingPrice : existingProd.sellingPrice,
          updatedAt: ts,
        });
        saveProductMetaOverride(store.id, existingProd.id, {
          company: item.company,
          barcode: item.barcode,
          imageUrl: item.isCustomImage ? item.imageUrl : undefined,
          defaultDiscount: item.defaultDiscount,
        });
        saveProductMetaOverride(store.id, item.name.trim().toLowerCase(), {
          company: item.company,
          barcode: item.barcode,
          imageUrl: item.isCustomImage ? item.imageUrl : undefined,
          defaultDiscount: item.defaultDiscount,
        });
      } else {
        const newProdId = item.catalogId || generateDocId('prod');
        batch.set(doc(db, 'stores', store.id, 'products', newProdId), {
          ownerUid: store.ownerUid,
          name: item.name,
          category: (item.category || 'others').trim().slice(0, 40),
          unit: (item.unit || 'পিস').trim().slice(0, 30),
          purchasePrice: item.purchasePrice,
          sellingPrice: item.sellingPrice > 0 ? item.sellingPrice : Math.round(item.purchasePrice * 1.12),
          stock: item.qty,
          minStock: 5,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
        saveProductMetaOverride(store.id, newProdId, {
          company: item.company,
          barcode: item.barcode,
          imageUrl: item.imageUrl,
          defaultDiscount: item.defaultDiscount,
        });
        saveProductMetaOverride(store.id, item.name.trim().toLowerCase(), {
          company: item.company,
          barcode: item.barcode,
          imageUrl: item.imageUrl,
          defaultDiscount: item.defaultDiscount,
        });
      }
    });

    try {
      await batch.commit();
      setShowModal(false);
      setPurchaseSource('supplier');
      setSelectedExistingSupId('');
      setSName('');
      setSCompany('');
      setSPhone('');
      setSItemsNote('');
      setSTotal('');
      setSPaid('');
      setPurchaseCart([]);
      setPendingUnknownBarcode(null);
      setShowManualEntry(false);
      onToast(
        purchaseCart.length > 0
          ? lang === 'bn'
            ? 'ক্রয় হিসাব, স্টক ও বিক্রয় ছাড় সফলভাবে সংরক্ষিত হয়েছে!'
            : 'Purchase, stock & POS discount updated!'
          : lang === 'bn'
          ? 'ক্রয় হিসাব সংরক্ষিত হয়েছে'
          : 'Purchase recorded'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/purchases/${purId}`);
    }
  };

  const handlePaySupplierDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSupplier) return;
    const amt = Math.min(payingSupplier.dueAmount, parseFlexNumber(payAmt));
    if (amt <= 0) return;

    const ts = serverTimestamp();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id, 'suppliers', payingSupplier.id), {
      paidAmount: payingSupplier.paidAmount + amt,
      dueAmount: Math.max(0, payingSupplier.dueAmount - amt),
      updatedAt: ts,
    });
    try {
      await batch.commit();
      setPayingSupplier(null);
      setPayAmt('');
      onToast(lang === 'bn' ? 'সাপ্লায়ার বাকি পরিশোধ হয়েছে' : 'Supplier due paid');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/suppliers/${payingSupplier.id}`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Colorful Bordered Top Summary Dashboard for Purchases & Suppliers */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white border-2 border-blue-400 rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-bold text-blue-100">{lang === 'bn' ? 'মোট ক্রয়' : 'Total Purchased'}</div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums">{formatMoney(totalPurchased)}</div>
          <div className="mt-1 text-[11px] font-semibold text-blue-100">
            {purchases.length} {lang === 'bn' ? 'টি ক্রয় এন্ট্রি' : 'purchase entries'}
          </div>
        </div>

        <div className="bg-gradient-to-br from-red-600 to-rose-700 text-white border-2 border-red-400 rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-bold text-red-100">{lang === 'bn' ? 'সাপ্লায়ার বাকি (দেনা)' : 'Supplier Due'}</div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums">{formatMoney(totalSupplierDue)}</div>
          <div className="mt-1 text-[11px] font-semibold text-red-100">
            {lang === 'bn' ? 'মোট পরিশোধযোগ্য দেনা' : 'Total payable due'}
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white border-2 border-emerald-400 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm">
          <div>
            <div className="text-xs font-bold text-emerald-100">{lang === 'bn' ? 'সাপ্লায়ার সংখ্যা' : 'Suppliers'}</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">{suppliers.length}</div>
          </div>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="min-h-[44px] px-4 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 border-2 border-yellow-200 text-xs font-extrabold flex items-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? 'নতুন ক্রয়' : 'Record Purchase'}</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/80 border border-slate-300">
        <button
          onClick={() => setSubTab('suppliers')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            subTab === 'suppliers' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
          }`}
        >
          {lang === 'bn' ? 'সাপ্লায়ার খাতা' : 'Supplier Ledger'}
        </button>
        <button
          onClick={() => setSubTab('history')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            subTab === 'history' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
          }`}
        >
          {lang === 'bn' ? 'ক্রয়ের ইতিহাস' : 'Purchase History'}
        </button>
      </div>

      {/* List */}
      <div className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
        {subTab === 'suppliers'
          ? suppliers.map((s) => (
              <div key={s.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {s.name} <span className="font-semibold text-indigo-700">· {s.company}</span>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {s.phone} · {lang === 'bn' ? 'মোট' : 'Total'}: {formatMoney(s.totalAmount)} · {lang === 'bn' ? 'জমা' : 'Paid'}: {formatMoney(s.paidAmount)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-sm font-bold tabular-nums ${s.dueAmount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {formatMoney(s.dueAmount)}
                  </span>
                  {s.dueAmount > 0 && (
                    <button
                      onClick={() => {
                        setPayingSupplier(s);
                        setPayAmt(String(s.dueAmount));
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      {lang === 'bn' ? 'পরিশোধ' : 'Pay Due'}
                    </button>
                  )}
                </div>
              </div>
            ))
          : [...purchases]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((p) => (
                <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {p.supplierName} <span className="font-semibold text-indigo-700">· {p.company}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{p.items}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">{p.date} · {p.phone}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold tabular-nums">{formatMoney(p.totalAmount)}</div>
                    <div className={`text-xs tabular-nums ${p.dueAmount > 0 ? 'text-red-600 font-semibold' : 'text-emerald-700'}`}>
                      {lang === 'bn' ? 'জমা' : 'Paid'}: {formatMoney(p.paidAmount)}
                      {p.dueAmount > 0 ? ` · ${lang === 'bn' ? 'বাকি' : 'Due'}: ${formatMoney(p.dueAmount)}` : ''}
                    </div>
                  </div>
                </div>
              ))}
      </div>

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

                {/* Searchable Product List Dropdown with Images & Company Names */}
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

                {/* Quick Entry for Unknown Scanned Barcode OR Manual Product */}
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
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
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
                        <label className="block text-[10px] text-amber-900 mb-0.5">{lang === 'bn' ? 'একক (বাংলা/ইংরেজি)' : 'Unit'}</label>
                        <input
                          type="text"
                          list="pur-units-list"
                          maxLength={30}
                          value={unknownUnit}
                          onChange={(e) => setUnknownUnit(e.target.value)}
                          placeholder={lang === 'bn' ? 'পিস / কেজি / pcs' : 'pcs / kg'}
                          className="w-full min-h-[34px] px-2 rounded-lg border border-amber-300 bg-white text-xs"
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

                {/* Added Scanned/Selected Purchase Items List with Category, Unit, Buy/Sell Price & Default Discount */}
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
                              className="w-full min-h-[32px] px-2 rounded-lg border border-amber-300 bg-amber-50/40 text-xs font-bold text-amber-800 tabular-nums"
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
                        setSelectedExistingSupId('');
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
                      {lang === 'bn' ? 'লোকাল মার্কেট' : 'Local Market'}
                    </button>
                  </div>
                </div>

                {purchaseSource === 'supplier' && suppliers.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {lang === 'bn' ? 'পূর্বের ডিলার/সাপ্লায়ার থেকে বাছাই (বা নিচে নতুন লিখুন)' : 'Quick Pick Existing Supplier'}
                    </label>
                    <select
                      value={selectedExistingSupId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedExistingSupId(id);
                        const sup = suppliers.find((s) => s.id === id);
                        if (sup) {
                          setSName(sup.name);
                          setSCompany(sup.company);
                          setSPhone(sup.phone);
                        }
                      }}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                    >
                      <option value="">{lang === 'bn' ? '-- নতুন ডিলার / সাপ্লায়ার --' : '-- New Supplier --'}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.company}) · {s.phone}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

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
                      onChange={(e) => {
                        setSName(e.target.value);
                        if (selectedExistingSupId) setSelectedExistingSupId('');
                      }}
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'মোট বিল (৳) *' : 'Total Bill (৳) *'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={sTotal}
                    onChange={(e) => setSTotal(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder={lang === 'bn' ? 'যেমন: ৫০০ বা 500' : 'Total'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'পরিশোধ (৳)' : 'Paid (৳)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={sPaid}
                    onChange={(e) => setSPaid(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder={lang === 'bn' ? 'জমা লিখুন (বাংলা/EN)' : 'Paid'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
                  />
                </div>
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
        <BarcodeScannerModal
          lang={lang}
          onDetected={handleBarcodeMatch}
          onClose={() => setShowScanner(false)}
        />
      )}

      {payingSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setPayingSupplier(null)}>
          <div className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center">
              <h3 className="text-sm font-bold">{payingSupplier.name}</h3>
              <button onClick={() => setPayingSupplier(null)} className="w-8 h-8 rounded-lg">✕</button>
            </div>
            <form onSubmit={handlePaySupplierDue} className="p-5 space-y-4">
              <div className="text-xs text-slate-600">
                {lang === 'bn' ? 'বাকি' : 'Due'}: <strong className="text-red-600 tabular-nums">{formatMoney(payingSupplier.dueAmount)}</strong>
              </div>
              <input
                type="text"
                inputMode="decimal"
                required
                value={payAmt}
                onChange={(e) => setPayAmt(sanitizeFlexDecimalInput(e.target.value))}
                placeholder={lang === 'bn' ? 'টাকা লিখুন (বাংলা/EN)' : 'Amount'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
              />
              <button type="submit" className="w-full min-h-[42px] rounded-xl bg-emerald-600 text-white text-xs font-bold">{lang === 'bn' ? 'পরিশোধ করুন' : 'Confirm Payment'}</button>
            </form>
          </div>
        </div>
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
      </datalist>
    </div>
  );
};
