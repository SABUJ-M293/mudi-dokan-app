import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Building2,
  Camera,
  ChevronRight,
  Edit2,
  ImagePlus,
  Package,
  Plus,
  ScanBarcode,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import {
  extractCustomCategoriesFromNotes,
  extractGroupNameOverridesFromNotes,
  extractHiddenCatalogIdsFromNotes,
  extractHiddenCategoriesFromNotes,
  getCategoryImageOverrides,
  saveCategoryImageOverride,
  syncCustomCategoryNote,
  syncGroupNameOverrideNote,
  syncHiddenCatalogItemNote,
  syncHiddenCategoryNote,
  syncSharedImageChunks,
  syncSharedProductMetaNote,
} from '../utils/customerArchive';
import { BusinessNote, Language, Product, Purchase, StoreConfig, Supplier, UserRole } from '../types';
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
import { CustomerPhotoModal } from './CustomerPhotoModal';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

const BarcodeScannerModal = lazy(() =>
  import('./BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);
const PurchasesView = lazy(() =>
  import('./PurchasesView').then((m) => ({ default: m.PurchasesView }))
);

interface Props {
  store: StoreConfig;
  products: Product[];
  purchases?: Purchase[];
  suppliers?: Supplier[];
  notes?: BusinessNote[];
  metaSyncTick?: number;
  userRole: UserRole;
  initialSection?: 'stock' | 'purchases';
  sectionNonce?: number;
  lang: Language;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

type OriginTab = null | 'brand' | 'local';
type BrandBrowseMode = 'company' | 'category';
type ListMode = 'browse' | 'all_stock' | 'low_stock';

export const InventoryView: React.FC<Props> = ({
  store,
  products,
  purchases = [],
  suppliers = [],
  notes = [],
  metaSyncTick = 0,
  userRole,
  initialSection = 'stock',
  sectionNonce = 0,
  lang,
  onToast,
}) => {
  const canManageStock = userRole === 'owner';
  const [activeSection, setActiveSection] = useState<'stock' | 'purchases'>(initialSection);
  const [openNewPurchaseNonce, setOpenNewPurchaseNonce] = useState(0);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection, sectionNonce]);

  const [showNewCatBox, setShowNewCatBox] = useState(false);
  const [newCatInput, setNewCatInput] = useState('');
  const [savingNewCat, setSavingNewCat] = useState(false);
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
  const [editingCatalogItem, setEditingCatalogItem] = useState<MasterGroceryItem | null>(null);
  const [prefillCatalogId, setPrefillCatalogId] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showPhotoCamera, setShowPhotoCamera] = useState(false);
  const [showCatPhotoCamera, setShowCatPhotoCamera] = useState(false);
  const [quickStockInputs, setQuickStockInputs] = useState<Record<string, string>>({});
  const [savingQuickId, setSavingQuickId] = useState<string | null>(null);
  const [visibleCatalogCount, setVisibleCatalogCount] = useState(40);
  const [catMetaVersion, setCatMetaVersion] = useState(0);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [savingGroupName, setSavingGroupName] = useState(false);
  const [pinAction, setPinAction] = useState<
    | { kind: 'delete_product'; product: Product }
    | { kind: 'delete_category'; categoryId: string; title: string }
    | { kind: 'delete_company'; companyId: string; title: string }
    | { kind: 'hide_catalog'; item: MasterGroceryItem }
    | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const catFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setVisibleCatalogCount(40);
  }, [originTab, selectedCategory, selectedCompanyId, selectedLocalGroupId, subFilter, companyFilter, search]);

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
    setEditingCatalogItem(null);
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
    setEditingCatalogItem(item);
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
    setStock('');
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
    [products, store.id, notes, metaSyncTick]
  );

  const brandStoreProducts = useMemo(
    () => enrichedProducts.filter((ep) => ep.meta.productType === 'brand'),
    [enrichedProducts]
  );

  const localStoreProducts = useMemo(
    () => enrichedProducts.filter((ep) => ep.meta.productType === 'local'),
    [enrichedProducts]
  );

  const hiddenCategories = useMemo(
    () => extractHiddenCategoriesFromNotes(store.id, notes),
    [store.id, notes, catMetaVersion]
  );
  const hiddenCatalogIds = useMemo(
    () => new Set(extractHiddenCatalogIdsFromNotes(store.id, notes)),
    [store.id, notes, catMetaVersion]
  );
  const categoryImages = useMemo(
    () => getCategoryImageOverrides(store.id),
    [store.id, notes, metaSyncTick, catMetaVersion]
  );
  const groupNameOverrides = useMemo(
    () => extractGroupNameOverridesFromNotes(store.id, notes),
    [store.id, notes, catMetaVersion]
  );

  const brandCatalog = useMemo(
    () =>
      uniqueMarketCatalog.filter(
        (item) => getCatalogItemOrigin(item) === 'brand' && !hiddenCatalogIds.has(item.id)
      ),
    [uniqueMarketCatalog, hiddenCatalogIds]
  );

  const localCatalog = useMemo(
    () => uniqueMarketCatalog.filter((item) => getCatalogItemOrigin(item) === 'local'),
    [uniqueMarketCatalog]
  );

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock > 0 && p.stock <= p.minStock).length,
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
        title: groupNameOverrides[`comp:${grp.id}`] || (lang === 'bn' ? grp.bn : grp.en),
        subtitle: lang === 'bn' ? grp.taglineBn : grp.taglineEn,
        image: categoryImages[`comp:${grp.id}`] || CATEGORY_IMAGES[grp.imageGroup],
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
          title: groupNameOverrides[`comp:${grp.id}`] || (lang === 'bn' ? grp.bn : grp.en),
          subtitle: lang === 'bn' ? grp.taglineBn : grp.taglineEn,
          image: categoryImages[`comp:${grp.id}`] || CATEGORY_IMAGES[grp.imageGroup],
          inStockCount: 0,
          totalVarieties: 0,
          lowCount: 0,
          missingCatalogItems: [],
        });
      }
      const entry = groupMap.get(grp.id)!;
      entry.inStockCount += 1;
      entry.totalVarieties += 1;
      if (product.stock > 0 && product.stock <= product.minStock) {
        entry.lowCount += 1;
      }
    });

    brandCatalog.forEach((item) => {
      const grp = resolveBrandCompanyGroup(item.company, item.name);
      if (!groupMap.has(grp.id)) {
        groupMap.set(grp.id, {
          id: grp.id,
          title: groupNameOverrides[`comp:${grp.id}`] || (lang === 'bn' ? grp.bn : grp.en),
          subtitle: lang === 'bn' ? grp.taglineBn : grp.taglineEn,
          image: categoryImages[`comp:${grp.id}`] || CATEGORY_IMAGES[grp.imageGroup],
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

    return Array.from(groupMap.values()).filter(
      (c) => !hiddenCategories.includes(`comp:${c.id}`) && (c.totalVarieties > 0 || c.inStockCount > 0)
    );
  }, [brandStoreProducts, brandCatalog, existingIdsSet, existingNamesSet, hiddenCategories, categoryImages, groupNameOverrides, lang]);

  const savedCustomCategories = useMemo(
    () => extractCustomCategoriesFromNotes(store.id, notes),
    [store.id, notes]
  );

  // Brand Category Cards (optional "ক্যাটাগরি অনুযায়ী" view inside Brand Products)
  const brandCategoryCards = useMemo(() => {
    const customBrandCats = Array.from(
      new Set([
        ...savedCustomCategories,
        ...brandStoreProducts
          .map((ep) => ep.product.category)
          .filter((cat) => Boolean(cat) && !CATEGORIES.some((c) => c.id === cat)),
      ])
    );

    const preset = CATEGORIES.filter((c) => !hiddenCategories.includes(c.id)).map((c) => {
      const inStockItems = brandStoreProducts.filter((ep) => ep.product.category === c.id);
      const lowItems = inStockItems.filter((ep) => ep.product.stock > 0 && ep.product.stock <= ep.product.minStock).length;
      const marketItems = brandCatalog.filter((item) => item.category === c.id);
      const notInStock = marketItems.filter(
        (item) => !existingIdsSet.has(item.id) && !existingNamesSet.has(item.name.trim().toLowerCase())
      );
      const meta = CATEGORY_MARKET_META[c.id];
      return {
        id: c.id,
        title: groupNameOverrides[`cat:${c.id}`] || (lang === 'bn' ? c.bn : c.en),
        subtitle: lang === 'bn' ? meta?.subtitleBn || '' : meta?.subtitleEn || '',
        image: categoryImages[c.id] || CATEGORY_IMAGES[getImageGroupForCategory(c.id)],
        inStockCount: inStockItems.length,
        totalVarieties: inStockItems.length + notInStock.length,
        lowCount: lowItems,
      };
    });

    const customs = customBrandCats
      .filter((cat) => !hiddenCategories.includes(cat))
      .map((cat) => {
        const inStockItems = brandStoreProducts.filter((ep) => ep.product.category === cat);
        const lowItems = inStockItems.filter((ep) => ep.product.stock > 0 && ep.product.stock <= ep.product.minStock).length;
        return {
          id: cat,
          title: groupNameOverrides[`cat:${cat}`] || cat,
          subtitle: lang === 'bn' ? 'নিজস্ব ব্র্যান্ড ক্যাটাগরি' : 'Custom brand category',
          image: categoryImages[cat] || CATEGORY_IMAGES[getImageGroupForCategory(cat)],
          inStockCount: inStockItems.length,
          totalVarieties: inStockItems.length,
          lowCount: lowItems,
        };
      });

    return [...preset, ...customs];
  }, [brandStoreProducts, brandCatalog, savedCustomCategories, hiddenCategories, categoryImages, groupNameOverrides, existingIdsSet, existingNamesSet, lang]);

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
      const lowItems = inStockItems.filter((ep) => ep.product.stock > 0 && ep.product.stock <= ep.product.minStock).length;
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

      const cleanBc = normalizeScannedBarcodeText(item.barcode);
      const compactBc = cleanBc ? bnToEnDigits(cleanBc).replace(/[\s-]+/g, '').toLowerCase() : '';
      const metaPayload = {
        productId: targetId,
        name: item.name,
        company: item.company,
        barcode: cleanBc,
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
      if (compactBc) {
        const bcKey = `bc_${bnToEnDigits(cleanBc).toLowerCase()}`;
        saveProductMetaOverride(store.id, bcKey, metaPayload);
        void syncSharedProductMetaNote(store, bcKey, metaPayload);
        const compactKey = `bc_${compactBc}`;
        if (compactKey !== bcKey) {
          saveProductMetaOverride(store.id, compactKey, metaPayload);
        }
      }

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
        await updateDoc(doc(db, 'stores', store.id, 'products', targetId), {
          ...payload,
          ...(userRole === 'owner' ? { authorizedEmails: getStoreEmailLists(store).authorizedEmails } : {}),
        });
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
      const compactBc = cleanBarcode ? bnToEnDigits(cleanBarcode).replace(/[\s-]+/g, '').toLowerCase() : '';
      const cleanCompany =
        company.trim() || (productOrigin === 'local' ? 'খোলা / বাজার' : '');
      if (category === '__custom__' && resolvedCategory && !CATEGORIES.some((c) => c.id === resolvedCategory)) {
        void syncCustomCategoryNote(store, resolvedCategory);
      }
      const metaPayload = {
        productId: targetId,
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
      if (imageUrl.trim().startsWith('data:image/')) {
        void syncSharedImageChunks(store, 'prod', targetId, imageUrl.trim());
      } else if (editing && !imageUrl.trim()) {
        void syncSharedImageChunks(store, 'prod', targetId, '');
      }
      if (compactBc) {
        const bcKey = `bc_${bnToEnDigits(cleanBarcode).toLowerCase()}`;
        saveProductMetaOverride(store.id, bcKey, metaPayload);
        void syncSharedProductMetaNote(store, bcKey, metaPayload);
        const compactKey = `bc_${compactBc}`;
        if (compactKey !== bcKey) {
          saveProductMetaOverride(store.id, compactKey, metaPayload);
        }
      }
      setShowModal(false);
      setPrefillCatalogId(null);
      onToast(
        lang === 'bn'
          ? `${productOrigin === 'brand' ? 'ব্র্যান্ড' : 'খোলা'} পণ্য স্টকে সংরক্ষিত হয়েছে`
          : 'Product saved to stock'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/products`);
    }
  };

  const handleConfirmPinAction = async () => {
    if (!pinAction) return;
    try {
      if (pinAction.kind === 'delete_product') {
        await deleteDoc(doc(db, 'stores', store.id, 'products', pinAction.product.id));
        onToast(lang === 'bn' ? 'পণ্য মুছে ফেলা হয়েছে' : 'Product deleted');
      } else if (pinAction.kind === 'delete_category') {
        await syncHiddenCategoryNote(store, pinAction.categoryId);
        setSelectedCategory(null);
        setCatMetaVersion((v) => v + 1);
        onToast(
          lang === 'bn'
            ? `"${pinAction.title}" ক্যাটাগরিটি বাদ দেওয়া হয়েছে`
            : `Category "${pinAction.title}" removed`
        );
      } else if (pinAction.kind === 'delete_company') {
        await syncHiddenCategoryNote(store, `comp:${pinAction.companyId}`);
        setSelectedCompanyId(null);
        setCatMetaVersion((v) => v + 1);
        onToast(
          lang === 'bn'
            ? `"${pinAction.title}" কোম্পানিটি বাদ দেওয়া হয়েছে`
            : `Company "${pinAction.title}" removed`
        );
      } else if (pinAction.kind === 'hide_catalog') {
        await syncHiddenCatalogItemNote(store, pinAction.item.id);
        setCatMetaVersion((v) => v + 1);
        onToast(
          lang === 'bn'
            ? `"${pinAction.item.name}" তালিকা থেকে বাদ দেওয়া হয়েছে`
            : `"${pinAction.item.name}" removed from list`
        );
      }
      setPinAction(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/inventory`);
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
  const activeCategoryTitle = selectedCategory
    ? groupNameOverrides[`cat:${selectedCategory}`] || getCategoryLabel(selectedCategory, lang)
    : '';

  useEffect(() => {
    if (selectedCompanyId && activeCompanyCard) {
      setGroupNameInput(activeCompanyCard.title);
    } else if (selectedCategory) {
      setGroupNameInput(activeCategoryTitle);
    } else {
      setGroupNameInput('');
    }
  }, [selectedCategory, selectedCompanyId, activeCategoryTitle, activeCompanyCard?.title]);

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
      if (listMode === 'low_stock' && (p.stock <= 0 || p.stock > p.minStock)) return false;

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
      if (
        hiddenCatalogIds.has(item.id) ||
        existingIdsSet.has(item.id) ||
        existingNamesSet.has(item.name.trim().toLowerCase())
      ) {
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
    hiddenCatalogIds,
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

  const totalSupplierDue = useMemo(
    () => suppliers.reduce((sum, s) => sum + Math.max(0, Number(s.dueAmount) || 0), 0),
    [suppliers]
  );

  return (
    <div className="space-y-4">
      {activeSection === 'purchases' ? (
        <>
          <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setActiveSection('stock')}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{lang === 'bn' ? 'স্টক ও ক্রয় মেনু' : 'Back'}</span>
              </button>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {lang === 'bn' ? 'ক্রয় ও সাপ্লায়ার হিসাব' : 'Purchases & Suppliers'}
              </h2>
            </div>

            {canManageStock && (
              <button
                type="button"
                onClick={() => setOpenNewPurchaseNonce((n) => n + 1)}
                className="min-h-[38px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'bn' ? 'নতুন ক্রয়' : 'New Purchase'}</span>
              </button>
            )}
          </div>

          <Suspense
            fallback={
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                {lang === 'bn' ? 'ক্রয় হিসাব লোড হচ্ছে...' : 'Loading purchases...'}
              </div>
            }
          >
            <PurchasesView
              store={store}
              products={products}
              suppliers={suppliers}
              purchases={purchases}
              notes={notes}
              metaSyncTick={metaSyncTick}
              userRole={userRole}
              openNewModalNonce={openNewPurchaseNonce}
              lang={lang}
              onToast={onToast}
            />
          </Suspense>
        </>
      ) : (
        <>
          {/* Clean Single-Row Top Toolbar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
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
                className="w-full min-h-[42px] pl-9 pr-9 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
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

            <div className="flex items-center gap-2 shrink-0">
              {(lowStockCount > 0 || listMode === 'low_stock') && (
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
                  className={`min-h-[42px] px-3 rounded-xl border text-xs font-extrabold whitespace-nowrap transition-colors ${
                    listMode === 'low_stock'
                      ? 'bg-amber-600 border-amber-600 text-white'
                      : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  {lang === 'bn' ? `কম স্টক (${lowStockCount})` : `Low Stock (${lowStockCount})`}
                </button>
              )}

              {canManageStock ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('purchases');
                    setOpenNewPurchaseNonce((n) => n + 1);
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 text-xs sm:text-sm font-extrabold flex items-center gap-1.5 whitespace-nowrap shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'নতুন ক্রয়' : 'New Purchase'}</span>
                </button>
              ) : (
                <span className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                  {lang === 'bn'
                    ? 'শুধু মালিক ও সহ-মালিক ক্রয় ও স্টক এন্ট্রি দিতে পারবেন · লাইভ স্টক'
                    : 'Owner / Co-Owner only for entry · Live stock'}
                </span>
              )}
            </div>
          </div>

          {/* Drill-down secondary actions (only shown inside Brand / Open / Search / Low Stock views) */}
          {(originTab !== null || isDrillDownActive) && canManageStock && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewCatBox((v) => !v)}
                className="min-h-[38px] px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন ক্যাটাগরি' : 'New Category'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openModal(undefined, {
                    defaultOrigin: originTab === 'local' ? 'local' : 'brand',
                    defaultCompany:
                      selectedCompanyId && activeCompanyCard ? activeCompanyCard.title : undefined,
                  })
                }
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {originTab === 'local'
                    ? lang === 'bn'
                      ? 'নতুন খোলা পণ্য'
                      : 'Add Open Product'
                    : lang === 'bn'
                    ? 'নতুন ব্র্যান্ড পণ্য'
                    : 'Add Brand Product'}
                </span>
              </button>
            </div>
          )}

          {(originTab !== null || isDrillDownActive) && canManageStock && showNewCatBox && (
            <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="text"
                maxLength={40}
                value={newCatInput}
                onChange={(e) => setNewCatInput(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'নতুন প্রোডাক্ট ক্যাটাগরির নাম লিখুন (যেমন: ফলমূল / বেকারি)...'
                    : 'Enter new product category...'
                }
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-indigo-200 bg-white text-sm"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingNewCat || !newCatInput.trim()}
                  onClick={async () => {
                    const clean = newCatInput.trim();
                    if (!clean) return;
                    setSavingNewCat(true);
                    await syncCustomCategoryNote(store, clean);
                    setSavingNewCat(false);
                    setNewCatInput('');
                    setShowNewCatBox(false);
                    onToast(lang === 'bn' ? `নতুন ক্যাটাগরি "${clean}" তৈরি হয়েছে` : `Category "${clean}" created`);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white text-xs font-extrabold"
                >
                  {savingNewCat ? '...' : lang === 'bn' ? 'ক্যাটাগরি সেভ করুন' : 'Save Category'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewCatBox(false);
                    setNewCatInput('');
                  }}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

      {/* ROOT VIEW: Clean 3-Row Unified List — ব্র্যান্ড প্রোডাক্ট, খোলা প্রোডাক্ট & ক্রয় ও সাপ্লায়ার হিসাব */}
      {originTab === null && !isDrillDownActive ? (
        <section className="space-y-3">
          <div className="px-1">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              {lang === 'bn' ? 'স্টক ও ক্রয়' : 'Stock & Purchases'}
            </h2>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden shadow-xs">
            {/* ROW 1: ব্র্যান্ড প্রোডাক্ট */}
            <button
              type="button"
              onClick={() => switchOriginTab('brand')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors active:bg-slate-100"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#184453] text-white flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                    {lang === 'bn' ? 'ব্র্যান্ড প্রোডাক্ট' : 'Brand Products'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                    {lang === 'bn'
                      ? `${brandCategoryCards.length} ক্যাটাগরি · স্টকে ${brandStoreProducts.length}টি · মোট ${brandCatalog.length}+`
                      : `${brandCategoryCards.length} categories · ${brandStoreProducts.length} in stock · ${brandCatalog.length}+`}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>

            {/* ROW 2: খোলা প্রোডাক্ট */}
            <button
              type="button"
              onClick={() => switchOriginTab('local')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors active:bg-slate-100"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                    {lang === 'bn' ? 'খোলা প্রোডাক্ট' : 'Open / Loose Products'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                    {lang === 'bn'
                      ? `সরাসরি খোলা পণ্যের তালিকা · স্টকে ${localStoreProducts.length}টি`
                      : `Direct list · ${localStoreProducts.length} open items in stock`}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>

            {/* ROW 3: ক্রয় ও সাপ্লায়ার হিসাব */}
            <button
              type="button"
              onClick={() => setActiveSection('purchases')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors active:bg-slate-100"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                    {lang === 'bn' ? 'ক্রয় ও সাপ্লায়ার হিসাব' : 'Purchases & Suppliers'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                    {lang === 'bn'
                      ? totalSupplierDue > 0
                        ? `মোট ${purchases.length}টি ক্রয় · সাপ্লায়ার দেনা ${formatMoney(totalSupplierDue)}`
                        : `মোট ${purchases.length}টি ক্রয় এন্ট্রি`
                      : totalSupplierDue > 0
                      ? `${purchases.length} purchases · Payable ${formatMoney(totalSupplierDue)}`
                      : `${purchases.length} purchase entries`}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          </div>
        </section>
      ) : !isDrillDownActive && originTab === 'brand' ? (
        /* BRAND PRODUCTS: Compact Categories Grid (Default) OR Company Grid */
        <section className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={resetToTwoOptions}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{lang === 'bn' ? 'স্টক প্রোডাক্ট' : 'Back'}</span>
              </button>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                {brandBrowseMode === 'category'
                  ? lang === 'bn'
                    ? 'ব্র্যান্ড প্রোডাক্ট — ক্যাটাগরি'
                    : 'Brand Products — Categories'
                  : lang === 'bn'
                  ? 'ব্র্যান্ড প্রোডাক্ট — কোম্পানি'
                  : 'Brand Products — Companies'}
              </h2>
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
                    ? `প্রোডাক্ট ক্যাটাগরি (${brandCategoryCards.length})`
                    : `By Category (${brandCategoryCards.length})`}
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
                    ? `কোম্পানি (${brandCompanyCards.length})`
                    : `By Company (${brandCompanyCards.length})`}
                </button>
              </div>
            </div>
          </div>

          {brandBrowseMode === 'company' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {brandCompanyCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setSelectedCompanyId(card.id);
                    setSelectedCategory(null);
                    setSubFilter('all');
                    setCompanyFilter('all');
                  }}
                  className="bg-white border border-slate-200 hover:border-[#184453] rounded-xl p-3 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] shadow-xs hover:shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={card.image}
                      alt={card.title}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-slate-200"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900 truncate">{card.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                        <span className="font-bold text-emerald-700">
                          {lang === 'bn' ? `স্টকে ${card.inStockCount}টি` : `${card.inStockCount} in stock`}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {lang === 'bn' ? `মোট ${card.totalVarieties}টি` : `${card.totalVarieties} total`}
                        </span>
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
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
                  className="bg-white border border-slate-200 hover:border-emerald-500 rounded-xl p-3 flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99] shadow-xs hover:shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={card.image}
                      alt={card.title}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-slate-200"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900 truncate">{card.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                        <span className="font-bold text-emerald-700">
                          {lang === 'bn' ? `স্টকে ${card.inStockCount}টি` : `${card.inStockCount} in stock`}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {lang === 'bn' ? `মোট ${card.totalVarieties}টি` : `${card.totalVarieties} items`}
                        </span>
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      ) : !isDrillDownActive && originTab === 'local' ? (
        /* LOCAL / OPEN-MARKET PRODUCTS: FLAT DIRECT LIST (NO SUB-CATEGORIES) */
        <section className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={resetToTwoOptions}
                className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{lang === 'bn' ? 'স্টক ও ক্রয়' : 'Back'}</span>
              </button>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                  {lang === 'bn'
                    ? `খোলা প্রোডাক্ট (${localStoreProducts.length}টি)`
                    : `Open Products (${localStoreProducts.length})`}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {lang === 'bn'
                    ? 'কোনো ক্যাটাগরি নেই — সরাসরি সব খোলা পণ্যের তালিকা'
                    : 'Direct list of all open/loose products'}
                </p>
              </div>
            </div>

            {canManageStock && (
              <button
                type="button"
                onClick={() => openModal(undefined, { defaultOrigin: 'local', defaultCat: 'others' })}
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'bn' ? 'নতুন খোলা পণ্য' : 'Add Open Item'}</span>
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {localStoreProducts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 space-y-2">
                <div>
                  {lang === 'bn'
                    ? 'এখনো কোনো খোলা পণ্য যোগ করা হয়নি।'
                    : 'No open products added yet.'}
                </div>
                {canManageStock && (
                  <button
                    type="button"
                    onClick={() => openModal(undefined, { defaultOrigin: 'local', defaultCat: 'others' })}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'প্রথম খোলা পণ্য যোগ করুন' : 'Add First Open Item'}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {localStoreProducts.map(({ product: p, meta }) => {
                  const low = p.stock > 0 && p.stock <= p.minStock;
                  const outOfStock = p.stock <= 0;
                  const hasSource =
                    Boolean(meta.company) &&
                    meta.company !== 'খোলা বাজার' &&
                    meta.company !== 'খোলা / লোকাল বাজার';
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
                          company={meta.company}
                          packBadge={meta.packBadge}
                          accentBg={meta.accentBg}
                          isCustomImage={meta.isCustomImage}
                          size="lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 truncate">{p.name}</div>
                          {hasSource && (
                            <div className="text-xs text-slate-600 mt-0.5 truncate">
                              {lang === 'bn' ? 'উৎস' : 'Source'}: {meta.company}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 tabular-nums">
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
                          <div
                            className={`text-sm font-bold tabular-nums ${
                              outOfStock ? 'text-slate-400' : low ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {p.stock} {p.unit}
                          </div>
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
                              onClick={() => setPinAction({ kind: 'delete_product', product: p })}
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
                        ? 'সব খোলা বিভাগ'
                        : 'All Open Groups'
                      : selectedCategory
                      ? lang === 'bn'
                        ? 'সব ক্যাটাগরি'
                        : 'All Categories'
                      : lang === 'bn'
                      ? 'ব্র্যান্ড / খোলা'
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
                  const low = p.stock > 0 && p.stock <= p.minStock;
                  const outOfStock = p.stock <= 0;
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
                          company={meta.company}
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
                                ? 'খোলা'
                                : 'Open'}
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

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-16 sm:pl-0">
                        <div className="text-left sm:text-right">
                          <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'বর্তমান স্টক' : 'Stock'}</div>
                          <div
                            className={`text-sm font-bold tabular-nums ${
                              outOfStock ? 'text-slate-400' : low ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {p.stock} {p.unit}
                          </div>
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
                              onClick={() => setPinAction({ kind: 'delete_product', product: p })}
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
                {filteredMarketCatalog.slice(0, visibleCatalogCount).map((item) => {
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
                          company={item.company}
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
                                ? 'খোলা'
                                : 'Open'}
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
              {filteredMarketCatalog.length > visibleCatalogCount && (
                <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCatalogCount((c) => c + 40)}
                    className="min-h-[40px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-extrabold text-[#184453] tabular-nums shadow-xs"
                  >
                    {lang === 'bn'
                      ? `আরও পণ্য দেখুন (+৪০টি) · বাকি ${filteredMarketCatalog.length - visibleCatalogCount}টি`
                      : `Load More (+40) · ${filteredMarketCatalog.length - visibleCatalogCount} remaining`}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Brand Category OR Company Photo Upload, Name Edit & PIN-Protected Delete */}
          {((selectedCategory || (selectedCompanyId && activeCompanyCard)) && canManageStock) && (() => {
            const isComp = Boolean(selectedCompanyId && activeCompanyCard);
            const targetImgKey = isComp ? `comp:${selectedCompanyId}` : selectedCategory!;
            const targetRenameKey = isComp ? `comp:${selectedCompanyId}` : `cat:${selectedCategory}`;
            const targetTitle = isComp ? activeCompanyCard!.title : activeCategoryTitle;
            const targetImgSrc = isComp
              ? activeCompanyCard!.image
              : categoryImages[selectedCategory!] || CATEGORY_IMAGES[getImageGroupForCategory(selectedCategory!)];
            return (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={targetImgSrc}
                      alt={targetTitle}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                        {isComp
                          ? lang === 'bn'
                            ? `কোম্পানির ছবি (${targetTitle})`
                            : `Company Photo (${targetTitle})`
                          : lang === 'bn'
                          ? `ক্যাটাগরির ছবি (${targetTitle})`
                          : `Category Photo (${targetTitle})`}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {isComp
                          ? lang === 'bn'
                            ? 'এই কোম্পানির উপরে অরিজিনাল ছবি (ক্যামেরা বা গ্যালারি থেকে) সেট করুন'
                            : 'Set a custom photo for this company card'
                          : lang === 'bn'
                          ? 'এই ক্যাটাগরির উপরে অরিজিনাল ছবি (ক্যামেরা বা গ্যালারি থেকে) সেট করুন'
                          : 'Set a custom photo for this category card'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={catFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await compressProductImageFile(file);
                          saveCategoryImageOverride(store.id, targetImgKey, dataUrl);
                          void syncSharedImageChunks(store, 'cat', targetImgKey, dataUrl);
                          setCatMetaVersion((v) => v + 1);
                          onToast(
                            isComp
                              ? lang === 'bn'
                                ? 'কোম্পানির ছবি আপডেট হয়েছে'
                                : 'Company photo updated'
                              : lang === 'bn'
                              ? 'ক্যাটাগরির ছবি আপডেট হয়েছে'
                              : 'Category photo updated'
                          );
                        } catch {
                          onToast(lang === 'bn' ? 'ছবি আপলোড করা যায়নি' : 'Failed to upload image', 'error');
                        } finally {
                          if (catFileInputRef.current) catFileInputRef.current.value = '';
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCatPhotoCamera(true)}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ক্যামেরা' : 'Camera'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => catFileInputRef.current?.click()}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ফটো গ্যালারি' : 'Gallery'}</span>
                    </button>
                    {categoryImages[targetImgKey] && (
                      <button
                        type="button"
                        onClick={() => {
                          saveCategoryImageOverride(store.id, targetImgKey, '');
                          void syncSharedImageChunks(store, 'cat', targetImgKey, '');
                          setCatMetaVersion((v) => v + 1);
                          onToast(
                            isComp
                              ? lang === 'bn'
                                ? 'কোম্পানির কাস্টম ছবি সরানো হয়েছে'
                                : 'Company photo removed'
                              : lang === 'bn'
                              ? 'ক্যাটাগরির কাস্টম ছবি সরানো হয়েছে'
                              : 'Category photo removed'
                          );
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-xs font-bold text-red-700"
                      >
                        {lang === 'bn' ? 'ছবি সরান' : 'Remove'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Name Edit / Rename Row */}
                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2">
                  <label className="text-xs font-bold text-slate-700 shrink-0">
                    {isComp
                      ? lang === 'bn'
                        ? 'কোম্পানির নাম এডিট করুন:'
                        : 'Edit Company Name:'
                      : lang === 'bn'
                      ? 'ক্যাটাগরির নাম এডিট করুন:'
                      : 'Edit Category Name:'}
                  </label>
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      type="text"
                      value={groupNameInput}
                      onChange={(e) => setGroupNameInput(e.target.value)}
                      placeholder={targetTitle}
                      className="flex-1 min-w-0 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                    />
                    <button
                      type="button"
                      disabled={savingGroupName || !groupNameInput.trim()}
                      onClick={async () => {
                        const clean = groupNameInput.trim();
                        if (!clean) return;
                        setSavingGroupName(true);
                        try {
                          await syncGroupNameOverrideNote(store, targetRenameKey, clean);
                          setCatMetaVersion((v) => v + 1);
                          onToast(
                            isComp
                              ? lang === 'bn'
                                ? `কোম্পানির নাম "${clean}" হিসেবে সংরক্ষিত হয়েছে`
                                : `Company renamed to "${clean}"`
                              : lang === 'bn'
                              ? `ক্যাটাগরির নাম "${clean}" হিসেবে সংরক্ষিত হয়েছে`
                              : `Category renamed to "${clean}"`
                          );
                        } finally {
                          setSavingGroupName(false);
                        }
                      }}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[#184453] hover:bg-[#14323A] disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      {savingGroupName
                        ? lang === 'bn'
                          ? 'সেভ হচ্ছে...'
                          : 'Saving...'
                        : lang === 'bn'
                        ? 'নাম সেভ করুন'
                        : 'Save Name'}
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {isComp
                      ? lang === 'bn'
                        ? 'এই কোম্পানিটি রাখতে না চাইলে মালিকের পিন দিয়ে ডিলিট করতে পারবেন।'
                        : 'Remove this company securely using Owner PIN.'
                      : lang === 'bn'
                      ? 'এই ক্যাটাগরিটি রাখতে না চাইলে মালিকের পিন দিয়ে ডিলিট করতে পারবেন।'
                      : 'Remove this category securely using Owner PIN.'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPinAction(
                        isComp
                          ? {
                              kind: 'delete_company',
                              companyId: selectedCompanyId!,
                              title: targetTitle,
                            }
                          : {
                              kind: 'delete_category',
                              categoryId: selectedCategory!,
                              title: targetTitle,
                            }
                      )
                    }
                    className="min-h-[38px] px-3.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {isComp
                        ? lang === 'bn'
                          ? 'এই কোম্পানি ডিলিট করুন'
                          : 'Delete This Company'
                        : lang === 'bn'
                        ? 'এই ক্যাটাগরি ডিলিট করুন'
                        : 'Delete This Category'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}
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
                    <span>{lang === 'bn' ? 'খোলা প্রোডাক্ট' : 'Open / Loose'}</span>
                  </button>
                </div>
              </div>

              {/* Barcode + Scan */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {productOrigin === 'local'
                    ? lang === 'bn'
                      ? 'বারকোড নম্বর (ঐচ্ছিক)'
                      : 'Barcode (Optional)'
                    : lang === 'bn'
                    ? 'বারকোড নম্বর (স্ক্যান করুন অথবা লিখুন)'
                    : 'Barcode (Scan or Enter)'}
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

              {/* Photo Upload + Google Image Search */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-3">
                  <ProductThumb
                    imageUrl={imageUrl || undefined}
                    name={name || 'Product'}
                    category={category}
                    company={company}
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
                        onClick={() => setShowPhotoCamera(true)}
                        className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ক্যামেরা' : 'Camera'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ফটো গ্যালারি' : 'Photo Gallery'}</span>
                      </button>
                      <a
                        href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
                          `${name || company || 'grocery product'} bangladesh pack`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 text-xs font-bold text-blue-700 inline-flex items-center gap-1"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'Google ছবি খুঁজুন' : 'Search Google Images'}</span>
                      </a>
                      {imageUrl && (
                        <button
                          type="button"
                          onClick={() => setImageUrl('')}
                          className="min-h-[36px] px-2.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-xs font-bold text-red-700"
                        >
                          {lang === 'bn' ? 'ছবি সরান' : 'Remove'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <input
                  type="url"
                  value={imageUrl.startsWith('data:') ? '' : imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'অথবা ছবির লিংক পেস্ট করুন (https://...)'
                      : 'Or paste image URL (https://...)'
                  }
                  className="w-full min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>

              <div className={productOrigin === 'local' ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-2 gap-3'}>
                {productOrigin !== 'local' && (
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
                      {savedCustomCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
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
                )}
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
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div>
                  {canManageStock && (editing || editingCatalogItem) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (editing) {
                          const target = editing;
                          setShowModal(false);
                          setPinAction({ kind: 'delete_product', product: target });
                        } else if (editingCatalogItem) {
                          const target = editingCatalogItem;
                          setShowModal(false);
                          setEditingCatalogItem(null);
                          setPinAction({ kind: 'hide_catalog', item: target });
                        }
                      }}
                      className="min-h-[42px] px-3.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'এই পণ্যটি বাদ দিন' : 'Remove Product'}</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setShowModal(false);
                      setEditingCatalogItem(null);
                    }}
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

      {showPhotoCamera && (
        <CustomerPhotoModal
          lang={lang}
          title={lang === 'bn' ? 'পণ্যের ছবি তুলুন (ক্যামেরা)' : 'Capture Product Photo'}
          customerName={name.trim() || undefined}
          initialPhoto={imageUrl || undefined}
          forceCameraOnOpen={true}
          onSave={(dataUrl) => {
            setImageUrl(dataUrl);
            setShowPhotoCamera(false);
          }}
          onClose={() => setShowPhotoCamera(false)}
        />
      )}

      {showCatPhotoCamera && (selectedCategory || (selectedCompanyId && activeCompanyCard)) && (() => {
        const isComp = Boolean(selectedCompanyId && activeCompanyCard);
        const targetImgKey = isComp ? `comp:${selectedCompanyId}` : selectedCategory!;
        const targetTitle = isComp ? activeCompanyCard!.title : activeCategoryTitle;
        return (
          <CustomerPhotoModal
            lang={lang}
            title={
              isComp
                ? lang === 'bn'
                  ? `কোম্পানির ছবি তুলুন (${targetTitle})`
                  : 'Capture Company Photo'
                : lang === 'bn'
                ? `ক্যাটাগরির ছবি তুলুন (${targetTitle})`
                : 'Capture Category Photo'
            }
            customerName={targetTitle}
            initialPhoto={categoryImages[targetImgKey] || undefined}
            forceCameraOnOpen={true}
            onSave={(dataUrl) => {
              saveCategoryImageOverride(store.id, targetImgKey, dataUrl);
              void syncSharedImageChunks(store, 'cat', targetImgKey, dataUrl);
              setCatMetaVersion((v) => v + 1);
              setShowCatPhotoCamera(false);
              onToast(
                isComp
                  ? lang === 'bn'
                    ? 'কোম্পানির ছবি আপডেট হয়েছে'
                    : 'Company photo updated'
                  : lang === 'bn'
                  ? 'ক্যাটাগরির ছবি আপডেট হয়েছে'
                  : 'Category photo updated'
              );
            }}
            onClose={() => setShowCatPhotoCamera(false)}
          />
        );
      })()}

      <PinConfirmModal
        open={Boolean(pinAction)}
        title={
          pinAction?.kind === 'delete_category'
            ? lang === 'bn'
              ? 'ক্যাটাগরি ডিলিট সিকিউরিটি'
              : 'Confirm Category Delete'
            : pinAction?.kind === 'delete_company'
            ? lang === 'bn'
              ? 'কোম্পানি ডিলিট সিকিউরিটি'
              : 'Confirm Company Delete'
            : lang === 'bn'
            ? 'পণ্য বাদ দেওয়ার সিকিউরিটি'
            : 'Confirm Product Remove'
        }
        description={
          pinAction?.kind === 'delete_product'
            ? lang === 'bn'
              ? `"${pinAction.product.name}" স্টক তালিকা থেকে মুছে ফেলতে মালিকের প্রাইভেট পিন দিন।`
              : `Enter Owner Security PIN to delete "${pinAction.product.name}".`
            : pinAction?.kind === 'delete_category'
            ? lang === 'bn'
              ? `"${pinAction.title}" ক্যাটাগরিটি তালিকা থেকে বাদ দিতে মালিকের প্রাইভেট পিন দিন।`
              : `Enter Owner Security PIN to delete category "${pinAction.title}".`
            : pinAction?.kind === 'delete_company'
            ? lang === 'bn'
              ? `"${pinAction.title}" কোম্পানিটি তালিকা থেকে বাদ দিতে মালিকের প্রাইভেট পিন দিন।`
              : `Enter Owner Security PIN to delete company "${pinAction.title}".`
            : pinAction?.kind === 'hide_catalog'
            ? lang === 'bn'
              ? `"${pinAction.item.name}" পণ্যটি তালিকা থেকে বাদ দিতে মালিকের প্রাইভেট পিন দিন।`
              : `Enter Owner Security PIN to remove "${pinAction.item.name}".`
            : ''
        }
        expectedPin={store.ownerPin || ''}
        lang={lang}
        onConfirm={handleConfirmPinAction}
        onCancel={() => setPinAction(null)}
      />

      <datalist id="inv-units-list">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
        </>
      )}
    </div>
  );
};
