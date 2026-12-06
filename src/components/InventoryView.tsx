import React, { Suspense, lazy, useMemo, useRef, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  Edit2,
  ImagePlus,
  Layers,
  Package,
  Plus,
  ScanBarcode,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import { syncSharedProductMetaNote } from '../utils/customerArchive';
import { Language, Product, StoreConfig, UserRole } from '../types';
import { CATEGORIES, UNITS, formatMoney, generateDocId, getCategoryLabel } from '../i18n';
import {
  BD_GROCERY_CATALOG,
  BRAND_COMPANY_GROUPS,
  CATEGORY_IMAGES,
  CATEGORY_MARKET_META,
  LOCAL_PRODUCT_CATEGORIES,
  MasterGroceryItem,
  getImageGroupForCategory,
  inferProductOriginType,
  matchesCategorySubFilter,
  resolveBrandCompanyGroup,
} from '../data/bdGroceryCatalog';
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

type OriginTab = null | 'brand' | 'local';
type BrandBrowseMode = 'company' | 'category';
type ListMode = 'browse' | 'all_stock' | 'low_stock';

export const InventoryView: React.FC<Props> = ({ store, products, userRole, lang, onToast }) => {
  const canManageStock = userRole === 'owner' || userRole === 'manager';
  const [search, setSearch] = useState('');
  const [originTab, setOriginTab] = useState<OriginTab>(null);
  const [brandBrowseMode, setBrandBrowseMode] = useState<BrandBrowseMode>('category');
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedLocalGroupId, setSelectedLocalGroupId] = useState<string | null>(null);
  const [subFilter, setSubFilter] = useState<string>('all');
  const [companyFilter, setCompanyFilter] = useState<string>('all');
  const [listMode, setListMode] = useState<ListMode>('browse');

  const [editing, setEditing] = useState<Product | null>(null);
  const [prefillCatalogId, setPrefillCatalogId] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [quickStockInputs, setQuickStockInputs] = useState<Record<string, string>>({});
  const [savingQuickId, setSavingQuickId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [productOrigin, setProductOrigin] = useState<'brand' | 'local'>('brand');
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

  const getCatalogItemOrigin = (item: MasterGroceryItem): 'brand' | 'local' =>
    item.productType || inferProductOriginType(item.name, item.company);

  const openModal = (
    p?: Product,
    opts?: { defaultCat?: string; defaultOrigin?: 'brand' | 'local'; defaultCompany?: string }
  ) => {
    setPrefillCatalogId(null);
    if (p) {
      const meta = resolveProductDisplay(store.id, p);
      const isPresetCat = CATEGORIES.some((c) => c.id === p.category);
      setEditing(p);
      setProductOrigin(meta.productType);
      setName(p.name);
      setCompany(meta.company === 'খোলা / লোকাল বাজার' ? '' : meta.company);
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
      const resolvedOrigin: 'brand' | 'local' =
        opts?.defaultOrigin || (originTab === 'local' ? 'local' : 'brand');
      const localGroupCat = selectedLocalGroupId
        ? LOCAL_PRODUCT_CATEGORIES.find((g) => g.id === selectedLocalGroupId)?.categories[0]
        : undefined;
      const targetCat = opts?.defaultCat || selectedCategory || localGroupCat || 'rice';
      const isPresetCat = CATEGORIES.some((c) => c.id === targetCat);
      setEditing(null);
      setProductOrigin(resolvedOrigin);
      setName('');
      setCompany(opts?.defaultCompany || '');
      setBarcode('');
      setImageUrl('');
      if (isPresetCat) {
        setCategory(targetCat);
        setCustomCategory('');
      } else {
        setCategory('__custom__');
        setCustomCategory(targetCat);
      }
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

  const openModalFromCatalog = (item: MasterGroceryItem) => {
    const itemOrigin = getCatalogItemOrigin(item);
    setEditing(null);
    setPrefillCatalogId(item.id);
    setProductOrigin(itemOrigin);
    setName(item.name);
    setCompany(item.company);
    setBarcode(item.barcode);
    setImageUrl('');
    setCategory(CATEGORIES.some((c) => c.id === item.category) ? item.category : 'others');
    setCustomCategory('');
    setUnit(item.unit);
    setPurchasePrice(String(item.purchasePrice));
    setSellingPrice(String(item.sellingPrice));
    setDefaultDiscount('');
    setStock('10');
    setMinStock(String(item.minStock));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setShowModal(true);
  };

  const resetToTwoOptions = () => {
    setOriginTab(null);
    setSelectedCompanyId(null);
    setSelectedCategory(null);
    setSelectedLocalGroupId(null);
    setSubFilter('all');
    setCompanyFilter('all');
    setListMode('browse');
    setSearch('');
  };

  const switchOriginTab = (next: 'brand' | 'local') => {
    setOriginTab(next);
    setSelectedCompanyId(null);
    setSelectedCategory(null);
    setSelectedLocalGroupId(null);
    setSubFilter('all');
    setCompanyFilter('all');
    setListMode('browse');
    setSearch('');
  };

  const handleBackFromDrillDown = () => {
    if (selectedCompanyId || selectedCategory || selectedLocalGroupId) {
      setSelectedCompanyId(null);
      setSelectedCategory(null);
      setSelectedLocalGroupId(null);
      setSubFilter('all');
      setCompanyFilter('all');
      setSearch('');
      return;
    }
    resetToTwoOptions();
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
      setProductOrigin(inferProductOriginType(matched.name, matched.company));
      if (!purchasePrice) setPurchasePrice(String(matched.purchasePrice));
      if (!sellingPrice) setSellingPrice(String(matched.sellingPrice));
      onToast(`${matched.name} (${matched.company}) — স্ক্যান সফল!`);
    } else {
      const detectedCompany = detectCompanyFromBarcodePrefix(code);
      if (detectedCompany && !company.trim()) {
        setCompany(detectedCompany);
        setProductOrigin('brand');
      }
      if (!name.trim() && isReadableProductLabel(code)) {
        setName(code);
      }
      onToast(lang === 'bn' ? `বারকোড যুক্ত হয়েছে: ${code}` : `Barcode captured: ${code}`);
    }
  };

  const existingIdsSet = useMemo(() => new Set(products.map((p) => p.id)), [products]);
  const existingNamesSet = useMemo(
    () => new Set(products.map((p) => p.name.trim().toLowerCase())),
    [products]
  );

  // Deduplicate BD_GROCERY_CATALOG by name (case-insensitive)
  const uniqueMarketCatalog = useMemo(() => {
    const seen = new Set<string>();
    return BD_GROCERY_CATALOG.filter((item) => {
      const key = item.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, []);

  // Resolve metadata for every store product once
  const enrichedProducts = useMemo(
    () =>
      products.map((p) => ({
        product: p,
        meta: resolveProductDisplay(store.id, p),
      })),
    [products, store.id]
  );

  const brandStoreProducts = useMemo(
    () => enrichedProducts.filter((ep) => ep.meta.productType === 'brand'),
    [enrichedProducts]
  );

  const localStoreProducts = useMemo(
    () => enrichedProducts.filter((ep) => ep.meta.productType === 'local'),
    [enrichedProducts]
  );

  const brandCatalog = useMemo(
    () => uniqueMarketCatalog.filter((item) => getCatalogItemOrigin(item) === 'brand'),
    [uniqueMarketCatalog]
  );

  const localCatalog = useMemo(
    () => uniqueMarketCatalog.filter((item) => getCatalogItemOrigin(item) === 'local'),
    [uniqueMarketCatalog]
  );

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock <= p.minStock).length,
    [products]
  );

  // Brand Company Cards (all Bangladeshi companies + custom brand companies in store)
  const brandCompanyCards = useMemo(() => {
    const groupMap = new Map<
      string,
      {
        id: string;
        title: string;
        subtitle: string;
        image: string;
        inStockCount: number;
        totalVarieties: number;
        lowCount: number;
        missingCatalogItems: MasterGroceryItem[];
      }
    >();

    BRAND_COMPANY_GROUPS.forEach((grp) => {
      groupMap.set(grp.id, {
        id: grp.id,
        title: lang === 'bn' ? grp.bn : grp.en,
        subtitle: lang === 'bn' ? grp.taglineBn : grp.taglineEn,
        image: CATEGORY_IMAGES[grp.imageGroup],
        inStockCount: 0,
        totalVarieties: 0,
        lowCount: 0,
        missingCatalogItems: [],
      });
    });

    brandStoreProducts.forEach(({ product, meta }) => {
      const grp = resolveBrandCompanyGroup(meta.company, product.name);
      if (!groupMap.has(grp.id)) {
        groupMap.set(grp.id, {
          id: grp.id,
          title: lang === 'bn' ? grp.bn : grp.en,
          subtitle: lang === 'bn' ? grp.taglineBn : grp.taglineEn,
          image: CATEGORY_IMAGES[grp.imageGroup],
          inStockCount: 0,
          totalVarieties: 0,
          lowCount: 0,
          missingCatalogItems: [],
        });
      }
      const entry = groupMap.get(grp.id)!;
      entry.inStockCount += 1;
      entry.totalVarieties += 1;
      if (product.stock <= product.minStock) {
        entry.lowCount += 1;
      }
    });

    brandCatalog.forEach((item) => {
      const grp = resolveBrandCompanyGroup(item.company, item.name);
      if (!groupMap.has(grp.id)) {
        groupMap.set(grp.id, {
          id: grp.id,
          title: lang === 'bn' ? grp.bn : grp.en,
          subtitle: lang === 'bn' ? grp.taglineBn : grp.taglineEn,
          image: CATEGORY_IMAGES[grp.imageGroup],
          inStockCount: 0,
          totalVarieties: 0,
          lowCount: 0,
          missingCatalogItems: [],
        });
      }
      const entry = groupMap.get(grp.id)!;
      const alreadyInStock =
        existingIdsSet.has(item.id) || existingNamesSet.has(item.name.trim().toLowerCase());
      if (!alreadyInStock) {
        entry.totalVarieties += 1;
        entry.missingCatalogItems.push(item);
      }
    });

    return Array.from(groupMap.values()).filter((c) => c.totalVarieties > 0 || c.inStockCount > 0);
  }, [brandStoreProducts, brandCatalog, existingIdsSet, existingNamesSet, lang]);

  // Brand Category Cards (optional "ক্যাটাগরি অনুযায়ী" view inside Brand Products)
  const brandCategoryCards = useMemo(() => {
    const customBrandCats = Array.from(
      new Set(
        brandStoreProducts
          .map((ep) => ep.product.category)
          .filter((cat) => Boolean(cat) && !CATEGORIES.some((c) => c.id === cat))
      )
    );

    const preset = CATEGORIES.map((c) => {
      const inStockItems = brandStoreProducts.filter((ep) => ep.product.category === c.id);
      const lowItems = inStockItems.filter((ep) => ep.product.stock <= ep.product.minStock).length;
      const marketItems = brandCatalog.filter((item) => item.category === c.id);
      const notInStock = marketItems.filter(
        (item) => !existingIdsSet.has(item.id) && !existingNamesSet.has(item.name.trim().toLowerCase())
      );
      const meta = CATEGORY_MARKET_META[c.id];
      return {
        id: c.id,
        title: lang === 'bn' ? c.bn : c.en,
        subtitle: lang === 'bn' ? meta?.subtitleBn || '' : meta?.subtitleEn || '',
        image: CATEGORY_IMAGES[getImageGroupForCategory(c.id)],
        inStockCount: inStockItems.length,
        totalVarieties: inStockItems.length + notInStock.length,
        lowCount: lowItems,
      };
    }).filter((card) => card.totalVarieties > 0 || card.inStockCount > 0);

    const customs = customBrandCats.map((cat) => {
      const inStockItems = brandStoreProducts.filter((ep) => ep.product.category === cat);
      const lowItems = inStockItems.filter((ep) => ep.product.stock <= ep.product.minStock).length;
      return {
        id: cat,
        title: cat,
        subtitle: lang === 'bn' ? 'নিজস্ব ব্র্যান্ড ক্যাটাগরি' : 'Custom brand category',
        image: CATEGORY_IMAGES[getImageGroupForCategory(cat)],
        inStockCount: inStockItems.length,
        totalVarieties: inStockItems.length,
        lowCount: lowItems,
      };
    });

    return [...preset, ...customs];
  }, [brandStoreProducts, brandCatalog, existingIdsSet, existingNamesSet, lang]);

  // Local / Open-Market Category Cards
  const localCategoryCards = useMemo(() => {
    const knownLocalCatSet = new Set(LOCAL_PRODUCT_CATEGORIES.flatMap((g) => g.categories));
    return LOCAL_PRODUCT_CATEGORIES.map((grp) => {
      const isCatchAll = grp.id === 'local_eggs_others';
      const inStockItems = localStoreProducts.filter((ep) =>
        isCatchAll
          ? grp.categories.includes(ep.product.category) || !knownLocalCatSet.has(ep.product.category)
          : grp.categories.includes(ep.product.category)
      );
      const lowItems = inStockItems.filter((ep) => ep.product.stock <= ep.product.minStock).length;
      const marketItems = localCatalog.filter((item) =>
        isCatchAll
          ? grp.categories.includes(item.category) || !knownLocalCatSet.has(item.category)
          : grp.categories.includes(item.category)
      );
      const missingCatalogItems = marketItems.filter(
        (item) => !existingIdsSet.has(item.id) && !existingNamesSet.has(item.name.trim().toLowerCase())
      );
      return {
        id: grp.id,
        categories: grp.categories,
        title: lang === 'bn' ? grp.bn : grp.en,
        subtitle: lang === 'bn' ? grp.subtitleBn : grp.subtitleEn,
        image: CATEGORY_IMAGES[grp.imageGroup],
        inStockCount: inStockItems.length,
        totalVarieties: inStockItems.length + missingCatalogItems.length,
        lowCount: lowItems,
        missingCatalogItems,
      };
    });
  }, [localStoreProducts, localCatalog, existingIdsSet, existingNamesSet, lang]);

  const handleQuickAddCatalogStock = async (item: MasterGroceryItem) => {
    if (!canManageStock || savingQuickId) return;
    const rawQty = quickStockInputs[item.id] ?? '';
    const qty = parseFlexNumber(rawQty);
    if (!rawQty.trim() || qty <= 0) {
      onToast(
        lang === 'bn'
          ? 'স্টকের পরিমাণ লিখুন (যেমন ৫, ১০, ২০)'
          : 'Enter stock quantity (e.g. 5, 10, 20)'
      );
      return;
    }

    setSavingQuickId(item.id);
    try {
      const ts = serverTimestamp();
      const itemOrigin = getCatalogItemOrigin(item);
      const targetId = products.some((p) => p.id === item.id) ? generateDocId('prod') : item.id;
      await setDoc(doc(db, 'stores', store.id, 'products', targetId), {
        ownerUid: store.ownerUid,
        authorizedEmails: getStoreEmailLists(store).authorizedEmails,
        name: item.name,
        category: item.category,
        unit: item.unit,
        purchasePrice: item.purchasePrice,
        sellingPrice: item.sellingPrice,
        stock: qty,
        minStock: item.minStock,
        createdAt: ts,
        updatedAt: ts,
      });

      const metaPayload = {
        name: item.name,
        company: item.company,
        barcode: item.barcode,
        category: item.category,
        unit: item.unit,
        purchasePrice: item.purchasePrice,
        sellingPrice: item.sellingPrice,
        imageUrl: CATEGORY_IMAGES[item.imageGroup],
        productType: itemOrigin,
      };
      saveProductMetaOverride(store.id, targetId, metaPayload);
      saveProductMetaOverride(store.id, item.name.trim().toLowerCase(), metaPayload);
      void syncSharedProductMetaNote(store, targetId, metaPayload);

      setQuickStockInputs((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      onToast(
        lang === 'bn'
          ? `${item.name} — ${qty} ${item.unit} স্টকে যুক্ত হয়েছে!`
          : `${item.name} — ${qty} ${item.unit} added to stock!`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/products`);
    } finally {
      setSavingQuickId(null);
    }
  };

  const handleQuickAdjustExistingStock = async (p: Product, delta: number) => {
    if (!canManageStock || savingQuickId) return;
    const nextStock = Math.max(0, Number((p.stock + delta).toFixed(2)));
    setSavingQuickId(p.id);
    try {
      await updateDoc(doc(db, 'stores', store.id, 'products', p.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
      onToast(
        lang === 'bn'
          ? `${p.name}: স্টক ${nextStock} ${p.unit}`
          : `${p.name}: Stock ${nextStock} ${p.unit}`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/products/${p.id}`);
    } finally {
      setSavingQuickId(null);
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
      const targetId = editing
        ? editing.id
        : prefillCatalogId && !products.some((p) => p.id === prefillCatalogId)
        ? prefillCatalogId
        : generateDocId('prod');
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
      const cleanCompany =
        company.trim() || (productOrigin === 'local' ? 'খোলা / লোকাল বাজার' : '');
      const metaPayload = {
        name: cleanName,
        company: cleanCompany,
        barcode: cleanBarcode,
        category: resolvedCategory,
        unit: resolvedUnit,
        purchasePrice: payload.purchasePrice,
        sellingPrice: payload.sellingPrice,
        imageUrl: imageUrl.trim(),
        defaultDiscount: discVal,
        productType: productOrigin,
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
      setPrefillCatalogId(null);
      onToast(
        lang === 'bn'
          ? `${productOrigin === 'brand' ? 'ব্র্যান্ড' : 'লোকাল'} পণ্য স্টকে সংরক্ষিত হয়েছে`
          : 'Product saved to stock'
      );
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

  const queryLower = search.trim().toLowerCase();
  const isDrillDownActive = Boolean(
    selectedCompanyId ||
      selectedCategory ||
      selectedLocalGroupId ||
      listMode !== 'browse' ||
      queryLower
  );

  const activeCompanyCard = selectedCompanyId
    ? brandCompanyCards.find((c) => c.id === selectedCompanyId)
    : undefined;
  const activeLocalCard = selectedLocalGroupId
    ? localCategoryCards.find((c) => c.id === selectedLocalGroupId)
    : undefined;
  const activeCategoryMeta = selectedCategory ? CATEGORY_MARKET_META[selectedCategory] : undefined;
  const activeCategoryTitle = selectedCategory ? getCategoryLabel(selectedCategory, lang) : '';

  const knownLocalCatSet = useMemo(
    () => new Set(LOCAL_PRODUCT_CATEGORIES.flatMap((g) => g.categories)),
    []
  );

  const availableCategoryCompanies = useMemo(() => {
    if (!selectedCategory) return [];
    const map = new Map<string, string>();
    brandStoreProducts.forEach(({ product, meta }) => {
      if (product.category === selectedCategory) {
        const grp = resolveBrandCompanyGroup(meta.company, product.name);
        if (!map.has(grp.id)) map.set(grp.id, lang === 'bn' ? grp.bn : grp.en);
      }
    });
    brandCatalog.forEach((item) => {
      if (item.category === selectedCategory) {
        const grp = resolveBrandCompanyGroup(item.company, item.name);
        if (!map.has(grp.id)) map.set(grp.id, lang === 'bn' ? grp.bn : grp.en);
      }
    });
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [selectedCategory, brandStoreProducts, brandCatalog, lang]);

  // Filtered Store Stock list for active drill-down / search / all_stock / low_stock
  const filteredStoreProducts = useMemo(() => {
    return enrichedProducts.filter(({ product: p, meta }) => {
      if (listMode === 'low_stock' && p.stock > p.minStock) return false;

      if (listMode === 'browse') {
        if (originTab === 'brand' && meta.productType !== 'brand') return false;
        if (originTab === 'local' && meta.productType !== 'local') return false;
      }

      if (selectedCompanyId) {
        const grp = resolveBrandCompanyGroup(meta.company, p.name);
        if (grp.id !== selectedCompanyId) return false;
      }

      if (selectedCategory) {
        if (p.category !== selectedCategory) return false;
        if (
          subFilter !== 'all' &&
          !matchesCategorySubFilter(selectedCategory, subFilter, p.name, meta.company)
        ) {
          return false;
        }
        if (companyFilter !== 'all') {
          const grp = resolveBrandCompanyGroup(meta.company, p.name);
          if (grp.id !== companyFilter) return false;
        }
      }

      if (selectedLocalGroupId && activeLocalCard) {
        const isCatchAll = activeLocalCard.id === 'local_eggs_others';
        const matchCat = isCatchAll
          ? activeLocalCard.categories.includes(p.category) || !knownLocalCatSet.has(p.category)
          : activeLocalCard.categories.includes(p.category);
        if (!matchCat) return false;
      }

      if (!queryLower) return true;
      return (
        p.name.toLowerCase().includes(queryLower) ||
        meta.company.toLowerCase().includes(queryLower) ||
        getCategoryLabel(p.category, lang).toLowerCase().includes(queryLower) ||
        (meta.barcode && meta.barcode.toLowerCase().includes(queryLower))
      );
    });
  }, [
    enrichedProducts,
    listMode,
    originTab,
    selectedCompanyId,
    selectedCategory,
    selectedLocalGroupId,
    activeLocalCard,
    knownLocalCatSet,
    subFilter,
    companyFilter,
    queryLower,
    lang,
  ]);

  // Filtered Market Catalog varieties NOT yet in store stock
  const filteredMarketCatalog = useMemo(() => {
    if (listMode === 'low_stock') return [];
    if (!selectedCompanyId && !selectedCategory && !selectedLocalGroupId && !queryLower) return [];

    return uniqueMarketCatalog.filter((item) => {
      if (existingIdsSet.has(item.id) || existingNamesSet.has(item.name.trim().toLowerCase())) {
        return false;
      }
      const itemOrigin = getCatalogItemOrigin(item);
      if (listMode === 'browse') {
        if (originTab === 'brand' && itemOrigin !== 'brand') return false;
        if (originTab === 'local' && itemOrigin !== 'local') return false;
      }

      if (selectedCompanyId) {
        const grp = resolveBrandCompanyGroup(item.company, item.name);
        if (grp.id !== selectedCompanyId) return false;
      }

      if (selectedCategory) {
        if (item.category !== selectedCategory) return false;
        if (
          subFilter !== 'all' &&
          !matchesCategorySubFilter(selectedCategory, subFilter, item.name, item.company, item.nameEn)
        ) {
          return false;
        }
        if (companyFilter !== 'all') {
          const grp = resolveBrandCompanyGroup(item.company, item.name);
          if (grp.id !== companyFilter) return false;
        }
      }

      if (selectedLocalGroupId && activeLocalCard) {
        const isCatchAll = activeLocalCard.id === 'local_eggs_others';
        const matchCat = isCatchAll
          ? activeLocalCard.categories.includes(item.category) || !knownLocalCatSet.has(item.category)
          : activeLocalCard.categories.includes(item.category);
        if (!matchCat) return false;
      }

      if (!queryLower) return true;
      return (
        item.name.toLowerCase().includes(queryLower) ||
        item.nameEn.toLowerCase().includes(queryLower) ||
        item.company.toLowerCase().includes(queryLower) ||
        getCategoryLabel(item.category, lang).toLowerCase().includes(queryLower) ||
        item.barcode.toLowerCase().includes(queryLower)
      );
    });
  }, [
    uniqueMarketCatalog,
    existingIdsSet,
    existingNamesSet,
    listMode,
    originTab,
    selectedCompanyId,
    selectedCategory,
    selectedLocalGroupId,
    activeLocalCard,
    knownLocalCatSet,
    subFilter,
    companyFilter,
    queryLower,
    lang,
  ]);

  const drillDownHeading = selectedCompanyId
    ? activeCompanyCard?.title || ''
    : selectedLocalGroupId
    ? activeLocalCard?.title || ''
    : selectedCategory
    ? activeCategoryTitle
    : listMode === 'low_stock'
    ? lang === 'bn'
      ? 'কম স্টক পণ্যের তালিকা'
      : 'Low Stock Products'
    : listMode === 'all_stock'
    ? lang === 'bn'
      ? 'দোকানের সকল স্টক প্রোডাক্ট'
      : 'All Store Stock Products'
    : lang === 'bn'
    ? `সার্চ ফলাফল: "${search.trim()}"`
    : `Search Results: "${search.trim()}"`;

  const drillDownSubtext = selectedCompanyId
    ? activeCompanyCard?.subtitle || ''
    : selectedLocalGroupId
    ? activeLocalCard?.subtitle || ''
    : selectedCategory && activeCategoryMeta
    ? lang === 'bn'
      ? activeCategoryMeta.subtitleBn
      : activeCategoryMeta.subtitleEn
    : lang === 'bn'
    ? `স্টকে ${filteredStoreProducts.length}টি · বাজার লিস্টে ${filteredMarketCatalog.length}টি`
    : `${filteredStoreProducts.length} in stock · ${filteredMarketCatalog.length} in market catalog`;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'ব্র্যান্ড, কোম্পানি, খোলা পণ্য বা বারকোড খুঁজুন...'
                  : 'Search brand, company, loose item or barcode...'
              }
              className="w-full min-h-[44px] pl-9 pr-9 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={resetToTwoOptions}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                originTab === null && listMode === 'browse' && !queryLower
                  ? 'bg-[#184453] border-[#184453] text-white'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>{lang === 'bn' ? 'ব্র্যান্ড / লোকাল' : 'Brand / Local'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedCompanyId(null);
                setSelectedCategory(null);
                setSelectedLocalGroupId(null);
                setSubFilter('all');
                setCompanyFilter('all');
                setListMode(listMode === 'all_stock' ? 'browse' : 'all_stock');
              }}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                listMode === 'all_stock'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {lang === 'bn' ? `সকল স্টক (${products.length})` : `All Stock (${products.length})`}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedCompanyId(null);
                setSelectedCategory(null);
                setSelectedLocalGroupId(null);
                setSubFilter('all');
                setCompanyFilter('all');
                setListMode(listMode === 'low_stock' ? 'browse' : 'low_stock');
              }}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                listMode === 'low_stock'
                  ? 'bg-amber-600 border-amber-600 text-white'
                  : 'border-slate-200 text-slate-700 hover:bg-amber-50'
              }`}
            >
              {lang === 'bn' ? `কম স্টক (${lowStockCount})` : `Low Stock (${lowStockCount})`}
            </button>
          </div>
        </div>

        {canManageStock && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openModal(undefined, {
                  defaultOrigin: originTab === 'local' ? 'local' : 'brand',
                  defaultCompany:
                    selectedCompanyId && activeCompanyCard ? activeCompanyCard.title : undefined,
                })
              }
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>
                {originTab === 'local'
                  ? lang === 'bn'
                    ? 'নতুন লোকাল পণ্য এন্ট্রি'
                    : 'Add Local Product'
                  : lang === 'bn'
                  ? 'নতুন পণ্য যোগ'
                  : 'Add Product'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* ROOT VIEW: Two Primary Options — ব্র্যান্ড প্রোডাক্ট & লোকাল প্রোডাক্ট */}
      {originTab === null && !isDrillDownActive ? (
        <section className="space-y-4">
          <div className="px-1">
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {lang === 'bn' ? 'স্টক প্রোডাক্ট — ধরন নির্বাচন করুন' : 'Stock Products — Choose Type'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {lang === 'bn'
                ? 'সকল কোম্পানির প্যাকেটজাত পণ্যের জন্য ব্র্যান্ড প্রোডাক্ট এবং খোলা চাল, ড্রামের তেল, গরুর দুধ ও নিজস্ব এন্ট্রির জন্য লোকাল প্রোডাক্ট নির্বাচন করুন'
                : 'Choose Brand Products for all companies or Local Products for loose & open-market items'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* OPTION 1: ব্র্যান্ড প্রোডাক্ট */}
            <button
              type="button"
              onClick={() => switchOriginTab('brand')}
              className="group text-left bg-white border-2 border-[#184453]/25 hover:border-[#184453] rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-all active:scale-[0.99] flex flex-col justify-between"
            >
              <div>
                <div className="relative h-36 sm:h-44 w-full overflow-hidden bg-[#14323A]">
                  <img
                    src={CATEGORY_IMAGES.oil_spices}
                    alt={lang === 'bn' ? 'ব্র্যান্ড প্রোডাক্ট' : 'Brand Products'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#14323A]/95 via-[#184453]/60 to-transparent" />
                  <div className="absolute top-3.5 left-4 flex items-center gap-2 text-white/95">
                    <Building2 className="w-5 h-5" />
                    <span className="text-xs font-extrabold tracking-wide uppercase">
                      {lang === 'bn' ? 'সকল কোম্পানি (বাংলাদেশ)' : 'All BD Companies'}
                    </span>
                  </div>
                  <div className="absolute bottom-3.5 inset-x-4 flex items-end justify-between gap-2">
                    <div>
                      <h3 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                        {lang === 'bn' ? 'ব্র্যান্ড প্রোডাক্ট' : 'Brand Products'}
                      </h3>
                      <p className="text-xs sm:text-sm font-semibold text-teal-100 mt-0.5 tabular-nums">
                        {lang === 'bn'
                          ? `${brandCategoryCards.length}টি প্রোডাক্ট ক্যাটাগরি · স্টকে ${brandStoreProducts.length}টি`
                          : `${brandCategoryCards.length} Product Categories · ${brandStoreProducts.length} in stock`}
                      </p>
                    </div>
                    <ChevronRight className="w-6 h-6 text-white shrink-0 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-3">
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {lang === 'bn'
                      ? 'চাল, ডাল, ভোজ্য তেল, ব্যবহারিক তেল, আটা-ময়দা-সুজি, লবণ, চিনি, মসলা, বিস্কুট, চা-দুধ ও কসমেটিক্সসহ বাংলাদেশের সকল কোম্পানির প্রোডাক্ট ক্যাটাগরি।'
                      : 'Rice, Lentils, Edible Oil, Hair Oil, Flour/Suji, Salt, Sugar, Spices, Biscuits, Tea/Dairy & Cosmetics across all Bangladesh brands.'}
                  </p>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-bold tabular-nums">
                    <span className="text-emerald-700">
                      {lang === 'bn'
                        ? `দোকানের স্টকে: ${brandStoreProducts.length}টি`
                        : `In Stock: ${brandStoreProducts.length}`}
                    </span>
                    <span className="text-[#184453]">
                      {lang === 'bn'
                        ? `মোট ব্র্যান্ড লিস্ট: ${brandCatalog.length}+`
                        : `Total Brand Catalog: ${brandCatalog.length}+`}
                    </span>
                  </div>
                </div>
              </div>
            </button>

            {/* OPTION 2: লোকাল প্রোডাক্ট */}
            <button
              type="button"
              onClick={() => switchOriginTab('local')}
              className="group text-left bg-white border-2 border-emerald-300 hover:border-emerald-600 rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-all active:scale-[0.99] flex flex-col justify-between"
            >
              <div>
                <div className="relative h-36 sm:h-44 w-full overflow-hidden bg-emerald-950">
                  <img
                    src={CATEGORY_IMAGES.rice_lentils}
                    alt={lang === 'bn' ? 'লোকাল প্রোডাক্ট' : 'Local Products'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-emerald-950/95 via-emerald-900/55 to-transparent" />
                  <div className="absolute top-3.5 left-4 flex items-center gap-2 text-emerald-100">
                    <Store className="w-5 h-5" />
                    <span className="text-xs font-extrabold tracking-wide uppercase">
                      {lang === 'bn' ? 'খোলা বাজার ও নিজস্ব এন্ট্রি' : 'Loose Market & Own Entries'}
                    </span>
                  </div>
                  <div className="absolute bottom-3.5 inset-x-4 flex items-end justify-between gap-2">
                    <div>
                      <h3 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                        {lang === 'bn' ? 'লোকাল প্রোডাক্ট' : 'Local Products'}
                      </h3>
                      <p className="text-xs sm:text-sm font-semibold text-emerald-100 mt-0.5 tabular-nums">
                        {lang === 'bn'
                          ? `${localCategoryCards.length}টি খোলা বিভাগ · স্টকে ${localStoreProducts.length}টি`
                          : `${localCategoryCards.length} Local Groups · ${localStoreProducts.length} in stock`}
                      </p>
                    </div>
                    <ChevronRight className="w-6 h-6 text-white shrink-0 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-3">
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {lang === 'bn'
                      ? 'খোলা চাল (মিনিকেট, স্বর্ণা, আটাশ, আতপ), ড্রামের ও খোলা তেল, খাঁটি গরুর দুধ ও খোলা দুধ, খোলা ডাল ও ছোলা, খোলা আটা-ময়দা-বেসন, দেশি গুড়, পেঁয়াজ-রসুন, ডিম, মুড়ি-চিড়া এবং দোকানের নিজস্ব এন্ট্রি।'
                      : 'Loose rice, drum & loose edible oil, fresh cow milk, loose lentils & chickpeas, loose flour/besan, jaggery, spices, onion/garlic, eggs & your own custom entries.'}
                  </p>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-bold tabular-nums">
                    <span className="text-emerald-700">
                      {lang === 'bn'
                        ? `দোকানের স্টকে: ${localStoreProducts.length}টি`
                        : `In Stock: ${localStoreProducts.length}`}
                    </span>
                    <span className="text-amber-700">
                      {lang === 'bn'
                        ? `খোলা বাজার লিস্ট: ${localCatalog.length}+`
                        : `Open Market List: ${localCatalog.length}+`}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          </div>
        </section>
      ) : !isDrillDownActive && originTab === 'brand' ? (
        /* BRAND PRODUCTS: Companies Grid (Default) OR Brand Categories Grid */
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={resetToTwoOptions}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'স্টক প্রোডাক্ট' : 'Back'}</span>
                </button>
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                    {brandBrowseMode === 'category'
                      ? lang === 'bn'
                        ? 'ব্র্যান্ড প্রোডাক্ট — প্রোডাক্ট ক্যাটাগরি'
                        : 'Brand Products — By Category'
                      : lang === 'bn'
                      ? 'ব্র্যান্ড প্রোডাক্ট — কোম্পানি তালিকা'
                      : 'Brand Products — By Company'}
                  </h2>
                  <p className="text-xs text-slate-600 truncate">
                    {lang === 'bn'
                      ? 'যেকোনো পণ্যের ক্যাটাগরিতে (যেমন চাল, ডাল, তেল, লবণ, মসলা) ক্লিক করে সব কোম্পানির পণ্য দেখুন ও শুধু আপনার দোকানের স্টক বসিয়ে সেভ করুন'
                      : 'Select any product category to browse all brand items and enter stock only for items you sell'}
                  </p>
                </div>
              </div>

              {/* Quick Switcher between Brand & Local */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => switchOriginTab('brand')}
                  className="min-h-[38px] px-3 rounded-xl bg-[#184453] text-white text-xs font-extrabold"
                >
                  {lang === 'bn' ? 'ব্র্যান্ড প্রোডাক্ট' : 'Brand'}
                </button>
                <button
                  type="button"
                  onClick={() => switchOriginTab('local')}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  {lang === 'bn' ? 'লোকাল প্রোডাক্ট' : 'Local'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setBrandBrowseMode('category')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold transition-colors ${
                    brandBrowseMode === 'category'
                      ? 'bg-white text-[#184453] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'bn'
                    ? `প্রোডাক্ট ক্যাটাগরি অনুযায়ী (${brandCategoryCards.length})`
                    : `By Product Category (${brandCategoryCards.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setBrandBrowseMode('company')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold transition-colors ${
                    brandBrowseMode === 'company'
                      ? 'bg-white text-[#184453] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'bn'
                    ? `কোম্পানি অনুযায়ী (${brandCompanyCards.length})`
                    : `By Company (${brandCompanyCards.length})`}
                </button>
              </div>

              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                {lang === 'bn'
                  ? 'শুধু যে পণ্যগুলোতে স্টক বসাবেন, সেগুলোই দোকানের স্টকে যুক্ত হবে'
                  : 'Only items where you enter stock are added to your store'}
              </span>
            </div>
          </div>

          {brandBrowseMode === 'company' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {brandCompanyCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setSelectedCompanyId(card.id);
                    setSelectedCategory(null);
                    setSubFilter('all');
                  }}
                  className="group bg-white border border-slate-200 hover:border-[#184453] rounded-2xl overflow-hidden text-left transition-all active:scale-[0.99] shadow-xs hover:shadow-md flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-20 sm:h-24 w-full overflow-hidden bg-slate-100">
                      <img
                        src={card.image}
                        alt={card.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
                      <div className="absolute bottom-2 inset-x-3 flex items-end justify-between gap-2">
                        <span className="text-sm sm:text-base font-extrabold text-white leading-tight drop-shadow-xs">
                          {card.title}
                        </span>
                        <ChevronRight className="w-4 h-4 text-white/90 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </div>
                    <div className="p-3.5 space-y-2">
                      <p className="text-xs text-slate-600 leading-snug line-clamp-2 min-h-[32px]">
                        {card.subtitle}
                      </p>
                      <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-xs tabular-nums">
                        <span className="font-bold text-emerald-700">
                          {lang === 'bn' ? `স্টকে ${card.inStockCount}টি` : `${card.inStockCount} in stock`}
                        </span>
                        <span className="text-slate-500 font-semibold">
                          {lang === 'bn' ? `মোট ${card.totalVarieties}টি পণ্য` : `${card.totalVarieties} products`}
                        </span>
                      </div>
                      {card.lowCount > 0 && (
                        <div className="text-[11px] font-bold text-amber-700 tabular-nums">
                          {lang === 'bn' ? `কম স্টক: ${card.lowCount}টি` : `Low stock: ${card.lowCount}`}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {brandCategoryCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(card.id);
                    setSelectedCompanyId(null);
                    setSubFilter('all');
                    setCompanyFilter('all');
                  }}
                  className="group bg-white border border-slate-200 hover:border-emerald-500 rounded-2xl overflow-hidden text-left transition-all active:scale-[0.98] shadow-xs hover:shadow-md flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-20 sm:h-24 w-full overflow-hidden bg-slate-100">
                      <img
                        src={card.image}
                        alt={card.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/40 to-transparent" />
                      <div className="absolute bottom-2 inset-x-3 flex items-end justify-between gap-2">
                        <span className="text-base sm:text-lg font-extrabold text-white leading-tight drop-shadow-xs">
                          {card.title}
                        </span>
                        <ChevronRight className="w-4 h-4 text-white/90 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </div>
                    <div className="p-3 space-y-2">
                      <p className="text-xs text-slate-600 leading-snug line-clamp-2 min-h-[32px]">
                        {card.subtitle}
                      </p>
                      <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-1 text-[11px] sm:text-xs tabular-nums">
                        <span className="font-bold text-emerald-700">
                          {lang === 'bn' ? `স্টকে ${card.inStockCount}টি` : `${card.inStockCount} in stock`}
                        </span>
                        <span className="text-slate-500 font-semibold">
                          {lang === 'bn' ? `মোট ${card.totalVarieties}টি` : `${card.totalVarieties} items`}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : !isDrillDownActive && originTab === 'local' ? (
        /* LOCAL / OPEN-MARKET PRODUCTS GRID */
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={resetToTwoOptions}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'স্টক প্রোডাক্ট' : 'Back'}</span>
                </button>
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                    {lang === 'bn'
                      ? 'লোকাল প্রোডাক্ট (খোলা বাজার ও নিজস্ব এন্ট্রি)'
                      : 'Local Products (Open Market & Custom)'}
                  </h2>
                  <p className="text-xs text-slate-600 truncate">
                    {lang === 'bn'
                      ? 'খোলা চাল, ড্রামের তেল, খাঁটি গরুর দুধ, খোলা ডাল-ছোলা, পেঁয়াজ-রসুন, ডিম ও দোকানের নিজস্ব এন্ট্রি'
                      : 'Loose rice, drum oil, cow milk, loose lentils, onion/garlic, eggs & your own shop entries'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => switchOriginTab('brand')}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  {lang === 'bn' ? 'ব্র্যান্ড প্রোডাক্ট' : 'Brand'}
                </button>
                <button
                  type="button"
                  onClick={() => switchOriginTab('local')}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-extrabold"
                >
                  {lang === 'bn' ? 'লোকাল প্রোডাক্ট' : 'Local'}
                </button>
              </div>
            </div>

            {canManageStock && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => openModal(undefined, { defaultOrigin: 'local' })}
                  className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'নিজস্ব লোকাল / খোলা পণ্য এন্ট্রি দিন' : 'Add Custom Local Item'}</span>
                </button>
                <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                  {lang === 'bn'
                    ? 'যে খোলা পণ্যগুলোতে স্টক বসাবেন, শুধু সেগুলোই দোকানে সেভ হবে'
                    : 'Only loose items where you enter stock are saved'}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {localCategoryCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  setSelectedLocalGroupId(card.id);
                  setSelectedCompanyId(null);
                  setSelectedCategory(null);
                }}
                className="group bg-white border border-slate-200 hover:border-emerald-600 rounded-2xl overflow-hidden text-left transition-all active:scale-[0.99] shadow-xs hover:shadow-md flex flex-col justify-between"
              >
                <div>
                  <div className="relative h-20 sm:h-24 w-full overflow-hidden bg-slate-100">
                    <img
                      src={card.image}
                      alt={card.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-emerald-950/90 via-emerald-900/45 to-transparent" />
                    <div className="absolute bottom-2 inset-x-3 flex items-end justify-between gap-2">
                      <span className="text-sm sm:text-base font-extrabold text-white leading-tight drop-shadow-xs">
                        {card.title}
                      </span>
                      <ChevronRight className="w-4 h-4 text-white/90 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </div>
                  <div className="p-3.5 space-y-2">
                    <p className="text-xs text-slate-600 leading-snug line-clamp-2 min-h-[32px]">
                      {card.subtitle}
                    </p>
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-xs tabular-nums">
                      <span className="font-bold text-emerald-700">
                        {lang === 'bn' ? `স্টকে ${card.inStockCount}টি` : `${card.inStockCount} in stock`}
                      </span>
                      <span className="text-slate-500 font-semibold">
                        {lang === 'bn' ? `মোট ${card.totalVarieties} ধরন` : `${card.totalVarieties} varieties`}
                      </span>
                    </div>
                    {card.lowCount > 0 && (
                      <div className="text-[11px] font-bold text-amber-700 tabular-nums">
                        {lang === 'bn' ? `কম স্টক: ${card.lowCount}টি` : `Low stock: ${card.lowCount}`}
                      </div>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : (
        /* DRILL-DOWN VIEW: Selected Company / Category / Local Group / Search / All Stock / Low Stock */
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={handleBackFromDrillDown}
                  className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>
                    {selectedCompanyId
                      ? lang === 'bn'
                        ? 'সব কোম্পানি'
                        : 'All Companies'
                      : selectedLocalGroupId
                      ? lang === 'bn'
                        ? 'সব লোকাল বিভাগ'
                        : 'All Local Groups'
                      : selectedCategory
                      ? lang === 'bn'
                        ? 'সব ক্যাটাগরি'
                        : 'All Categories'
                      : lang === 'bn'
                      ? 'ব্র্যান্ড / লোকাল'
                      : 'Back'}
                  </span>
                </button>
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                    {drillDownHeading}
                  </h2>
                  <p className="text-xs text-slate-600 truncate">{drillDownSubtext}</p>
                </div>
              </div>
            </div>

            {/* Sub-Type Filter Tabs inside Selected Category */}
            {selectedCategory && activeCategoryMeta && activeCategoryMeta.subFilters.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5">
                <button
                  type="button"
                  onClick={() => setSubFilter('all')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                    subFilter === 'all'
                      ? 'bg-[#184453] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang === 'bn' ? `সব ${activeCategoryTitle}` : `All ${activeCategoryTitle}`}
                </button>
                {activeCategoryMeta.subFilters.map((sf) => (
                  <button
                    key={sf.id}
                    type="button"
                    onClick={() => setSubFilter(sf.id)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                      subFilter === sf.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {lang === 'bn' ? sf.bn : sf.en}
                  </button>
                ))}
              </div>
            )}

            {/* Company Filter Pills inside Selected Category */}
            {selectedCategory && availableCategoryCompanies.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCompanyFilter('all')}
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors ${
                    companyFilter === 'all'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang === 'bn' ? 'সব কোম্পানি' : 'All Companies'}
                </button>
                {availableCategoryCompanies.map((comp) => (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => setCompanyFilter(comp.id)}
                    className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-colors ${
                      companyFilter === comp.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {comp.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Section A: Current Store Stock */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-emerald-50/70 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs sm:text-sm font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-emerald-700" />
                <span>{lang === 'bn' ? 'দোকানের বর্তমান স্টক' : 'Current Store Stock'}</span>
              </span>
              <span className="text-xs font-bold text-emerald-800 tabular-nums">
                {filteredStoreProducts.length} {lang === 'bn' ? 'টি পণ্য' : 'items'}
              </span>
            </div>

            {filteredStoreProducts.length === 0 ? (
              <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
                {lang === 'bn'
                  ? 'এই তালিকায় এখনো দোকানের স্টকে কোনো পণ্য যোগ করা হয়নি। নিচের বাজার তালিকা থেকে ১ ক্লিকে অথবা উপরের "নতুন পণ্য যোগ" বাটন থেকে এন্ট্রি দিন।'
                  : 'No store stock items here yet. Add from the catalog below or click Add Product above.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredStoreProducts.map(({ product: p, meta }) => {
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
                            <span aria-hidden="true"> · </span>
                            <span className={meta.productType === 'brand' ? 'font-bold text-[#184453]' : 'font-bold text-emerald-700'}>
                              {meta.productType === 'brand'
                                ? lang === 'bn'
                                  ? 'ব্র্যান্ড'
                                  : 'Brand'
                                : lang === 'bn'
                                ? 'লোকাল'
                                : 'Local'}
                            </span>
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

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-16 sm:pl-0">
                        <div className="flex items-center gap-1.5">
                          {canManageStock && (
                            <button
                              type="button"
                              disabled={savingQuickId === p.id || p.stock <= 0}
                              onClick={() => handleQuickAdjustExistingStock(p, -1)}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-sm font-extrabold text-slate-700"
                              title={lang === 'bn' ? '১ কমান' : 'Decrease 1'}
                            >
                              -1
                            </button>
                          )}
                          <div className="text-center min-w-[64px]">
                            <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'বর্তমান স্টক' : 'Stock'}</div>
                            <div className={`text-sm font-bold tabular-nums ${low ? 'text-amber-700' : 'text-emerald-700'}`}>
                              {p.stock} {p.unit}
                            </div>
                          </div>
                          {canManageStock && (
                            <button
                              type="button"
                              disabled={savingQuickId === p.id}
                              onClick={() => handleQuickAdjustExistingStock(p, 1)}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-sm font-extrabold text-emerald-700"
                              title={lang === 'bn' ? '১ বাড়ান' : 'Increase 1'}
                            >
                              +1
                            </button>
                          )}
                        </div>

                        {canManageStock && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openModal(p)}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                              aria-label="Edit"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-red-200 hover:bg-red-50 text-red-600"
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

          {/* Section B: Market Catalog Ready to Add */}
          {filteredMarketCatalog.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-extrabold text-slate-800">
                  {originTab === 'local'
                    ? lang === 'bn'
                      ? 'খোলা বাজারের আরও পণ্য (স্টকে যোগ করুন)'
                      : 'More Open-Market Items (Add to Stock)'
                    : lang === 'bn'
                    ? 'বাংলাদেশ বাজারের আরও পণ্য (স্টকে যোগ করুন)'
                    : 'More Bangladesh Market Products (Add to Stock)'}
                </span>
                <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">
                  {filteredMarketCatalog.length} {lang === 'bn' ? 'টি ধরন' : 'varieties'}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {filteredMarketCatalog.map((item) => {
                  const itemOrigin = getCatalogItemOrigin(item);
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <ProductThumb
                          imageUrl={CATEGORY_IMAGES[item.imageGroup]}
                          name={item.name}
                          category={item.category}
                          packBadge={item.packBadge}
                          accentBg={item.accentBg}
                          isCustomImage={false}
                          size="lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 truncate">{item.name}</div>
                          <div className="text-xs text-slate-600 mt-0.5 truncate">
                            <span className="font-semibold text-indigo-700">{item.company}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{getCategoryLabel(item.category, lang)}</span>
                            <span aria-hidden="true"> · </span>
                            <span className={itemOrigin === 'brand' ? 'font-bold text-[#184453]' : 'font-bold text-emerald-700'}>
                              {itemOrigin === 'brand'
                                ? lang === 'bn'
                                  ? 'ব্র্যান্ড'
                                  : 'Brand'
                                : lang === 'bn'
                                ? 'লোকাল'
                                : 'Local'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 tabular-nums">
                            <span>
                              {lang === 'bn' ? 'আনুমানিক ক্রয়' : 'Est. Buy'}: {formatMoney(item.purchasePrice)}
                            </span>
                            <span className="font-bold text-slate-700">
                              {lang === 'bn' ? 'বিক্রয়' : 'Sell'}: {formatMoney(item.sellingPrice)}/{item.unit}
                            </span>
                          </div>
                        </div>
                      </div>

                      {canManageStock && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 pl-16 sm:pl-0 shrink-0">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={quickStockInputs[item.id] ?? ''}
                            onChange={(e) =>
                              setQuickStockInputs((prev) => ({
                                ...prev,
                                [item.id]: sanitizeFlexDecimalInput(e.target.value),
                              }))
                            }
                            placeholder={lang === 'bn' ? 'স্টক' : 'Qty'}
                            className="w-20 min-h-[38px] px-2.5 rounded-xl border border-slate-300 text-xs font-bold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                          />
                          <button
                            type="button"
                            disabled={savingQuickId === item.id}
                            onClick={() => handleQuickAddCatalogStock(item)}
                            className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>
                              {savingQuickId === item.id
                                ? lang === 'bn'
                                  ? 'সেভ...'
                                  : 'Saving...'
                                : lang === 'bn'
                                ? 'স্টক দিন'
                                : 'Save Stock'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openModalFromCatalog(item)}
                            className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap"
                          >
                            {lang === 'bn' ? 'দাম/বিস্তারিত' : 'Edit Price'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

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
                {editing
                  ? lang === 'bn'
                    ? 'পণ্য সম্পাদনা'
                    : 'Edit Product'
                  : lang === 'bn'
                  ? 'নতুন স্টক প্রোডাক্ট যোগ'
                  : 'Add Stock Product'}
              </h3>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">
                ✕
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              {/* Brand vs Local Type Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'পণ্যের ধরন *' : 'Product Type *'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setProductOrigin('brand')}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                      productOrigin === 'brand'
                        ? 'bg-[#184453] border-[#184453] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Building2 className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'ব্র্যান্ড প্রোডাক্ট' : 'Brand Product'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductOrigin('local')}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                      productOrigin === 'local'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Store className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'লোকাল / খোলা প্রোডাক্ট' : 'Local / Loose'}</span>
                  </button>
                </div>
              </div>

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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'পণ্যের নাম *' : 'Product Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    productOrigin === 'local'
                      ? lang === 'bn'
                        ? 'যেমন: খাঁটি গরুর দুধ / ড্রামের সয়াবিন তেল / খোলা মিনিকেট চাল'
                        : 'e.g., Fresh Cow Milk / Drum Oil / Loose Rice'
                      : lang === 'bn'
                      ? 'যেমন: রূপচাঁদা সয়াবিন তেল (১ লিটার)'
                      : 'Product name'
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {productOrigin === 'local'
                    ? lang === 'bn'
                      ? 'উৎস / মিল / বাজারের নাম (ঐচ্ছিক)'
                      : 'Source / Mill / Market (Optional)'
                    : lang === 'bn'
                    ? 'কোম্পানির নাম'
                    : 'Company / Brand Name'}
                </label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder={
                    productOrigin === 'local'
                      ? lang === 'bn'
                        ? 'যেমন: খোলা বাজার / দেশি গোয়ালা / রাইস মিল'
                        : 'e.g., Open Market / Local Dairy'
                      : lang === 'bn'
                      ? 'যেমন: এসিআই, সিটি গ্রুপ (তীর), স্কয়ার, প্রাণ, ইউনিলিভার'
                      : 'Brand / Company'
                  }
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
                  <div className="text-xs font-semibold text-slate-700">
                    {lang === 'bn' ? 'পণ্যের ছবি' : 'Product Photo'}
                  </div>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'bn' ? c.bn : c.en}
                      </option>
                    ))}
                    <option value="__custom__">
                      {lang === 'bn' ? '+ নিজে লিখুন (বাংলা/EN)' : '+ Custom Category'}
                    </option>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'একক (বাংলা/ইংরেজি)' : 'Unit'}
                  </label>
                  <input
                    type="text"
                    list="inv-units-list"
                    required
                    maxLength={30}
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder={lang === 'bn' ? 'কেজি / লিটার / পিস' : 'kg / ltr / pcs'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ক্রয় মূল্য (৳) *' : 'Buy Price *'}
                  </label>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'বিক্রয় মূল্য (৳) *' : 'Sell Price *'}
                  </label>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'বিক্রয়ে ছাড় (৳)' : 'Sale Disc (৳)'}
                  </label>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'স্টক পরিমাণ *' : 'Stock *'}
                  </label>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'সতর্কতা সীমা' : 'Min Alert'}
                  </label>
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
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'সংরক্ষণ' : 'Save'}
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
