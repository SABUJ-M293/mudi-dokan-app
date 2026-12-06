import React, { Suspense, lazy, useRef, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { DownloadCloud, Edit2, ImagePlus, Plus, ScanBarcode, Search, Tag, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import { syncSharedProductMetaNote } from '../utils/customerArchive';
import { Language, Product, StoreConfig, UserRole } from '../types';
import { CATEGORIES, UNITS, formatMoney, generateDocId, getCategoryLabel } from '../i18n';
import { BD_GROCERY_CATALOG, CATEGORY_IMAGES } from '../data/bdGroceryCatalog';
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
import { PinConfirmModal } from './PinConfirmModal';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

const BarcodeScannerModal = lazy(() =>
  import('./BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);

interface Props {
  store: StoreConfig;
  products: Product[];
  userRole: UserRole;
  lang: Language;
  onToast: (msg: string) => void;
}

export const InventoryView: React.FC<Props> = ({ store, products, userRole, lang, onToast }) => {
  const canManageStock = userRole === 'owner' || userRole === 'manager';
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [importingCatalog, setImportingCatalog] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [category, setCategory] = useState('rice');
  const [customCategory, setCustomCategory] = useState('');
  const [unit, setUnit] = useState(lang === 'bn' ? 'কেজি' : 'kg');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [defaultDiscount, setDefaultDiscount] = useState('');
  const [stock, setStock] = useState('');
  const [minStock, setMinStock] = useState('5');

  const openModal = (p?: Product) => {
    if (p) {
      const meta = resolveProductDisplay(store.id, p);
      const isPresetCat = CATEGORIES.some((c) => c.id === p.category);
      setEditing(p);
      setName(p.name);
      setCompany(meta.company);
      setBarcode(meta.barcode);
      setImageUrl(meta.isCustomImage ? meta.imageUrl : '');
      if (isPresetCat) {
        setCategory(p.category);
        setCustomCategory('');
      } else {
        setCategory('__custom__');
        setCustomCategory(p.category);
      }
      setUnit(p.unit);
      setPurchasePrice(String(p.purchasePrice));
      setSellingPrice(String(p.sellingPrice));
      setDefaultDiscount(meta.defaultDiscount ? String(meta.defaultDiscount) : '');
      setStock(String(p.stock));
      setMinStock(String(p.minStock));
    } else {
      setEditing(null);
      setName('');
      setCompany('');
      setBarcode('');
      setImageUrl('');
      setCategory('rice');
      setCustomCategory('');
      setUnit(lang === 'bn' ? 'কেজি' : 'kg');
      setPurchasePrice('');
      setSellingPrice('');
      setDefaultDiscount('');
      setStock('');
      setMinStock('5');
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setShowModal(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressProductImageFile(file);
      setImageUrl(compressed);
    } catch {
      onToast(lang === 'bn' ? 'ছবি লোড করা যায়নি' : 'Failed to load photo');
    }
  };

  const handleBarcodeDetectedInModal = (rawCode: string) => {
    const code = normalizeScannedBarcodeText(rawCode);
    setShowScanner(false);
    if (!code) return;
    setBarcode(code);
    const matched = findMatchByBarcode(store.id, code, products);
    if (matched) {
      if (!name.trim()) setName(matched.name);
      if (!company.trim()) setCompany(matched.company);
      setCategory(matched.category);
      setUnit(matched.unit);
      if (!purchasePrice) setPurchasePrice(String(matched.purchasePrice));
      if (!sellingPrice) setSellingPrice(String(matched.sellingPrice));
      onToast(`${matched.name} (${matched.company}) — স্ক্যান সফল!`);
    } else {
      const detectedCompany = detectCompanyFromBarcodePrefix(code);
      if (detectedCompany && !company.trim()) {
        setCompany(detectedCompany);
      }
      if (!name.trim() && isReadableProductLabel(code)) {
        setName(code);
      }
      onToast(lang === 'bn' ? `বারকোড যুক্ত হয়েছে: ${code}` : `Barcode captured: ${code}`);
    }
  };

  const handleImportBangladeshiCatalog = async () => {
    if (importingCatalog || !canManageStock) return;
    setImportingCatalog(true);

    const existingNames = new Set(products.map((p) => p.name.trim().toLowerCase()));
    const existingIds = new Set(products.map((p) => p.id));
    const missing = BD_GROCERY_CATALOG.filter(
      (item) => !existingIds.has(item.id) && !existingNames.has(item.name.trim().toLowerCase())
    );

    if (missing.length === 0) {
      setImportingCatalog(false);
      onToast(lang === 'bn' ? 'বাংলাদেশের সকল ক্যাটালগ পণ্য আগেই যুক্ত আছে!' : 'All catalog items already added!');
      return;
    }

    try {
      const ts = serverTimestamp();
      const { authorizedEmails: authEmails } = getStoreEmailLists(store);
      const chunkSize = 40;
      for (let i = 0; i < missing.length; i += chunkSize) {
        const batch = writeBatch(db);
        const chunk = missing.slice(i, i + chunkSize);
        chunk.forEach((item) => {
          batch.set(doc(db, 'stores', store.id, 'products', item.id), {
            ownerUid: store.ownerUid,
            name: item.name,
            category: item.category,
            unit: item.unit,
            purchasePrice: item.purchasePrice,
            sellingPrice: item.sellingPrice,
            stock: 15,
            minStock: item.minStock,
            authorizedEmails: authEmails,
            createdAt: ts,
            updatedAt: ts,
          });
          saveProductMetaOverride(store.id, item.id, {
            company: item.company,
            barcode: item.barcode,
            imageUrl: CATEGORY_IMAGES[item.imageGroup],
          });
        });
        await batch.commit();
      }
      onToast(
        lang === 'bn'
          ? `বাংলাদেশের ${missing.length}টি নতুন মুদি পণ্য ছবিসহ যুক্ত হয়েছে!`
          : `Imported ${missing.length} Bangladeshi grocery products!`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/products/importCatalog`);
    } finally {
      setImportingCatalog(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const ts = serverTimestamp();
    const cleanName = name.trim();
    const resolvedCategory =
      (category === '__custom__' ? customCategory : category).trim().slice(0, 40) || 'others';
    const resolvedUnit = unit.trim().slice(0, 30) || (lang === 'bn' ? 'পিস' : 'pcs');
    const parsedMinStock = Math.round(parseFlexNumber(minStock));
    const payload = {
      name: cleanName,
      category: resolvedCategory,
      unit: resolvedUnit,
      purchasePrice: Math.max(0, parseFlexNumber(purchasePrice)),
      sellingPrice: Math.max(0, parseFlexNumber(sellingPrice)),
      stock: Math.max(0, parseFlexNumber(stock)),
      minStock: minStock.trim() ? Math.max(0, parsedMinStock) : 5,
      updatedAt: ts,
    };

    try {
      const targetId = editing ? editing.id : generateDocId('prod');
      if (editing) {
        await updateDoc(doc(db, 'stores', store.id, 'products', targetId), payload);
      } else {
        await setDoc(doc(db, 'stores', store.id, 'products', targetId), {
          ownerUid: store.ownerUid,
          authorizedEmails: getStoreEmailLists(store).authorizedEmails,
          ...payload,
          createdAt: ts,
        });
      }
      const discVal = Math.max(0, parseFlexNumber(defaultDiscount));
      const cleanBarcode = normalizeScannedBarcodeText(barcode);
      const metaPayload = {
        name: cleanName,
        company: company.trim(),
        barcode: cleanBarcode,
        category: resolvedCategory,
        unit: resolvedUnit,
        purchasePrice: payload.purchasePrice,
        sellingPrice: payload.sellingPrice,
        imageUrl: imageUrl.trim(),
        defaultDiscount: discVal,
      };
      saveProductMetaOverride(store.id, targetId, metaPayload);
      saveProductMetaOverride(store.id, cleanName.toLowerCase(), metaPayload);
      void syncSharedProductMetaNote(store, targetId, metaPayload);
      if (cleanBarcode) {
        const bcKey = `bc_${bnToEnDigits(cleanBarcode).toLowerCase()}`;
        saveProductMetaOverride(store.id, bcKey, metaPayload);
        void syncSharedProductMetaNote(store, bcKey, metaPayload);
      }
      setShowModal(false);
      onToast(lang === 'bn' ? 'পণ্য সংরক্ষিত হয়েছে' : 'Product saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/products`);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'stores', store.id, 'products', deleteTarget.id));
      setDeleteTarget(null);
      onToast(lang === 'bn' ? 'পণ্য মুছে ফেলা হয়েছে' : 'Product deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/products/${deleteTarget.id}`);
    }
  };

  const customCategories = Array.from(
    new Set(
      products
        .map((p) => p.category)
        .filter((cat) => Boolean(cat) && !CATEGORIES.some((c) => c.id === cat))
    )
  );

  const filtered = products.filter((p) => {
    const meta = resolveProductDisplay(store.id, p);
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      meta.company.toLowerCase().includes(q) ||
      (meta.barcode && meta.barcode.includes(q));
    const matchCat = catFilter === 'all' || p.category === catFilter;
    const matchLow = !lowOnly || p.stock <= p.minStock;
    return matchSearch && matchCat && matchLow;
  });

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'পণ্যের নাম, কোম্পানি বা বারকোড খুঁজুন...' : 'Search name, company or barcode...'}
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setLowOnly((v) => !v)}
            className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap ${
              lowOnly ? 'bg-amber-100 border-amber-400 text-amber-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {lang === 'bn' ? 'কম স্টক' : 'Low Stock'}
          </button>
        </div>

        {canManageStock && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importingCatalog}
              onClick={handleImportBangladeshiCatalog}
              className="min-h-[42px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <DownloadCloud className="w-4 h-4" />
              <span>
                {importingCatalog
                  ? lang === 'bn'
                    ? 'যোগ হচ্ছে...'
                    : 'Importing...'
                  : lang === 'bn'
                  ? 'বাংলাদেশি পণ্য লিস্ট আপলোড (৬০+)'
                  : 'Import BD Grocery Catalog'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => openModal()}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'bn' ? 'নতুন পণ্য যোগ' : 'Add Product'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Category List + Product List Layout (No Grid Table Boxes) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Category List (Left 4 cols on desktop) */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-emerald-600" />
              <span>{lang === 'bn' ? 'প্রোডাক্ট ক্যাটাগরি লিস্ট' : 'Category List'}</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums">{CATEGORIES.length}</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            <button
              type="button"
              onClick={() => setCatFilter('all')}
              className={`w-full px-4 py-2.5 text-left text-xs flex items-center justify-between transition-colors ${
                catFilter === 'all'
                  ? 'bg-emerald-600 text-white font-bold'
                  : 'text-slate-700 hover:bg-slate-50 font-medium'
              }`}
            >
              <span>{lang === 'bn' ? 'সকল ক্যাটাগরি' : 'All Categories'}</span>
              <span className="tabular-nums">{products.length}</span>
            </button>
            {CATEGORIES.map((c) => {
              const count = products.filter((p) => p.category === c.id).length;
              const active = catFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatFilter(c.id)}
                  className={`w-full px-4 py-2.5 text-left text-xs flex items-center justify-between transition-colors ${
                    active
                      ? 'bg-emerald-600 text-white font-bold'
                      : 'text-slate-700 hover:bg-emerald-50/70 font-medium'
                  }`}
                >
                  <span>{lang === 'bn' ? c.bn : c.en}</span>
                  <span className="tabular-nums">{count}</span>
                </button>
              );
            })}
            {customCategories.map((cat) => {
              const count = products.filter((p) => p.category === cat).length;
              const active = catFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  className={`w-full px-4 py-2.5 text-left text-xs flex items-center justify-between transition-colors ${
                    active
                      ? 'bg-emerald-600 text-white font-bold'
                      : 'text-slate-700 hover:bg-emerald-50/70 font-medium'
                  }`}
                >
                  <span className="truncate">{cat}</span>
                  <span className="tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Product List (Right 8 cols on desktop) */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">
              {lang === 'bn' ? 'প্রোডাক্ট লিস্ট (ছবি ও কোম্পানিসহ)' : 'Product List'}
            </span>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              {filtered.length} {lang === 'bn' ? 'টি পণ্য' : 'items'}
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 space-y-3">
              <div>{lang === 'bn' ? 'এই ক্যাটাগরিতে কোনো পণ্য পাওয়া যায়নি' : 'No products found'}</div>
              {canManageStock && (
                <button
                  type="button"
                  onClick={handleImportBangladeshiCatalog}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'বাংলাদেশি পণ্য লিস্ট আপলোড করুন' : 'Import Bangladeshi Grocery List'}
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((p) => {
                const meta = resolveProductDisplay(store.id, p);
                const low = p.stock <= p.minStock;
                return (
                  <div
                    key={p.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <ProductThumb
                        imageUrl={meta.imageUrl}
                        name={p.name}
                        category={p.category}
                        packBadge={meta.packBadge}
                        accentBg={meta.accentBg}
                        isCustomImage={meta.isCustomImage}
                        size="lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-slate-900 truncate">{p.name}</div>
                        <div className="text-xs text-slate-600 mt-0.5 truncate">
                          <span className="font-semibold text-indigo-700">{meta.company}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{getCategoryLabel(p.category, lang)}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 tabular-nums">
                          {meta.barcode && <span className="font-mono text-slate-500">BC: {meta.barcode}</span>}
                          {canManageStock && (
                            <span>
                              {lang === 'bn' ? 'ক্রয়' : 'Buy'}: {formatMoney(p.purchasePrice)}
                            </span>
                          )}
                          <span className="font-bold text-emerald-700">
                            {lang === 'bn' ? 'বিক্রয়' : 'Sell'}: {formatMoney(p.sellingPrice)}/{p.unit}
                          </span>
                          {meta.defaultDiscount > 0 && (
                            <span className="font-bold text-amber-700">
                              {lang === 'bn' ? 'ছাড়' : 'Disc'}: {formatMoney(meta.defaultDiscount)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-16 sm:pl-0">
                      <div className="text-left sm:text-right">
                        <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'বর্তমান স্টক' : 'Stock'}</div>
                        <div className={`text-sm font-bold tabular-nums ${low ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {p.stock} {p.unit}
                        </div>
                      </div>

                      {canManageStock && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openModal(p)}
                            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                            aria-label="Edit"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="p-2 rounded-lg border border-red-200 hover:bg-red-50 text-red-600"
                            aria-label="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? (lang === 'bn' ? 'পণ্য সম্পাদনা' : 'Edit Product') : lang === 'bn' ? 'নতুন পণ্য যোগ' : 'Add Product'}
              </h3>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              {/* Barcode + Scan */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'বারকোড নম্বর (স্ক্যান করুন অথবা লিখুন)' : 'Barcode (Scan or Enter)'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="8941100101011"
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'পণ্যের নাম *' : 'Product Name *'}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: রূপচাঁদা সয়াবিন তেল (১ লিটার)' : 'Product name'}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'কোম্পানির নাম' : 'Company / Brand Name'}</label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: সিটি গ্রুপ (তীর), স্কয়ার (রাঁধুনি), প্রাণ' : 'Brand / Company'}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              {/* Photo Upload */}
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <ProductThumb
                  imageUrl={imageUrl || undefined}
                  name={name || 'Product'}
                  category={category}
                  isCustomImage={Boolean(imageUrl)}
                  size="lg"
                />
                <div className="flex-1 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700">{lang === 'bn' ? 'পণ্যের ছবি' : 'Product Photo'}</div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[34px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ছবি আপলোড / ক্যামেরা' : 'Upload / Camera'}</span>
                    </button>
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-xs font-bold text-red-700"
                      >
                        {lang === 'bn' ? 'ছবি সরান' : 'Remove'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white">
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{lang === 'bn' ? c.bn : c.en}</option>
                    ))}
                    <option value="__custom__">{lang === 'bn' ? '+ নিজে লিখুন (বাংলা/EN)' : '+ Custom Category'}</option>
                  </select>
                  {category === '__custom__' && (
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={customCategory}
                      onChange={(e) => setCustomCategory(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: গৃহস্থালি / কসমেটিক্স' : 'Type category name...'}
                      className="mt-1.5 w-full min-h-[38px] px-3 rounded-xl border border-emerald-300 bg-white text-sm"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'একক (বাংলা/ইংরেজি)' : 'Unit'}</label>
                  <input
                    type="text"
                    list="inv-units-list"
                    required
                    maxLength={30}
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder={lang === 'bn' ? 'পিস / কেজি / pcs' : 'kg / pcs'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ক্রয় মূল্য (৳) *' : 'Buy Price *'}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'বিক্রয় মূল্য (৳) *' : 'Sell Price *'}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'বিক্রয়ে ছাড় (৳)' : 'Sale Disc (৳)'}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={defaultDiscount}
                    onChange={(e) => setDefaultDiscount(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-amber-300 bg-amber-50/40 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'স্টক পরিমাণ *' : 'Stock *'}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={stock}
                    onChange={(e) => setStock(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder="0"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'সতর্কতা সীমা' : 'Min Alert'}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={minStock}
                    onChange={(e) => setMinStock(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder="5"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowModal(false)} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
                <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">{lang === 'bn' ? 'সংরক্ষণ' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            lang={lang}
            onDetected={handleBarcodeDetectedInModal}
            onClose={() => setShowScanner(false)}
          />
        </Suspense>
      )}

      <PinConfirmModal
        open={Boolean(deleteTarget)}
        title={lang === 'bn' ? 'পণ্য ডিলিট সিকিউরিটি' : 'Confirm Product Delete'}
        description={
          deleteTarget
            ? lang === 'bn'
              ? `"${deleteTarget.name}" স্টক তালিকা থেকে মুছে ফেলতে মালিকের পুঁজি ও লাভ সিকিউরিটি পিন দিন।`
              : `Enter Owner Security PIN to delete "${deleteTarget.name}".`
            : ''
        }
        expectedPin={store.ownerPin || '1234'}
        lang={lang}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <datalist id="inv-units-list">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </div>
  );
};
