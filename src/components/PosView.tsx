import React, { Suspense, lazy, useEffect, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { ArrowLeft, Camera, MapPin, Minus, Plus, ScanBarcode, Search, ShoppingBag, Trash2, UserCheck, UserPlus, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists, isDummySeedStaffEmail, isDummySeedStaffId } from '../data/seedStore';
import { syncSharedCustomerMetaNote } from '../utils/customerArchive';
import { Customer, Language, Product, Purchase, Sale, SaleItem, StaffMember, StoreConfig, UserRole } from '../types';
import { UNITS, formatMoney, generateDocId, getCategoryLabel, getTodayISO, maskPhone } from '../i18n';
import {
  BarcodeOrSearchMatch,
  ResolvedProductDisplay,
  findMatchByBarcode,
  isReadableProductLabel,
  normalizeScannedBarcodeText,
  resolveProductDisplay,
} from '../utils/productMeta';
import { resolveCustomerIdentity, saveCustomerMetaOverride, suggestNextSerialNo } from '../utils/customerMeta';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';
import { ProductThumb } from './ProductThumb';
import { CustomerPhotoModal } from './CustomerPhotoModal';

const BarcodeScannerModal = lazy(() =>
  import('./BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);

const POS_CUSTOM_CATEGORIES: Array<{ id: string; bn: string; en: string }> = [
  { id: 'khola', bn: 'খোলা প্রোডাক্ট', en: 'Open Products' },
  { id: 'cigarette', bn: 'সিগারেট', en: 'Cigarette' },
  { id: 'rice_dal_atta', bn: 'চাল, ডাল, আটা', en: 'Rice, Dal, Flour' },
  { id: 'soap_paste_detergent', bn: 'সাবান, পেস্ট, ডিটারজেন্ট', en: 'Soap, Paste, Detergent' },
  { id: 'cream_facewash', bn: 'ক্রিম ও ফেসওয়াশ', en: 'Cream & Facewash' },
  { id: 'baby', bn: 'বেবি আইটেম', en: 'Baby Items' },
  { id: 'all_oil', bn: 'তেল (ব্যবহারিক + ভোজ্য তেল)', en: 'Oil (Hair & Edible)' },
  { id: 'packet_spices', bn: 'প্যাকেট মসলা', en: 'Packet Spices' },
  { id: 'milk_tea_biscuit', bn: 'গুড়া দুধ, চা, বিস্কুট', en: 'Powder Milk, Tea, Biscuit' },
  { id: 'sauce_jelly', bn: 'সস, জেলি, চাটনি', en: 'Sauce, Jelly, Chutney' },
  { id: 'nuts_dates', bn: 'বাদাম ও খেজুর', en: 'Nuts & Dates' },
  { id: 'frozen_water_icecream', bn: 'ফ্রোজেন, পানি, আইসক্রিম', en: 'Frozen, Water, Ice Cream' },
  { id: 'others', bn: 'অন্যান্য', en: 'Others' },
];

function classifyPosProductCategory(p: Product, meta: ResolvedProductDisplay): string {
  if (meta.productType === 'local') return 'khola';
  const cat = (p.category || '').trim().toLowerCase();
  const hay = `${p.name} ${meta.company} ${cat}`.toLowerCase();

  // Direct category IDs first (exact sync with Stock/Purchases CATEGORIES)
  if (cat === 'cigarette' || cat === 'সিগারেট') return 'cigarette';
  if (cat === 'cream_facewash' || cat === 'ক্রিম ও ফেসওয়াশ') return 'cream_facewash';
  if (cat === 'baby' || cat === 'বেবি আইটেম') return 'baby';
  if (cat === 'sauce_jelly' || cat === 'সস, জেলি, চাটনি') return 'sauce_jelly';
  if (cat === 'nuts_dates' || cat === 'বাদাম ও খেজুর') return 'nuts_dates';
  if (cat === 'frozen_icecream' || cat === 'beverage' || cat === 'ফ্রোজেন, পানি, আইসক্রিম') {
    return 'frozen_water_icecream';
  }
  if (cat === 'oil' || cat === 'hair_oil') return 'all_oil';
  if (cat === 'soap' || cat === 'shampoo' || cat === 'toothpaste' || cat === 'household') {
    if (/cream|face\s?wash|ফেসওয়াশ|ফেস ওয়াশ|ক্রিম|লোশন|পন্ডস|ফেয়ার|নিভিয়া/.test(hay)) {
      return 'cream_facewash';
    }
    return 'soap_paste_detergent';
  }
  if (cat === 'rice' || cat === 'lentils' || cat === 'flour') return 'rice_dal_atta';
  if (cat === 'spices' || cat === 'salt') return 'packet_spices';
  if (cat === 'dairy_tea' || cat === 'snacks' || cat === 'noodles') return 'milk_tea_biscuit';

  // Keyword fallback for custom / renamed / Bangla categories
  if (/cigarette|tobacco|biri|সিগারেট|বিড়ি|বেনসন|গোল্ডলিফ|গোললিফ|গোল্ড লিফ|ডার্বি|হলিউড|স্টার|মার্লবরো|নেভি/.test(hay)) {
    return 'cigarette';
  }
  if (/baby|বেবি|ডায়াপার|diaper|সেরেলাক|cerelac|ন্যান|ল্যাকটোজেন|হুইস্কাস|বাচ্চা/.test(hay)) {
    return 'baby';
  }
  if (/cream|face\s?wash|lotion|ক্রিম|ফেসওয়াশ|ফেস ওয়াশ|লোশন|পন্ডস|ফেয়ার|নিভিয়া|গার্নিয়ার|ময়েশ্চারাইজার/.test(hay)) {
    return 'cream_facewash';
  }
  if (/sauce|jelly|chutney|pickle|আচার|সস|জেলি|চাটনি|কেচাপ|মধু|জ্যাম/.test(hay)) {
    return 'sauce_jelly';
  }
  if (/nut|almond|cashew|date|raisin|বাদাম|খেজুর|কিসমিস|কিশমিশ|পিস্তা|আখরোট/.test(hay)) {
    return 'nuts_dates';
  }
  if (
    /frozen|water|ice\s?cream|drink|juice|cola|ফ্রোজেন|পানি|আইসক্রিম|সফট|ড্রিংক|জুস|মোজো|স্পিড|কোক|মাম|কিনলে|ফ্রুটো|সেভেন\s?আপ|স্প্রাইট/.test(hay)
  ) {
    return 'frozen_water_icecream';
  }
  if (/oil|ghee|তেল|ঘি|সয়াবিন|সরিষা|নারিকেল|প্যারাসুট|তিলের|সরিষার/.test(hay)) {
    return 'all_oil';
  }
  if (
    /soap|paste|toothpaste|detergent|powder|shampoo|saban|সাবান|পেস্ট|টুথপেস্ট|ডিটারজেন্ট|হুইল|সার্ফ|রিন|শ্যাম্পু|ভিম|হারপিক|লাক্স|লাইফবয়|ডেটল|স্যাভলন|ব্রাশ/.test(hay)
  ) {
    return 'soap_paste_detergent';
  }
  if (/rice|dal|lentil|atta|maida|suji|চাল|ডাল|আটা|ময়দা|সুজি|ছোলা|মসুর|মুগ|পোলাও|মিনিকেট|নাজিরশাইল/.test(hay)) {
    return 'rice_dal_atta';
  }
  if (/spice|masala|salt|হলুদ|মরিচ|জিরা|ধনিয়া|মসলা|লবণ|রাধুনী|রাঁধুনি|এলাচ|দারুচিনি|লবঙ্গ|গরম\s?মসলা/.test(hay)) {
    return 'packet_spices';
  }
  if (/milk|tea|biscuit|noodle|দুধ|গুড়া\s?দুধ|গুঁড়া\s?দুধ|চা|বিস্কুট|নুডুলস|নুডলস|চিপস|কেক|কফি|সেমাই|চিনি/.test(hay)) {
    return 'milk_tea_biscuit';
  }
  return 'others';
}

type CartDraftItem = SaleItem & {
  qtyText: string;
  priceText: string;
  discountText: string;
};

interface PosBranchDraft {
  cart: CartDraftItem[];
  selectedCustomerId: string;
  walkinName?: string;
  walkinPhone?: string;
  walkinDetails?: string;
  saleDate: string;
  paymentMethod: 'cash' | 'mobile' | 'due';
  mobileProvider: string;
  mobileTrx: string;
  extraDiscountInput: string;
  paidInput: string;
  posCategoryOpen?: boolean;
  posSelectedCat: string | null;
}

const POS_DRAFT_BY_STORE: Record<string, PosBranchDraft> = {};

interface Props {
  store: StoreConfig;
  products: Product[];
  purchases?: Purchase[];
  customers: Customer[];
  staff: StaffMember[];
  userRole: UserRole;
  currentUserEmail: string;
  salesCount: number;
  lang: Language;
  onSaleCreated: (sale: Sale) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const PosView: React.FC<Props> = ({
  store,
  products,
  purchases = [],
  customers,
  staff,
  userRole,
  currentUserEmail,
  salesCount,
  lang,
  onSaleCreated,
  onToast,
}) => {
  const initialDraft = POS_DRAFT_BY_STORE[store.id];
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [showProductList, setShowProductList] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const cartSectionRef = React.useRef<HTMLDivElement>(null);
  const handleBarcodeDetectedRef = React.useRef<(rawCode: string) => void>(() => {});
  const [cart, setCart] = useState<CartDraftItem[]>(() => initialDraft?.cart || []);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    () => initialDraft?.selectedCustomerId || 'cash_walkin'
  );
  const [walkinName, setWalkinName] = useState<string>(() => initialDraft?.walkinName || '');
  const [walkinPhone, setWalkinPhone] = useState<string>(() => initialDraft?.walkinPhone || '');
  const [walkinDetails, setWalkinDetails] = useState<string>(() => initialDraft?.walkinDetails || '');
  const [showWalkinEditor, setShowWalkinEditor] = useState<boolean>(
    () => Boolean(initialDraft?.walkinName || initialDraft?.walkinPhone || initialDraft?.walkinDetails)
  );
  const [saleDate, setSaleDate] = useState<string>(() => initialDraft?.saleDate || getTodayISO(0));
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mobile' | 'due'>(
    () => initialDraft?.paymentMethod || 'cash'
  );
  const [mobileProvider, setMobileProvider] = useState(() => initialDraft?.mobileProvider || 'bKash');
  const [mobileTrx, setMobileTrx] = useState(() => initialDraft?.mobileTrx || '');
  const [extraDiscountInput, setExtraDiscountInput] = useState<string>(
    () => initialDraft?.extraDiscountInput || ''
  );
  const [paidInput, setPaidInput] = useState<string>(() => initialDraft?.paidInput || '');
  const [submitting, setSubmitting] = useState(false);

  const grantedEmailSet = new Set(
    [
      ...(store.authorizedEmails || []),
      ...(store.managerEmails || []),
      ...(store.salesmanEmails || []),
      ...(store.coOwnerEmails || []),
    ]
      .map((e) => (e || '').trim().toLowerCase())
      .filter((e) => e && !isDummySeedStaffEmail(e))
  );
  const activeSalesStaff = staff.filter((s) => {
    if (!s.active) return false;
    const em = (s.email || '').trim().toLowerCase();
    if (!em || isDummySeedStaffId(s.id) || isDummySeedStaffEmail(em)) return false;
    return grantedEmailSet.has(em);
  });
  const loggedInStaff = activeSalesStaff.find(
    (s) => s.email.trim().toLowerCase() === currentUserEmail.trim().toLowerCase()
  );
  const [selectedSalesmanId, setSelectedSalesmanId] = useState<string>(
    () => (userRole !== 'owner' && loggedInStaff ? loggedInStaff.id : '')
  );

  // Add Customer Modal state (Cash, Temporary Credit, Monthly/Permanent Credit)
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showQuickCustPhotoModal, setShowQuickCustPhotoModal] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddr, setNewCustAddr] = useState('');
  const [newCustSerial, setNewCustSerial] = useState('');
  const [newCustPhoto, setNewCustPhoto] = useState('');
  const [newCustMode, setNewCustMode] = useState<'cash' | 'temp_credit' | 'monthly_credit'>('monthly_credit');
  const [newCustDueDate, setNewCustDueDate] = useState(getTodayISO(7));

  const openQuickAddCustomer = (defaultMode: 'cash' | 'temp_credit' | 'monthly_credit' = 'monthly_credit') => {
    setNewCustMode(defaultMode);
    setNewCustSerial(suggestNextSerialNo(store.id, defaultMode, customers));
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddr('');
    setNewCustPhoto('');
    setNewCustDueDate(getTodayISO(7));
    setShowAddCustomer(true);
  };

  // Inline "+ Add Item" inside Cart (Type Item Name with Stock Autocomplete OR Custom Item)
  const [showCartItemAdder, setShowCartItemAdder] = useState(false);
  const [customItemName, setCustomItemName] = useState('');
  const [customItemFocused, setCustomItemFocused] = useState(false);
  const [customItemMatchedProdId, setCustomItemMatchedProdId] = useState<string>('');
  const [customItemUnit, setCustomItemUnit] = useState('পিস');
  const [customItemQty, setCustomItemQty] = useState('1');
  const [customItemPrice, setCustomItemPrice] = useState('');
  const [customItemDiscount, setCustomItemDiscount] = useState('');

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [posCategoryOpen, setPosCategoryOpen] = useState<boolean>(
    () => initialDraft?.posCategoryOpen ?? false
  );
  const [posSelectedCat, setPosSelectedCat] = useState<string | null>(
    () => initialDraft?.posSelectedCat ?? null
  );

  useEffect(() => {
    POS_DRAFT_BY_STORE[store.id] = {
      cart,
      selectedCustomerId,
      walkinName,
      walkinPhone,
      walkinDetails,
      saleDate,
      paymentMethod,
      mobileProvider,
      mobileTrx,
      extraDiscountInput,
      paidInput,
      posCategoryOpen,
      posSelectedCat,
    };
  }, [
    store.id,
    cart,
    selectedCustomerId,
    walkinName,
    walkinPhone,
    walkinDetails,
    saleDate,
    paymentMethod,
    mobileProvider,
    mobileTrx,
    extraDiscountInput,
    paidInput,
    posCategoryOpen,
    posSelectedCat,
  ]);

  const posCategoryGroups = React.useMemo(() => {
    const bucketMap = new Map<string, Product[]>();
    POS_CUSTOM_CATEGORIES.forEach((c) => bucketMap.set(c.id, []));

    products.forEach((p) => {
      const meta = resolveProductDisplay(store.id, p);
      const bucketId = classifyPosProductCategory(p, meta);
      const arr = bucketMap.get(bucketId) || [];
      arr.push(p);
      bucketMap.set(bucketId, arr);
    });

    return POS_CUSTOM_CATEGORIES.map((c) => {
      const items = (bucketMap.get(c.id) || []).sort((a, b) => {
        const aIn = a.stock > 0 ? 1 : 0;
        const bIn = b.stock > 0 ? 1 : 0;
        if (aIn !== bIn) return bIn - aIn;
        return a.name.localeCompare(b.name, 'bn');
      });
      return {
        id: c.id,
        label: lang === 'bn' ? c.bn : c.en,
        count: items.length,
        inStockCount: items.filter((p) => p.stock > 0).length,
        items,
      };
    });
  }, [products, store.id, lang]);

  const posSelectedCategoryMeta = posSelectedCat
    ? posCategoryGroups.find((g) => g.id === posSelectedCat) || null
    : null;
  const posCategoryProducts = posSelectedCategoryMeta ? posSelectedCategoryMeta.items : [];

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const meta = resolveProductDisplay(store.id, p);
      const matchesCategory = selectedCategory === 'all' || p.category === selectedCategory;
      if (!matchesCategory) return false;
      return (
        !q ||
        p.name.toLowerCase().includes(q) ||
        meta.company.toLowerCase().includes(q) ||
        (meta.barcode && meta.barcode.includes(q))
      );
    });
  }, [products, search, selectedCategory, store.id]);

  // Extract unique purchased item names (not already in products list) for autocomplete
  const purchasedExtraNames = React.useMemo(() => {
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
    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((name) => !q || name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [purchases, products, search]);

  const addProductToCart = (p: Product) => {
    if (p.stock <= 0) {
      onToast(lang === 'bn' ? 'স্টক শেষ!' : 'Out of stock!', 'warning');
      return;
    }
    const meta = resolveProductDisplay(store.id, p);
    const unitDefDiscount = Math.max(0, meta.defaultDiscount || 0);

    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.productId === p.id);
      if (existingIdx >= 0) {
        const copy = [...prev];
        const curr = copy[existingIdx];
        const nextQty = Number((curr.qty + 1).toFixed(2));
        if (nextQty > p.stock) {
          onToast(lang === 'bn' ? 'স্টকে এর বেশি নেই' : 'Max stock reached', 'warning');
          return prev;
        }
        const gross = nextQty * curr.price;
        const nextDisc = Math.min(gross, Number(((curr.itemDiscount || 0) + unitDefDiscount).toFixed(2)));
        const lineTotal = Math.max(0, Number((gross - nextDisc).toFixed(2)));
        copy[existingIdx] = {
          ...curr,
          qty: nextQty,
          qtyText: String(nextQty),
          itemDiscount: nextDisc,
          discountText: nextDisc > 0 ? String(nextDisc) : '',
          total: lineTotal,
        };
        return copy;
      }
      const safeDisc = Math.min(p.sellingPrice, unitDefDiscount);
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

  const addMatchedBarcodeItemToCart = (matched: BarcodeOrSearchMatch) => {
    if (matched.productId) {
      const storeProd = products.find((p) => p.id === matched.productId);
      if (storeProd) {
        addProductToCart(storeProd);
        setCustomItemMatchedProdId('');
        setCustomItemName('');
        setCustomItemFocused(false);
        setShowCartItemAdder(false);
        setSearch('');
        setSearchFocused(false);
        cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        if (storeProd.stock > 0) {
          const discText = matched.defaultDiscount > 0 ? ` · ছাড়: ${formatMoney(matched.defaultDiscount)}` : '';
          onToast(
            lang === 'bn'
              ? `${storeProd.name} (${formatMoney(storeProd.sellingPrice)}${discText}) — বিক্রয় ঝুড়িতে যোগ হয়েছে`
              : `${storeProd.name} added to cart`
          );
        }
        return;
      }
    }

    const unitDefDisc = Math.max(0, matched.defaultDiscount || 0);
    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (c) =>
          c.name.trim().toLowerCase() === matched.name.trim().toLowerCase() &&
          c.price === matched.sellingPrice
      );
      if (existingIdx >= 0) {
        const copy = [...prev];
        const curr = copy[existingIdx];
        const nextQty = Number((curr.qty + 1).toFixed(2));
        const gross = nextQty * curr.price;
        const nextDisc = Math.min(gross, Number(((curr.itemDiscount || 0) + unitDefDisc).toFixed(2)));
        copy[existingIdx] = {
          ...curr,
          qty: nextQty,
          qtyText: String(nextQty),
          itemDiscount: nextDisc,
          discountText: nextDisc > 0 ? String(nextDisc) : '',
          total: Math.max(0, Number((gross - nextDisc).toFixed(2))),
        };
        return copy;
      }
      const safeDisc = Math.min(matched.sellingPrice, unitDefDisc);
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

    setCustomItemMatchedProdId('');
    setCustomItemName('');
    setCustomItemFocused(false);
    setShowCartItemAdder(false);
    setSearch('');
    setSearchFocused(false);
    cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const discText = unitDefDisc > 0 ? ` · ছাড়: ${formatMoney(unitDefDisc)}` : '';
    onToast(
      lang === 'bn'
        ? `${matched.name} (${formatMoney(matched.sellingPrice)}${discText}) — বিক্রয় ঝুড়িতে যোগ হয়েছে`
        : `${matched.name} added to cart`
    );
  };

  const handleBarcodeDetected = (rawCode: string) => {
    const code = normalizeScannedBarcodeText(rawCode);
    setShowScanner(false);
    if (!code) return;
    const matched = findMatchByBarcode(store.id, code, products);
    if (matched) {
      addMatchedBarcodeItemToCart(matched);
      return;
    }
    setSearch(code);
    if (isReadableProductLabel(code)) {
      setCustomItemMatchedProdId('');
      setCustomItemName(code);
      setCustomItemQty('1');
      setShowCartItemAdder(true);
    }
    onToast(
      lang === 'bn'
        ? `বারকোড (${code}) কেনা/স্টক পণ্যে পাওয়া যায়নি। নাম ও দাম লিখে "+ ঝুড়িতে বসান" চাপুন।`
        : `Barcode (${code}) not found in purchased/stock items.`,
      'warning'
    );
  };

  handleBarcodeDetectedRef.current = handleBarcodeDetected;

  // Global listener for handheld USB/Bluetooth barcode scanners when no input/modal is focused
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;

    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (showScanner || showAddCustomer || showQuickCustPhotoModal) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();
      if (now - lastKeyTime > 70) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 4) {
          const code = buffer;
          buffer = '';
          e.preventDefault();
          handleBarcodeDetectedRef.current(code);
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [showScanner, showAddCustomer, showQuickCustPhotoModal]);

  // Stock & Purchase autocomplete suggestions when typing inside "+ পণ্য যোগ" item name input
  const adderStockMatches = React.useMemo(() => {
    const q = customItemName.trim().toLowerCase();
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
  }, [products, store.id, customItemName]);

  const adderPurchasedMatches = React.useMemo(() => {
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
    const q = customItemName.trim().toLowerCase();
    return Array.from(map.values())
      .filter((name) => !q || name.toLowerCase().includes(q))
      .slice(0, 4);
  }, [purchases, products, customItemName]);

  const addCustomItemToCart = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFlexNumber(customItemQty);
    const price = parseFlexNumber(customItemPrice);
    const disc = Math.max(0, parseFlexNumber(customItemDiscount));
    const cleanName = customItemName.trim();
    if (!cleanName || price < 0) return;
    if (qty <= 0) {
      onToast(lang === 'bn' ? 'সঠিক পরিমাণ (Qty) লিখুন' : 'Enter a valid quantity', 'warning');
      return;
    }

    const linkedProduct =
      (customItemMatchedProdId && products.find((p) => p.id === customItemMatchedProdId)) ||
      products.find((p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()) ||
      null;

    if (linkedProduct) {
      if (linkedProduct.stock <= 0) {
        onToast(lang === 'bn' ? 'স্টক শেষ!' : 'Out of stock!', 'warning');
        return;
      }
      const existingStockIdx = cart.findIndex((c) => c.productId === linkedProduct.id);
      const alreadyQty = existingStockIdx >= 0 ? cart[existingStockIdx].qty : 0;
      if (alreadyQty + qty > linkedProduct.stock) {
        onToast(
          lang === 'bn'
            ? `স্টকে সর্বোচ্চ ${linkedProduct.stock} ${linkedProduct.unit} আছে`
            : `Max stock is ${linkedProduct.stock} ${linkedProduct.unit}`,
          'warning'
        );
        return;
      }
      if (existingStockIdx >= 0) {
        const curr = cart[existingStockIdx];
        const nextQty = Number((curr.qty + qty).toFixed(2));
        const gross = nextQty * curr.price;
        const nextDisc = Math.min(gross, Number(((curr.itemDiscount || 0) + disc).toFixed(2)));
        updateCartDraftLine(existingStockIdx, {
          qty: nextQty,
          qtyText: String(nextQty),
          price,
          priceText: price > 0 ? String(price) : '',
          itemDiscount: nextDisc,
          discountText: nextDisc > 0 ? String(nextDisc) : '',
        });
      } else {
        const gross = qty * price;
        const safeDisc = Math.min(gross, disc);
        const lineTotal = Math.max(0, Number((gross - safeDisc).toFixed(2)));
        setCart((prev) => [
          ...prev,
          {
            productId: linkedProduct.id,
            name: linkedProduct.name,
            unit: customItemUnit.trim() || linkedProduct.unit || 'পিস',
            qty,
            qtyText: String(qty),
            price,
            priceText: price > 0 ? String(price) : '',
            purchasePrice: linkedProduct.purchasePrice,
            itemDiscount: safeDisc,
            discountText: safeDisc > 0 ? String(safeDisc) : '',
            total: lineTotal,
          },
        ]);
      }
    } else {
      const existingIdx = cart.findIndex(
        (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase() && c.price === price
      );
      if (existingIdx >= 0) {
        const curr = cart[existingIdx];
        const nextQty = Number((curr.qty + qty).toFixed(2));
        const gross = nextQty * price;
        const nextDisc = Math.min(gross, Number(((curr.itemDiscount || 0) + disc).toFixed(2)));
        updateCartDraftLine(existingIdx, {
          qty: nextQty,
          qtyText: String(nextQty),
          itemDiscount: nextDisc,
          discountText: nextDisc > 0 ? String(nextDisc) : '',
        });
      } else {
        const gross = qty * price;
        const safeDisc = Math.min(gross, disc);
        const lineTotal = Math.max(0, Number((gross - safeDisc).toFixed(2)));
        setCart((prev) => [
          ...prev,
          {
            productId: generateDocId('custom'),
            name: cleanName,
            unit: customItemUnit.trim() || 'পিস',
            qty,
            qtyText: String(qty),
            price,
            priceText: price > 0 ? String(price) : '',
            purchasePrice: price * 0.85,
            itemDiscount: safeDisc,
            discountText: safeDisc > 0 ? String(safeDisc) : '',
            total: lineTotal,
          },
        ]);
      }
    }
    setCustomItemMatchedProdId('');
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemQty('1');
    setCustomItemDiscount('');
    setCustomItemFocused(false);
    setShowCartItemAdder(false);
    onToast(lang === 'bn' ? 'পণ্য ঝুড়িতে যোগ হয়েছে' : 'Item added to cart');
  };

  const updateCartDraftLine = (idx: number, patch: Partial<CartDraftItem>) => {
    setCart((prev) => {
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

  const stepCartQty = (idx: number, delta: number) => {
    const curr = cart[idx];
    if (!curr) return;
    const nextQty = Math.max(1, Number(((curr.qty || 0) + delta).toFixed(2)));
    const prod = products.find((p) => p.id === curr.productId);
    if (prod && delta > 0 && nextQty > prod.stock) {
      onToast(lang === 'bn' ? 'স্টকে এর বেশি নেই' : 'Max stock reached', 'warning');
      return;
    }
    updateCartDraftLine(idx, { qty: nextQty, qtyText: String(nextQty) });
  };

  const removeCartLine = (idx: number) => {
    setCart((prev) => prev.filter((_, i) => i !== idx));
  };

  const rawSubtotal = cart.reduce((acc, i) => acc + i.qty * i.price, 0);
  const itemDiscountTotal = cart.reduce((acc, i) => acc + (i.itemDiscount || 0), 0);
  const afterItemDisc = Math.max(0, rawSubtotal - itemDiscountTotal);
  const extraDiscountVal = parseFlexNumber(extraDiscountInput);
  const safeExtraDisc = Math.max(0, Math.min(afterItemDisc, extraDiscountVal));
  const totalDiscount = Number((itemDiscountTotal + safeExtraDisc).toFixed(2));
  const grandTotal = Math.max(0, Number((afterItemDisc - safeExtraDisc).toFixed(2)));

  let paidAmount =
    paidInput === ''
      ? paymentMethod === 'due'
        ? 0
        : grandTotal
      : Math.max(0, parseFlexNumber(paidInput));
  if (paidAmount > grandTotal) paidAmount = grandTotal;
  const dueAmount = Math.max(0, Number((grandTotal - paidAmount).toFixed(2)));

  const handleSaveQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;
    const custId = generateDocId('cust');
    const resolvedType: 'cash' | 'credit' = newCustMode === 'cash' ? 'cash' : 'credit';
    const isTemp = newCustMode === 'cash' || newCustMode === 'temp_credit';
    const ts = serverTimestamp();

    const { authorizedEmails: authEmails } = getStoreEmailLists(store);
    const batch = writeBatch(db);
    const cleanCustPhone = bnToEnDigits(newCustPhone.trim()) || '01700000000';
    batch.set(doc(db, 'stores', store.id, 'customers', custId), {
      ownerUid: store.ownerUid,
      name: newCustName.trim(),
      phone: cleanCustPhone,
      address: newCustAddr.trim(),
      customerType: resolvedType,
      isTemporary: isTemp,
      dueDate: resolvedType === 'credit' ? newCustDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', store.id, 'publicCustomers', custId), {
      ownerUid: store.ownerUid,
      name: newCustName.trim(),
      maskedPhone: maskPhone(cleanCustPhone),
      customerType: resolvedType,
      dueDate: resolvedType === 'credit' ? newCustDueDate : '',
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
      const chosenSerial =
        bnToEnDigits(newCustSerial.trim()) || suggestNextSerialNo(store.id, targetBucket, customers);
      saveCustomerMetaOverride(store.id, custId, {
        serialNo: chosenSerial,
        photoUrl: newCustPhoto || undefined,
      });
      void syncSharedCustomerMetaNote(store, custId, { serialNo: chosenSerial });
      setSelectedCustomerId(custId);
      if (resolvedType === 'credit') {
        setPaymentMethod('due');
        setPaidInput('0');
      } else {
        setPaymentMethod('cash');
        setPaidInput('');
      }
      setShowAddCustomer(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustAddr('');
      setNewCustSerial('');
      setNewCustPhoto('');
      onToast(
        resolvedType === 'cash'
          ? lang === 'bn'
            ? 'নগদ কাস্টমার যুক্ত হয়েছে'
            : 'Cash customer added'
          : newCustMode === 'temp_credit'
          ? lang === 'bn'
            ? 'সাময়িক বাকি কাস্টমার যুক্ত হয়েছে'
            : 'Temporary credit customer saved'
          : lang === 'bn'
          ? 'মাসিক/স্থায়ী বাকি কাস্টমার ট্র্যাকিং নং ও ছবিসহ যুক্ত হয়েছে'
          : 'Monthly/Permanent credit customer saved'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${custId}`);
    }
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0 || submitting) return;
    if (cart.some((i) => i.qty <= 0)) {
      onToast(
        lang === 'bn' ? 'প্রতিটি পণ্যের সঠিক পরিমাণ (০-এর বেশি) লিখুন।' : 'Enter a valid quantity (> 0) for each item.',
        'warning'
      );
      return;
    }
    const selectedCust = customers.find((c) => c.id === selectedCustomerId);

    if (dueAmount > 0 && (!selectedCust || selectedCust.customerType === 'cash')) {
      onToast(
        lang === 'bn'
          ? 'বাকি রাখতে হলে "বাকি কাস্টমার" নির্বাচন করুন অথবা নতুন বাকি কাস্টমার যোগ করুন।'
          : 'Please select or create a Credit Customer when recording Due.',
        'warning'
      );
      return;
    }

    setSubmitting(true);
    const saleId = generateDocId('sale');
    const invoiceNo = `INV-${1001 + salesCount}`;
    const voucherType: 'cash' | 'credit' =
      dueAmount > 0 || (selectedCust && selectedCust.customerType === 'credit') ? 'credit' : 'cash';

    const customerName = selectedCust
      ? selectedCust.name
      : walkinName.trim() || (lang === 'bn' ? 'নগদ কাস্টমার' : 'Cash Customer');
    const customerPhone = selectedCust ? selectedCust.phone : walkinPhone.trim();
    const walkinAddrClean = selectedCust ? selectedCust.address || '' : walkinDetails.trim();
    const mobileInfo =
      paymentMethod === 'mobile'
        ? `${mobileProvider}${mobileTrx.trim() ? ` (${mobileTrx.trim()})` : ''}`
        : '';

    const { authorizedEmails: authEmails } = getStoreEmailLists(store);
    const chosenStaff =
      userRole !== 'owner' && loggedInStaff
        ? loggedInStaff
        : activeSalesStaff.find((s) => s.id === selectedSalesmanId);
    const salesmanName = chosenStaff
      ? chosenStaff.name
      : userRole === 'owner'
      ? lang === 'bn'
        ? 'মালিক (সরাসরি কাউন্টার)'
        : 'Owner (Direct Counter)'
      : currentUserEmail;
    const salesmanEmail = chosenStaff ? chosenStaff.email : currentUserEmail.toLowerCase();

    const cleanCartItems: SaleItem[] = cart.map(({ qtyText: _qt, priceText: _pt, discountText: _dt, ...rest }) => ({
      ...rest,
      unit: rest.unit.trim() || 'পিস',
    }));

    const batch = writeBatch(db);
    const ts = serverTimestamp();

    const salePayload = {
      ownerUid: store.ownerUid,
      invoiceNo,
      date: saleDate || getTodayISO(0),
      voucherType,
      customerId: selectedCust ? selectedCust.id : 'cash_walkin',
      customerName,
      customerPhone,
      paymentMethod,
      mobileInfo,
      salesmanName,
      salesmanEmail,
      items: cleanCartItems,
      subtotal: Number(rawSubtotal.toFixed(2)),
      itemDiscountTotal: Number(itemDiscountTotal.toFixed(2)),
      extraDiscount: Number(safeExtraDisc.toFixed(2)),
      discount: totalDiscount,
      total: grandTotal,
      paid: paidAmount,
      due: dueAmount,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(doc(db, 'stores', store.id, 'sales', saleId), salePayload);

    batch.set(doc(db, 'stores', store.id, 'publicVouchers', saleId), {
      ownerUid: store.ownerUid,
      invoiceNo,
      date: saleDate || getTodayISO(0),
      voucherType,
      customerId: selectedCust ? selectedCust.id : 'cash_walkin',
      customerName,
      paymentMethod,
      items: cleanCartItems.map((i) => ({
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        price: i.price,
        itemDiscount: i.itemDiscount,
        total: i.total,
      })),
      subtotal: Number(rawSubtotal.toFixed(2)),
      discount: totalDiscount,
      total: grandTotal,
      paid: paidAmount,
      due: dueAmount,
      portalPublic: Boolean(store.publicPortalEnabled),
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    cleanCartItems.forEach((item) => {
      const prod = products.find((p) => p.id === item.productId);
      if (prod) {
        const nextStock = Math.max(0, Number((prod.stock - item.qty).toFixed(2)));
        batch.update(doc(db, 'stores', store.id, 'products', prod.id), {
          stock: nextStock,
          updatedAt: ts,
        });
      }
    });

    if (selectedCust) {
      const nextPurchased = Number((selectedCust.totalPurchased + grandTotal).toFixed(2));
      const nextPaid = Number((selectedCust.totalPaid + paidAmount).toFixed(2));
      const nextDue = Number((selectedCust.due + dueAmount).toFixed(2));
      batch.update(doc(db, 'stores', store.id, 'customers', selectedCust.id), {
        totalPurchased: nextPurchased,
        totalPaid: nextPaid,
        due: nextDue,
        ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', selectedCust.id), {
        totalPurchased: nextPurchased,
        totalPaid: nextPaid,
        due: nextDue,
        ...(userRole === 'owner' ? { authorizedEmails: authEmails } : {}),
        updatedAt: ts,
      });
    }

    try {
      await batch.commit();
      const custIdentity = selectedCust ? resolveCustomerIdentity(store.id, selectedCust, customers) : null;
      const createdSale: Sale = {
        id: saleId,
        ...salePayload,
        customerAddress: walkinAddrClean,
        customerSerialNo: custIdentity?.serialNo || '',
      };
      delete POS_DRAFT_BY_STORE[store.id];
      setCart([]);
      setWalkinName('');
      setWalkinPhone('');
      setWalkinDetails('');
      setShowWalkinEditor(false);
      setExtraDiscountInput('');
      setPaidInput('');
      setMobileTrx('');
      onToast(
        voucherType === 'credit'
          ? lang === 'bn'
            ? `${saleDate} তারিখের বাকি ভাউচার তৈরি হয়েছে!`
            : `Credit voucher for ${saleDate} created!`
          : lang === 'bn'
          ? 'নগদ ভাউচার তৈরি হয়েছে!'
          : 'Cash voucher created!'
      );
      onSaleCreated(createdSale);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/sales/${saleId}`);
    } finally {
      setSubmitting(false);
    }
  };

  const openManualAddWithQuery = (prefillName: string) => {
    setCustomItemMatchedProdId('');
    setCustomItemName(prefillName.trim());
    setCustomItemUnit('পিস');
    setCustomItemQty('1');
    setCustomItemPrice('');
    setCustomItemDiscount('');
    setShowCartItemAdder(true);
    setSearchFocused(false);
    setSearch('');
  };

  const showSearchSuggestions = searchFocused && search.trim().length > 0;

  return (
    <div className={showProductList ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start' : 'max-w-3xl mx-auto space-y-4'}>
      {/* Search, All Items & Barcode Scan Bar */}
      <div className={showProductList ? 'lg:col-span-6 space-y-3.5' : 'space-y-3'}>
        <div className="relative bg-white border border-slate-200 rounded-2xl p-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => {
                const val = e.target.value;
                const clean = val.trim();
                if (/^\d{8,}$/.test(bnToEnDigits(clean))) {
                  const matched = findMatchByBarcode(store.id, clean, products);
                  if (matched) {
                    addMatchedBarcodeItemToCart(matched);
                    return;
                  }
                }
                setSearch(val);
                setSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const matched = findMatchByBarcode(store.id, search.trim(), products);
                  if (matched) {
                    e.preventDefault();
                    addMatchedBarcodeItemToCart(matched);
                    return;
                  }
                  if (filteredProducts.length === 1 && filteredProducts[0].stock > 0) {
                    e.preventDefault();
                    addProductToCart(filteredProducts[0]);
                    setSearch('');
                    setSearchFocused(false);
                    onToast(`${filteredProducts[0].name} ঝুড়িতে যোগ হয়েছে`);
                  }
                }
              }}
              placeholder={
                lang === 'bn'
                  ? 'কেনা/স্টকের পণ্যের নাম লিখুন বা বারকোড স্ক্যান করুন...'
                  : 'Type purchased/stock product name or scan barcode...'
              }
              className="w-full min-h-[42px] pl-9 pr-8 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowProductList((v) => !v)}
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0"
          >
            {showProductList
              ? lang === 'bn'
                ? 'তালিকা লুকান'
                : 'Hide List'
              : lang === 'bn'
              ? 'সব পণ্য'
              : 'All Items'}
          </button>
          <button
            type="button"
            onClick={() => setShowScanner(true)}
            className="min-h-[42px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <ScanBarcode className="w-4 h-4" />
            <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
          </button>

          {/* Live Autocomplete Suggestions Dropdown (Stock + Purchased Items + Manual Entry) */}
          {showSearchSuggestions && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden max-h-80 overflow-y-auto divide-y divide-slate-100">
              {filteredProducts.slice(0, 8).map((p) => {
                const out = p.stock <= 0;
                const meta = resolveProductDisplay(store.id, p);
                const inCartCount = cart.find((c) => c.productId === p.id)?.qty || 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={out}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      addProductToCart(p);
                      onToast(
                        lang === 'bn'
                          ? `${p.name} ঝুড়িতে যোগ হয়েছে (${inCartCount + 1})`
                          : `${p.name} added (${inCartCount + 1})`
                      );
                    }}
                    className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-emerald-50/70 disabled:opacity-50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProductThumb
                        imageUrl={meta.imageUrl}
                        name={p.name}
                        category={p.category}
                        company={meta.company}
                        packBadge={meta.packBadge}
                        accentBg={meta.accentBg}
                        isCustomImage={meta.isCustomImage}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{p.name}</span>
                          {inCartCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0 tabular-nums">
                              {lang === 'bn' ? `ঝুড়িতে ${inCartCount}` : `×${inCartCount}`}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {meta.company} · {lang === 'bn' ? 'স্টক' : 'Stock'}: {p.stock} {p.unit}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                        {formatMoney(p.sellingPrice)}/{p.unit}
                      </span>
                      <span className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                        <Plus className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}

              {purchasedExtraNames.map((itemName) => (
                <button
                  key={`pur-${itemName}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => openManualAddWithQuery(itemName)}
                  className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-indigo-50/70"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-indigo-900 truncate">{itemName}</div>
                    <div className="text-[10px] text-indigo-600 font-semibold">
                      {lang === 'bn' ? 'ক্রয় তালিকা থেকে পাওয়া গেছে — দাম বসিয়ে যোগ করুন' : 'From Purchases — set price to add'}
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-800 text-[11px] font-bold shrink-0">
                    + {lang === 'bn' ? 'যোগ' : 'Add'}
                  </span>
                </button>
              ))}

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openManualAddWithQuery(search)}
                className="w-full text-left px-3.5 py-2.5 bg-amber-50/70 hover:bg-amber-100/70 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-amber-950 truncate">
                    + "{search.trim()}" {lang === 'bn' ? 'হাতে লিখে ঝুড়িতে যোগ করুন' : 'Add manually to cart'}
                  </div>
                  <div className="text-[10px] text-amber-800">
                    {lang === 'bn' ? 'স্টকে না থাকলেও পরিমাণ ও দর দিয়ে বিক্রি করুন' : 'Enter qty & price directly'}
                  </div>
                </div>
                <Plus className="w-4 h-4 text-amber-800 shrink-0" />
              </button>
            </div>
          )}
        </div>

        {/* Unified Full-Width Light 'পণ্য ক্যাটাগরি' Browser (13 Ordered Categories; খোলা প্রোডাক্ট opens direct list) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              if (posCategoryOpen && posSelectedCat === null) {
                setPosCategoryOpen(false);
              } else {
                setPosCategoryOpen(true);
                setPosSelectedCat(null);
              }
            }}
            className={`w-full px-4 py-3.5 sm:px-5 sm:py-4 rounded-xl border-2 text-left transition-all flex items-center justify-between gap-3 ${
              posCategoryOpen
                ? 'bg-gradient-to-r from-emerald-100 via-teal-100 to-sky-100 border-emerald-500 shadow-md'
                : 'bg-gradient-to-r from-emerald-50 via-teal-50 to-sky-50 border-teal-300 hover:border-teal-500 shadow-sm'
            }`}
          >
            <div className="min-w-0">
              <div className="text-base sm:text-xl font-black tracking-tight truncate bg-gradient-to-r from-teal-700 via-emerald-700 to-indigo-700 bg-clip-text text-transparent">
                {lang === 'bn' ? 'পণ্য ক্যাটাগরি' : 'Product Categories'}
              </div>
              <div className="mt-1 inline-flex items-center px-2 py-0.5 rounded-full bg-white/85 border border-teal-200 text-[11px] sm:text-xs font-bold text-teal-800 tabular-nums">
                {lang === 'bn'
                  ? `মোট ${posCategoryGroups.length}টি ক্যাটাগরি · ${products.length}টি পণ্য`
                  : `${posCategoryGroups.length} categories · ${products.length} items`}
              </div>
            </div>
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-teal-600 to-indigo-600 text-white text-base font-black flex items-center justify-center shrink-0 shadow-xs">
              {posCategoryOpen ? '▾' : '▸'}
            </span>
          </button>

          {posCategoryOpen && (
            <div className="border-t border-slate-100 pt-2.5">
              {posSelectedCat === null ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-bold text-slate-600">
                      {lang === 'bn' ? 'ক্যাটাগরি নির্বাচন করুন' : 'Select Category'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPosCategoryOpen(false)}
                      className="text-[11px] text-slate-500 hover:text-slate-800 font-semibold"
                    >
                      {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {posCategoryGroups.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setPosSelectedCat(cat.id)}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          cat.id === 'khola'
                            ? 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100/80'
                            : 'border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300'
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-900 leading-snug">{cat.label}</div>
                        <div className="text-[10px] text-emerald-700 font-semibold mt-0.5 tabular-nums">
                          {cat.count} {lang === 'bn' ? 'টি পণ্য' : 'items'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                    <button
                      type="button"
                      onClick={() => setPosSelectedCat(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'সব ক্যাটাগরি' : 'All Categories'}
                    </button>
                    <span className="text-xs font-bold text-emerald-900 truncate">
                      {posSelectedCategoryMeta?.label || posSelectedCat} ({posCategoryProducts.length})
                    </span>
                  </div>
                  {posCategoryProducts.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">
                      {lang === 'bn'
                        ? 'এই ক্যাটাগরিতে এখনো কোনো পণ্য এন্ট্রি দেওয়া হয়নি'
                        : 'No products in this category yet'}
                    </div>
                  ) : (
                    <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-100">
                      {posCategoryProducts.map((p) => {
                        const out = p.stock <= 0;
                        const meta = resolveProductDisplay(store.id, p);
                        const inCartQty = cart.find((c) => c.productId === p.id)?.qty || 0;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              addProductToCart(p);
                              if (p.stock > 0) {
                                onToast(
                                  lang === 'bn'
                                    ? `${p.name} ঝুড়িতে যোগ হয়েছে (${Number((inCartQty + 1).toFixed(2))} ${p.unit})`
                                    : `${p.name} added to cart (${Number((inCartQty + 1).toFixed(2))} ${p.unit})`
                                );
                              }
                            }}
                            disabled={out}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 disabled:opacity-50 transition-colors ${
                              inCartQty > 0 ? 'bg-emerald-50/80 hover:bg-emerald-100/70' : 'hover:bg-emerald-50/70'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <ProductThumb
                                imageUrl={meta.imageUrl}
                                name={p.name}
                                category={p.category}
                                company={meta.company}
                                packBadge={meta.packBadge}
                                accentBg={meta.accentBg}
                                isCustomImage={meta.isCustomImage}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900 truncate">{p.name}</div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {meta.company}
                                  {meta.defaultDiscount > 0 && (
                                    <span className="ml-1.5 text-amber-700 font-bold tabular-nums">
                                      · {lang === 'bn' ? 'ছাড়' : 'Disc'}: {formatMoney(meta.defaultDiscount)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right">
                                <div className="text-xs font-bold text-emerald-700 tabular-nums">
                                  {formatMoney(p.sellingPrice)}
                                  <span className="text-[10px] font-normal text-slate-500">/{p.unit}</span>
                                </div>
                                <div className={`text-[10px] tabular-nums ${out ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                                  {out
                                    ? lang === 'bn'
                                      ? 'স্টক শেষ'
                                      : 'Out'
                                    : `${lang === 'bn' ? 'স্টক' : 'Stock'}: ${p.stock}`}
                                </div>
                              </div>
                              {inCartQty > 0 && (
                                <span className="px-2 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold tabular-nums whitespace-nowrap shadow-xs">
                                  ✓ {inCartQty} {p.unit}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Product List (Hidden by default; shown when toggled via 'সব পণ্য') */}
        {showProductList && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                {lang === 'bn' ? 'প্রোডাক্ট লিস্ট (ক্লিক করে ঝুড়িতে যোগ করুন)' : 'Product List (Click to Add to Cart)'}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {filteredProducts.length} {lang === 'bn' ? 'টি পণ্য' : 'items'}
              </span>
            </div>
            <div className="px-3 py-2 bg-white border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
              {[
                { id: 'all', bn: 'সব', en: 'All' },
                { id: 'salt', bn: 'লবণ', en: 'Salt' },
                { id: 'spices', bn: 'মসলা', en: 'Spices' },
                { id: 'rice', bn: 'চাল', en: 'Rice' },
                { id: 'lentils', bn: 'ডাল', en: 'Lentils' },
                { id: 'oil', bn: 'ভোজ্য তেল', en: 'Edible Oil' },
                { id: 'hair_oil', bn: 'ব্যবহারিক তেল', en: 'Hair Oil' },
                { id: 'flour', bn: 'আটা/ময়দা', en: 'Flour' },
                { id: 'sugar', bn: 'চিনি', en: 'Sugar' },
                { id: 'dairy_tea', bn: 'চা/দুধ', en: 'Tea/Dairy' },
                { id: 'snacks', bn: 'বিস্কুট/নাস্তা', en: 'Snacks' },
                { id: 'soap', bn: 'সাবান', en: 'Soap' },
                { id: 'shampoo', bn: 'শ্যাম্পু', en: 'Shampoo' },
                { id: 'toothpaste', bn: 'টুথপেস্ট', en: 'Toothpaste' },
                { id: 'beverage', bn: 'পানীয়', en: 'Beverage' },
                { id: 'household', bn: 'গৃহস্থালি', en: 'Household' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-[#184453] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang === 'bn' ? cat.bn : cat.en}
                </button>
              ))}
            </div>
            <div className="max-h-[580px] overflow-y-auto divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {lang === 'bn' ? 'কোনো পণ্য পাওয়া যায়নি' : 'No products found'}
                </div>
              ) : (
                filteredProducts.map((p) => {
                  const out = p.stock <= 0;
                  const meta = resolveProductDisplay(store.id, p);
                  const inCartQty = cart.find((c) => c.productId === p.id)?.qty || 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToCart(p)}
                      disabled={out}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 disabled:opacity-50 transition-colors ${
                        inCartQty > 0 ? 'bg-emerald-50/80 hover:bg-emerald-100/70' : 'hover:bg-emerald-50/60'
                      }`}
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
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-600 truncate mt-0.5">
                            <span className="font-semibold text-indigo-700">{meta.company}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{getCategoryLabel(p.category, lang)}</span>
                            {meta.defaultDiscount > 0 && (
                              <span className="ml-1.5 text-amber-700 font-bold tabular-nums">
                                · {lang === 'bn' ? 'ছাড়' : 'Disc'}: {formatMoney(meta.defaultDiscount)}
                              </span>
                            )}
                          </div>
                          {meta.barcode && (
                            <div className="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">
                              {meta.barcode}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-sm font-bold text-emerald-700 tabular-nums">
                            {formatMoney(p.sellingPrice)}
                            <span className="text-[10px] font-normal text-slate-500">/{p.unit}</span>
                          </div>
                          <div
                            className={`text-[11px] tabular-nums ${
                              p.stock <= p.minStock ? 'text-amber-700 font-semibold' : 'text-slate-500'
                            }`}
                          >
                            {p.stock} {p.unit}
                          </div>
                        </div>
                        {inCartQty > 0 ? (
                          <span className="px-2 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold tabular-nums whitespace-nowrap shadow-xs">
                            ✓ {inCartQty} {p.unit}
                          </span>
                        ) : (
                          <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                            <Plus className="w-4 h-4" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right / Main: Sales Cart Ordered Strictly: Header -> Add Item (Opt) -> 1st Customer/Date -> 2nd Salesman/Role -> 3rd Product List & Sale Details */}
      <div
        ref={cartSectionRef}
        className={`${showProductList ? 'lg:col-span-6 lg:sticky lg:top-32' : ''} bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs`}
      >
        <div className="px-4 py-3 border-b border-slate-200 bg-emerald-50/60 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-emerald-700" />
            <h2 className="text-sm font-bold text-slate-900">
              {lang === 'bn' ? 'বিক্রয় ঝুড়ি' : 'Sales Cart'} ({cart.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCartItemAdder((v) => !v)}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'পণ্য যোগ' : 'Add Item'}</span>
            </button>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setExtraDiscountInput('');
                  setPaidInput('');
                }}
                className="text-xs font-semibold text-red-600 hover:underline px-1.5"
              >
                {lang === 'bn' ? 'খালি' : 'Clear'}
              </button>
            )}
          </div>
        </div>

        {/* Shared Bangla/English Units Datalist */}
        <datalist id="pos-units-list">
          {UNITS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>

        {/* Inline "+ পণ্য যোগ" Drawer: Typing Product Name Matches Uploaded/Purchased Stock Live */}
        {showCartItemAdder && (
          <div className="p-3.5 bg-indigo-50/70 border-b border-indigo-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-indigo-900">
                {lang === 'bn'
                  ? 'পণ্যের নাম লিখুন (স্টক/কেনা পণ্যের সাথে মিলবে বা নতুন লিখুন)'
                  : 'Type item name (matches stock/purchased items or enter custom)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowCartItemAdder(false);
                  setCustomItemFocused(false);
                }}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={addCustomItemToCart} className="grid grid-cols-12 gap-2">
              <div className="relative col-span-12">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'পণ্যের নাম লিখুন (বাংলা/ইংরেজি) *' : 'Item Name *'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={customItemName}
                    onFocus={() => setCustomItemFocused(true)}
                    onBlur={() => setTimeout(() => setCustomItemFocused(false), 180)}
                    onChange={(e) => {
                      const val = e.target.value;
                      const clean = val.trim();
                      if (/^\d{8,}$/.test(bnToEnDigits(clean))) {
                        const matched = findMatchByBarcode(store.id, clean, products);
                        if (matched) {
                          addMatchedBarcodeItemToCart(matched);
                          return;
                        }
                      }
                      setCustomItemName(val);
                      setCustomItemMatchedProdId('');
                      setCustomItemFocused(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customItemName.trim()) {
                        const matched = findMatchByBarcode(store.id, customItemName.trim(), products);
                        if (matched) {
                          e.preventDefault();
                          addMatchedBarcodeItemToCart(matched);
                        }
                      }
                    }}
                    placeholder={lang === 'bn' ? 'পণ্যের নাম লিখুন *' : 'Type item name *'}
                    className="flex-1 min-w-0 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    title={lang === 'bn' ? 'বারকোড স্ক্যান করে ঝুড়িতে বসান' : 'Scan barcode to add to cart'}
                    className="min-h-[38px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-xs"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
                  </button>
                </div>

                {customItemFocused && (adderStockMatches.length > 0 || adderPurchasedMatches.length > 0) && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-indigo-200 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100">
                    {adderStockMatches.map((p) => {
                      const meta = resolveProductDisplay(store.id, p);
                      const inCartCount = cart.find((c) => c.productId === p.id)?.qty || 0;
                      return (
                        <div
                          key={p.id}
                          className="px-3 py-2 hover:bg-emerald-50/70 flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onMouseDown={(ev) => ev.preventDefault()}
                            onClick={() => {
                              setCustomItemMatchedProdId(p.id);
                              setCustomItemName(p.name);
                              setCustomItemUnit(p.unit || 'পিস');
                              setCustomItemPrice(p.sellingPrice > 0 ? String(p.sellingPrice) : '');
                              setCustomItemDiscount(meta.defaultDiscount > 0 ? String(meta.defaultDiscount) : '');
                              setCustomItemFocused(false);
                            }}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                              <span className="truncate">{p.name}</span>
                              {inCartCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                                  ×{inCartCount}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate tabular-nums">
                              {meta.company} · {lang === 'bn' ? 'স্টক' : 'Stock'}: {p.stock} {p.unit} · {formatMoney(p.sellingPrice)}/{p.unit}
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={p.stock <= 0}
                            onMouseDown={(ev) => ev.preventDefault()}
                            onClick={() => {
                              addProductToCart(p);
                              onToast(
                                lang === 'bn'
                                  ? `${p.name} ঝুড়িতে +১ যোগ হয়েছে`
                                  : `${p.name} +1 added`
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-[11px] font-bold shrink-0"
                          >
                            +১
                          </button>
                        </div>
                      );
                    })}
                    {adderPurchasedMatches.map((itemName) => (
                      <button
                        key={`add-pur-${itemName}`}
                        type="button"
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => {
                          setCustomItemMatchedProdId('');
                          setCustomItemName(itemName);
                          setCustomItemFocused(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-bold text-indigo-900 truncate">{itemName}</span>
                        <span className="text-[10px] font-semibold text-indigo-600 shrink-0">
                          {lang === 'bn' ? 'ক্রয় তালিকা' : 'Purchased'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="col-span-4 sm:col-span-3">
                <label className="block text-[10px] text-slate-600 mb-0.5">{lang === 'bn' ? 'পরিমাণ *' : 'Qty *'}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={customItemQty}
                  onChange={(e) => setCustomItemQty(sanitizeFlexDecimalInput(e.target.value))}
                  placeholder="1"
                  className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                />
              </div>
              <div className="col-span-4 sm:col-span-3">
                <label className="block text-[10px] text-slate-600 mb-0.5">{lang === 'bn' ? 'একক' : 'Unit'}</label>
                <input
                  type="text"
                  list="pos-units-list"
                  value={customItemUnit}
                  onChange={(e) => setCustomItemUnit(e.target.value)}
                  placeholder={lang === 'bn' ? 'পিস/কেজি' : 'Unit'}
                  className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 bg-white text-xs"
                />
              </div>
              <div className="col-span-4 sm:col-span-3">
                <label className="block text-[10px] text-slate-600 mb-0.5">{lang === 'bn' ? 'দর (৳) *' : 'Price (৳) *'}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={customItemPrice}
                  onChange={(e) => setCustomItemPrice(sanitizeFlexDecimalInput(e.target.value))}
                  placeholder="0"
                  className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <label className="block text-[10px] text-slate-600 mb-0.5">{lang === 'bn' ? 'ছাড় (৳)' : 'Disc (৳)'}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={customItemDiscount}
                  onChange={(e) => setCustomItemDiscount(sanitizeFlexDecimalInput(e.target.value))}
                  placeholder="0"
                  className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                />
              </div>
              <button
                type="submit"
                className="col-span-6 sm:col-span-12 min-h-[36px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold self-end"
              >
                {lang === 'bn' ? '+ ঝুড়িতে বসান' : '+ Insert Item'}
              </button>
            </form>
          </div>
        )}

        {/* ১ম ধাপ: কাস্টমার ইনফরমেশন ও তারিখ */}
        <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800">
            {lang === 'bn' ? '১. কাস্টমার ইনফরমেশন ও তারিখ' : '1. Customer Information & Date'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  {lang === 'bn' ? 'কাস্টমার' : 'Customer'}
                </label>
                <button
                  type="button"
                  onClick={() => openQuickAddCustomer('monthly_credit')}
                  className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-0.5"
                >
                  <UserPlus className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'নতুন কাস্টমার যোগ' : 'Add Customer'}</span>
                </button>
              </div>
              {selectedCustomerId === 'cash_walkin' ? (
                <button
                  type="button"
                  onClick={() => setShowWalkinEditor((prev) => !prev)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50/60 text-left flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {walkinName.trim()
                      ? `${walkinName.trim()}${walkinPhone.trim() ? ` (${walkinPhone.trim()})` : ''}`
                      : lang === 'bn'
                      ? 'নগদ কাস্টমার (অস্থায়ী) — নাম ও বিস্তারিত লিখুন'
                      : 'Cash Customer (Walk-in) — Tap to enter name'}
                  </span>
                  <span className="text-[11px] font-bold text-emerald-700 shrink-0">
                    {showWalkinEditor ? '▲' : '✎'}
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedCustomerId(id);
                      const found = customers.find((c) => c.id === id);
                      if (found && found.customerType === 'credit') {
                        setPaymentMethod('due');
                        setPaidInput('0');
                        setShowWalkinEditor(false);
                      } else {
                        setPaymentMethod('cash');
                        setPaidInput('');
                        setShowWalkinEditor(true);
                      }
                    }}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                  >
                    <option value="cash_walkin">{lang === 'bn' ? 'নগদ কাস্টমার (অস্থায়ী)' : 'Cash Customer'}</option>
                    {customers.map((c) => {
                      const ident = resolveCustomerIdentity(store.id, c, customers);
                      return (
                        <option key={c.id} value={c.id}>
                          {ident.serialNo}. {c.name} — {c.phone} ({c.customerType === 'credit' ? (c.isTemporary ? (lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due') : (lang === 'bn' ? 'মাসিক/স্থায়ী বাকি' : 'Monthly Due')) : (lang === 'bn' ? 'নগদ' : 'Cash')})
                          {c.due > 0 ? ` · ${formatMoney(c.due)}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {selectedCustomerId === 'cash_walkin' && customers.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) return;
                    setSelectedCustomerId(id);
                    setShowWalkinEditor(false);
                    const found = customers.find((c) => c.id === id);
                    if (found && found.customerType === 'credit') {
                      setPaymentMethod('due');
                      setPaidInput('0');
                    } else {
                      setPaymentMethod('cash');
                      setPaidInput('');
                    }
                  }}
                  className="w-full min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700"
                >
                  <option value="">
                    {lang === 'bn'
                      ? `অথবা সেভ করা বাকি কাস্টমার বাছাই করুন (${customers.length} জন)`
                      : `Or select saved customer (${customers.length})`}
                  </option>
                  {customers.map((c) => {
                    const ident = resolveCustomerIdentity(store.id, c, customers);
                    return (
                      <option key={c.id} value={c.id}>
                        {ident.serialNo}. {c.name} — {c.phone} ({c.customerType === 'credit' ? (c.isTemporary ? (lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due') : (lang === 'bn' ? 'মাসিক বাকি' : 'Monthly Due')) : (lang === 'bn' ? 'নগদ' : 'Cash')})
                        {c.due > 0 ? ` · ${formatMoney(c.due)}` : ''}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'তারিখ (ভাউচারের তারিখ)' : 'Date (Voucher Date)'}
              </label>
              <input
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
              />
            </div>
          </div>

          {/* Inline Walk-in Cash Customer Name & Details Box */}
          {selectedCustomerId === 'cash_walkin' && showWalkinEditor && (
            <div className="p-3 rounded-xl bg-white border border-emerald-200 space-y-2 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-900">
                  {lang === 'bn' ? 'নগদ কাস্টমারের নাম ও বিস্তারিত (ভাউচারে দেখাবে)' : 'Walk-in Cash Customer Name & Details'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowWalkinEditor(false)}
                  className="text-slate-400 hover:text-slate-700 p-0.5"
                  aria-label="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={walkinName}
                  onChange={(e) => setWalkinName(e.target.value)}
                  placeholder={lang === 'bn' ? 'কাস্টমারের নাম লিখুন...' : 'Customer name...'}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                />
                <input
                  type="tel"
                  maxLength={30}
                  value={walkinPhone}
                  onChange={(e) => setWalkinPhone(e.target.value)}
                  placeholder={lang === 'bn' ? 'মোবাইল নং (ঐচ্ছিক)' : 'Mobile no. (optional)'}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                />
              </div>
              <input
                type="text"
                maxLength={140}
                value={walkinDetails}
                onChange={(e) => setWalkinDetails(e.target.value)}
                placeholder={lang === 'bn' ? 'ঠিকানা বা বিস্তারিত নোট (ঐচ্ছিক)...' : 'Address or details (optional)...'}
                className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
          )}

          {(() => {
            const activeCust = customers.find((c) => c.id === selectedCustomerId);
            if (!activeCust) return null;
            const ident = resolveCustomerIdentity(store.id, activeCust, customers);
            return (
              <div className="p-2.5 rounded-xl bg-white border border-emerald-200 flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl overflow-hidden bg-emerald-100 border border-emerald-200 shrink-0 flex items-center justify-center">
                  {ident.photoUrl ? (
                    <img src={ident.photoUrl} alt={activeCust.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xs font-extrabold text-emerald-800">{ident.initials}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">
                      {ident.serialNo}.
                    </span>
                    <span className="text-xs font-bold text-slate-900 truncate">{activeCust.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums truncate mt-0.5">
                    {activeCust.phone}
                    {activeCust.address ? ` · ${activeCust.address}` : ''}
                  </div>
                </div>
                {activeCust.due > 0 && (
                  <div className="text-right shrink-0">
                    <div className="text-[10px] text-slate-500">{lang === 'bn' ? 'পূর্বের বাকি' : 'Due'}</div>
                    <div className="text-xs font-bold text-red-600 tabular-nums">{formatMoney(activeCust.due)}</div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ২য় ধাপ: বিক্রয়কারী (শুধুমাত্র অনুমোদিত এক্সেসপ্রাপ্ত সেলসম্যান/ম্যানেজার/মালিক) */}
          <div className="pt-2 border-t border-slate-200/80">
            <label className="block text-[11px] font-extrabold text-indigo-900 mb-1.5 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
              <span>{lang === 'bn' ? '২. বিক্রয়কারী (এক্সেসপ্রাপ্ত)' : '2. Authorized Seller'}</span>
            </label>
            {userRole !== 'owner' ? (
              <div className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/60 text-xs font-bold text-indigo-950 flex items-center justify-between gap-2">
                <span className="truncate">
                  {loggedInStaff ? loggedInStaff.name : currentUserEmail}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 shrink-0">
                  {userRole === 'manager'
                    ? lang === 'bn'
                      ? 'ম্যানেজার'
                      : 'Manager'
                    : lang === 'bn'
                    ? 'সেলসম্যান'
                    : 'Salesman'}
                </span>
              </div>
            ) : activeSalesStaff.length === 0 ? (
              <div className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 flex items-center justify-between gap-2">
                <span>{lang === 'bn' ? 'মালিক (সরাসরি কাউন্টার)' : 'Owner (Direct Counter)'}</span>
                <span className="text-[10px] text-slate-500 font-mono truncate">{currentUserEmail}</span>
              </div>
            ) : (
              <select
                value={selectedSalesmanId}
                onChange={(e) => setSelectedSalesmanId(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
              >
                <option value="">{lang === 'bn' ? 'মালিক (সরাসরি কাউন্টার)' : 'Owner (Direct Counter)'}</option>
                {activeSalesStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.role === 'manager' ? (lang === 'bn' ? 'ম্যানেজার' : 'Manager') : lang === 'bn' ? 'সেলসম্যান' : 'Salesman'})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* ৩য় ধাপ: প্রোডাক্ট লিস্ট (ঝুড়ির পণ্য) */}
        <div className="px-4 py-2 bg-slate-100/80 border-b border-slate-200 text-[11px] font-extrabold text-slate-800">
          {lang === 'bn' ? `৩. প্রোডাক্ট লিস্ট ও বিক্রয়ের বিস্তারিত (${cart.length}টি পণ্য)` : `3. Cart Product List & Sale Details (${cart.length})`}
        </div>
        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
          {cart.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {lang === 'bn'
                ? 'ঝুড়িতে কোনো পণ্য নেই। উপরের সার্চ বক্সে পণ্যের নাম লিখুন অথবা "+ পণ্য যোগ" চাপুন।'
                : 'Cart is empty. Type product name in search above or click "+ Add Item".'}
            </div>
          ) : (
            cart.map((item, idx) => (
              <div key={`${item.productId}-${idx}`} className="p-3 space-y-2 hover:bg-slate-50/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {idx + 1}. {item.name}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold text-emerald-700 tabular-nums">{formatMoney(item.total)}</span>
                    <button
                      type="button"
                      onClick={() => removeCartLine(idx)}
                      className="text-slate-400 hover:text-red-600 p-1"
                      aria-label="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-12 gap-1.5 text-[11px] items-end">
                  <div className="col-span-5">
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => stepCartQty(idx, -1)}
                        className="w-7 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0"
                        aria-label="Decrease quantity"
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
                          updateCartDraftLine(idx, {
                            qtyText: raw,
                            qty: parseFlexNumber(raw),
                          });
                        }}
                        className="w-full min-w-0 min-h-[32px] px-1.5 text-center rounded-lg border border-slate-200 bg-white text-xs font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => stepCartQty(idx, 1)}
                        className="w-7 h-8 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'একক' : 'Unit'}</label>
                    <input
                      type="text"
                      list="pos-units-list"
                      value={item.unit}
                      onChange={(e) => updateCartDraftLine(idx, { unit: e.target.value })}
                      className="w-full min-h-[32px] px-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'দর (৳)' : 'Price'}</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={item.priceText}
                      placeholder=""
                      onChange={(e) => {
                        const raw = sanitizeFlexDecimalInput(e.target.value);
                        updateCartDraftLine(idx, {
                          priceText: raw,
                          price: Math.max(0, parseFlexNumber(raw)),
                        });
                      }}
                      className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'ছাড়' : 'Disc'}</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={item.discountText}
                      placeholder=""
                      onChange={(e) => {
                        const raw = sanitizeFlexDecimalInput(e.target.value);
                        updateCartDraftLine(idx, {
                          discountText: raw,
                          itemDiscount: Math.max(0, parseFlexNumber(raw)),
                        });
                      }}
                      className="w-full min-h-[32px] px-1.5 rounded-lg border border-slate-200 bg-white text-xs text-amber-700 font-semibold tabular-nums"
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* বিক্রয়ের বিস্তারিত (Payment & Totals) */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('cash');
                setPaidInput('');
              }}
              className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                paymentMethod === 'cash' ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              {lang === 'bn' ? 'নগদ' : 'Cash'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('mobile');
                setPaidInput('');
              }}
              className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                paymentMethod === 'mobile' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              bKash/Nagad
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('due');
                setPaidInput('0');
              }}
              className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                paymentMethod === 'due' ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              {lang === 'bn' ? 'বাকি (দিলাম)' : 'Due'}
            </button>
          </div>

          {paymentMethod === 'mobile' && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={mobileProvider}
                onChange={(e) => setMobileProvider(e.target.value)}
                className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs"
              >
                <option value="bKash">bKash</option>
                <option value="Nagad">Nagad</option>
                <option value="Rocket">Rocket</option>
              </select>
              <input
                type="text"
                value={mobileTrx}
                onChange={(e) => setMobileTrx(e.target.value)}
                placeholder={lang === 'bn' ? 'Trx ID / নম্বর' : 'Trx ID / Last 4'}
                className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs"
              />
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{lang === 'bn' ? 'মোট পণ্যের দাম' : 'Gross Subtotal'}</span>
              <span className="font-semibold tabular-nums">{formatMoney(rawSubtotal)}</span>
            </div>
            {itemDiscountTotal > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>{lang === 'bn' ? 'পণ্যভিত্তিক ছাড়' : 'Item Discounts'}</span>
                <span className="font-semibold tabular-nums">-{formatMoney(itemDiscountTotal)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-600">
              <span>{lang === 'bn' ? 'অতিরিক্ত ছাড় (৳)' : 'Extra Discount (৳)'}</span>
              <input
                type="text"
                inputMode="decimal"
                value={extraDiscountInput}
                placeholder="0"
                onChange={(e) => setExtraDiscountInput(sanitizeFlexDecimalInput(e.target.value))}
                className="w-24 min-h-[32px] px-2 text-right rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
            </div>
            <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
              <span>{lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total'}</span>
              <span className="tabular-nums">{formatMoney(grandTotal)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-700">{lang === 'bn' ? 'জমা / পেলাম (৳)' : 'Paid (৳)'}</span>
              <input
                type="text"
                inputMode="decimal"
                value={paidInput}
                placeholder={paymentMethod === 'due' ? '0' : String(grandTotal)}
                onChange={(e) => setPaidInput(sanitizeFlexDecimalInput(e.target.value))}
                className="w-28 min-h-[34px] px-2.5 text-right rounded-lg border border-slate-200 bg-white text-sm font-bold text-emerald-700 tabular-nums"
              />
            </div>
            {dueAmount > 0 && (
              <div className="flex justify-between text-xs font-bold text-red-600">
                <span>{lang === 'bn' ? 'বাকি থাকবে (দিলাম)' : 'Due Balance'}</span>
                <span className="tabular-nums">{formatMoney(dueAmount)}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={handleCompleteSale}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-sm font-bold transition-colors"
          >
            {submitting
              ? lang === 'bn'
                ? 'সংরক্ষণ হচ্ছে...'
                : 'Saving...'
              : lang === 'bn'
              ? 'ভাউচার তৈরি ও বিক্রি সম্পন্ন করুন'
              : 'Complete Sale & Generate Voucher'}
          </button>
        </div>
      </div>

      {showScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            lang={lang}
            onDetected={handleBarcodeDetected}
            onClose={() => setShowScanner(false)}
          />
        </Suspense>
      )}

      {showAddCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddCustomer(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'নতুন কাস্টমার যোগ করুন' : 'Add New Customer'}
              </h3>
              <button onClick={() => setShowAddCustomer(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleSaveQuickCustomer} className="p-5 space-y-3.5 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'কাস্টমারের ধরন নির্বাচন করুন' : 'Customer Type'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNewCustMode('cash');
                      setNewCustSerial(suggestNextSerialNo(store.id, 'cash', customers));
                    }}
                    className={`min-h-[40px] px-2 py-2 rounded-xl border text-[11px] font-bold ${
                      newCustMode === 'cash'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? 'নগদ' : 'Cash'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCustMode('temp_credit');
                      setNewCustSerial(suggestNextSerialNo(store.id, 'temp_credit', customers));
                    }}
                    className={`min-h-[40px] px-2 py-2 rounded-xl border text-[11px] font-bold ${
                      newCustMode === 'temp_credit'
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCustMode('monthly_credit');
                      setNewCustSerial(suggestNextSerialNo(store.id, 'monthly_credit', customers));
                    }}
                    className={`min-h-[40px] px-2 py-2 rounded-xl border text-[11px] font-bold ${
                      newCustMode === 'monthly_credit'
                        ? 'bg-red-700 border-red-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? 'মাসিক/স্থায়ী বাকি' : 'Monthly Due'}
                  </button>
                </div>
              </div>

              {/* Photo Capture + Tracking Serial */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl overflow-hidden bg-white border border-slate-300 shrink-0 flex items-center justify-center">
                  {newCustPhoto ? (
                    <img src={newCustPhoto} alt="Customer" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuickCustPhotoModal(true)}
                      className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{newCustPhoto ? (lang === 'bn' ? 'ছবি বদলান' : 'Retake') : lang === 'bn' ? 'ছবি তুলুন' : 'Take Photo'}</span>
                    </button>
                    {newCustPhoto && (
                      <button
                        type="button"
                        onClick={() => setNewCustPhoto('')}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        {lang === 'bn' ? 'মুছুন' : 'Remove'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                      {lang === 'bn' ? 'ক্রমিক নং:' : 'Serial:'}
                    </span>
                    <input
                      type="text"
                      value={newCustSerial}
                      onChange={(e) => setNewCustSerial(e.target.value)}
                      placeholder="1"
                      className="w-24 min-h-[30px] px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'কাস্টমারের নাম *' : 'Customer Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'মোবাইল নম্বর *' : 'Mobile Number *'}
                </label>
                <input
                  type="tel"
                  required={newCustMode !== 'cash'}
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-500" />
                  <span>{lang === 'bn' ? 'ঠিকানা (ভাউচারে শনাক্তের জন্য)' : 'Address (Shown on Voucher)'}</span>
                </label>
                <input
                  type="text"
                  value={newCustAddr}
                  onChange={(e) => setNewCustAddr(e.target.value)}
                  placeholder={lang === 'bn' ? 'গ্রাম / মহল্লা / রোড নং...' : 'Area / Village / Road...'}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              {newCustMode !== 'cash' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'পরিশোধের সম্ভাব্য তারিখ' : 'Payment Due Date'}
                  </label>
                  <input
                    type="date"
                    value={newCustDueDate}
                    onChange={(e) => setNewCustDueDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showQuickCustPhotoModal && (
        <CustomerPhotoModal
          lang={lang}
          customerName={newCustName.trim() || (lang === 'bn' ? 'নতুন কাস্টমার' : 'New Customer')}
          initialPhoto={newCustPhoto}
          onSave={(photo) => {
            setNewCustPhoto(photo);
            setShowQuickCustPhotoModal(false);
          }}
          onClose={() => setShowQuickCustPhotoModal(false)}
        />
      )}
    </div>
  );
};
