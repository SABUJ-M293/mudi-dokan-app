import {
  BD_GROCERY_CATALOG,
  CATEGORY_IMAGES,
  MasterGroceryItem,
  inferProductOriginType,
} from '../data/bdGroceryCatalog';
import { Product } from '../types';
import { bnToEnDigits } from './numberInput';

export interface ProductMetaOverride {
  productId?: string;
  name?: string;
  company?: string;
  barcode?: string;
  category?: string;
  unit?: string;
  purchasePrice?: number;
  sellingPrice?: number;
  imageUrl?: string;
  defaultDiscount?: number;
  productType?: 'brand' | 'local';
}

const storageKey = (storeId: string) => `mudi_product_meta_${storeId}`;

/**
 * Preserves scanned barcode/QR text in whatever language (Bangla, English, digits) it was encoded,
 * repairing UTF-8-as-Latin-1 mojibake that ZXing/html5-qrcode can produce on Bangla QR codes without ECI.
 */
export function normalizeScannedBarcodeText(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/[\u00C0-\u00FF]/.test(trimmed) && !/[\u0980-\u09FF]/.test(trimmed)) {
    try {
      const bytes = new Uint8Array(Array.from(trimmed).map((c) => c.charCodeAt(0) & 0xff));
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
      if (decoded && /[\u0980-\u09FF\u0100-\uFFFF]/.test(decoded)) {
        return decoded;
      }
    } catch {
      // keep raw text when not a UTF-8 byte sequence
    }
  }
  return trimmed;
}

export function detectBarcodeLanguage(code: string): 'bn' | 'en' | 'neutral' {
  if (/[\u0980-\u09FF]/.test(code)) return 'bn';
  if (/[a-zA-Z]/.test(code)) return 'en';
  return 'neutral';
}

export function isReadableProductLabel(code: string): boolean {
  const clean = code.trim();
  if (!clean) return false;
  // Contains Bangla letters or English letters (2+ letters, not just numeric barcode digits)
  if (/[\u0985-\u09B9\u09DC-\u09DF]/.test(clean)) return true;
  if (/[a-zA-Z]{2,}/.test(clean)) return true;
  return false;
}

export function getStoreProductMetaMap(storeId: string): Record<string, ProductMetaOverride> {
  try {
    const raw = localStorage.getItem(storageKey(storeId));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, ProductMetaOverride>;
  } catch {
    return {};
  }
}

export function saveProductMetaOverride(
  storeId: string,
  productKey: string,
  meta: ProductMetaOverride
): void {
  try {
    const curr = getStoreProductMetaMap(storeId);
    const prev = curr[productKey] || {};
    const nextImageUrl =
      meta.imageUrl !== undefined ? meta.imageUrl.trim() : prev.imageUrl;
    curr[productKey] = {
      productId: meta.productId !== undefined ? meta.productId.trim() || prev.productId : prev.productId,
      name: meta.name !== undefined ? meta.name.trim() || prev.name : prev.name,
      company: meta.company !== undefined ? meta.company.trim() || prev.company : prev.company,
      barcode: meta.barcode !== undefined ? meta.barcode.trim() || prev.barcode : prev.barcode,
      category: meta.category !== undefined ? meta.category.trim() || prev.category : prev.category,
      unit: meta.unit !== undefined ? meta.unit.trim() || prev.unit : prev.unit,
      purchasePrice:
        meta.purchasePrice !== undefined && Number.isFinite(meta.purchasePrice)
          ? Math.max(0, meta.purchasePrice)
          : prev.purchasePrice,
      sellingPrice:
        meta.sellingPrice !== undefined && Number.isFinite(meta.sellingPrice)
          ? Math.max(0, meta.sellingPrice)
          : prev.sellingPrice,
      imageUrl: nextImageUrl || undefined,
      defaultDiscount:
        meta.defaultDiscount !== undefined && Number.isFinite(meta.defaultDiscount)
          ? Math.max(0, meta.defaultDiscount)
          : prev.defaultDiscount,
      productType: meta.productType ?? prev.productType,
    };
    localStorage.setItem(storageKey(storeId), JSON.stringify(curr));
  } catch {
    // ignore storage quota failures
  }
}

const CATALOG_BY_ID = new Map<string, MasterGroceryItem>();
const CATALOG_BY_NAME = new Map<string, MasterGroceryItem>();
const CATALOG_BY_BARCODE = new Map<string, MasterGroceryItem>();

for (const item of BD_GROCERY_CATALOG) {
  if (!CATALOG_BY_ID.has(item.id)) CATALOG_BY_ID.set(item.id, item);
  const nameKey = item.name.trim().toLowerCase();
  if (nameKey && !CATALOG_BY_NAME.has(nameKey)) CATALOG_BY_NAME.set(nameKey, item);
  const nameEnKey = item.nameEn.trim().toLowerCase();
  if (nameEnKey && !CATALOG_BY_NAME.has(nameEnKey)) CATALOG_BY_NAME.set(nameEnKey, item);
  const bcKey = bnToEnDigits(item.barcode).toLowerCase();
  if (bcKey && !CATALOG_BY_BARCODE.has(bcKey)) CATALOG_BY_BARCODE.set(bcKey, item);
  const compactBcKey = bcKey.replace(/[\s-]+/g, '');
  if (compactBcKey && !CATALOG_BY_BARCODE.has(compactBcKey)) CATALOG_BY_BARCODE.set(compactBcKey, item);
}

export function findCatalogItemForProduct(p: Pick<Product, 'id' | 'name' | 'category'>): MasterGroceryItem | undefined {
  const byId = CATALOG_BY_ID.get(p.id);
  if (byId) return byId;
  return CATALOG_BY_NAME.get(p.name.trim().toLowerCase());
}

export interface ResolvedProductDisplay {
  company: string;
  barcode: string;
  imageUrl: string;
  packBadge: string;
  accentBg: string;
  isCustomImage: boolean;
  defaultDiscount: number;
  productType: 'brand' | 'local';
}

export function resolveProductDisplay(
  storeId: string,
  product: Pick<Product, 'id' | 'name' | 'category'>
): ResolvedProductDisplay {
  const metaMap = getStoreProductMetaMap(storeId);
  const overrideById = metaMap[product.id];
  const overrideByName = metaMap[product.name.trim().toLowerCase()];
  const catalogMatch = findCatalogItemForProduct(product);

  const customImg = overrideById?.imageUrl || overrideByName?.imageUrl || '';
  // Only built-in master catalog items carry catalog thumbnails; newly added custom products start with NO default image
  const catalogImage = catalogMatch ? CATEGORY_IMAGES[catalogMatch.imageGroup] : '';
  const resolvedDiscount =
    overrideById?.defaultDiscount !== undefined
      ? overrideById.defaultDiscount
      : overrideByName?.defaultDiscount !== undefined
      ? overrideByName.defaultDiscount
      : 0;

  const explicitCompany =
    overrideById?.company || overrideByName?.company || catalogMatch?.company || '';
  const resolvedType: 'brand' | 'local' =
    overrideById?.productType ||
    overrideByName?.productType ||
    catalogMatch?.productType ||
    inferProductOriginType(product.name, explicitCompany);

  return {
    company:
      explicitCompany ||
      (resolvedType === 'local' ? 'খোলা / লোকাল বাজার' : 'বাংলাদেশ স্ট্যান্ডার্ড ব্র্যান্ড'),
    barcode:
      overrideById?.barcode ||
      overrideByName?.barcode ||
      catalogMatch?.barcode ||
      '',
    imageUrl: customImg || catalogImage,
    packBadge: catalogMatch?.packBadge || product.name.slice(0, 6),
    accentBg: catalogMatch?.accentBg || 'bg-emerald-100 text-emerald-900',
    isCustomImage: Boolean(customImg),
    defaultDiscount: Math.max(0, Number(resolvedDiscount) || 0),
    productType: resolvedType,
  };
}

export interface BarcodeOrSearchMatch {
  source: 'inventory' | 'catalog';
  productId?: string;
  catalogItem?: MasterGroceryItem;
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

export function findMatchByBarcode(
  storeId: string,
  rawBarcode: string,
  storeProducts: Product[]
): BarcodeOrSearchMatch | null {
  const code = normalizeScannedBarcodeText(rawBarcode);
  if (!code) return null;

  const normCode = bnToEnDigits(code).toLowerCase();
  const compactCode = normCode.replace(/[\s-]+/g, '');
  const codeLang = detectBarcodeLanguage(code);
  const metaMap = getStoreProductMetaMap(storeId);

  // 1. Check store inventory products + custom barcode overrides (exact, normalized, or compact barcode match)
  for (const prod of storeProducts) {
    const resolved = resolveProductDisplay(storeId, prod);
    const override = metaMap[prod.id] || metaMap[prod.name.trim().toLowerCase()];
    const prodBarcode = normalizeScannedBarcodeText(override?.barcode || resolved.barcode || '');
    const normProdBc = prodBarcode ? bnToEnDigits(prodBarcode).toLowerCase() : '';
    const compactProdBc = normProdBc ? normProdBc.replace(/[\s-]+/g, '') : '';
    const normProdName = bnToEnDigits(prod.name.trim()).toLowerCase();

    if (
      (prodBarcode &&
        (prodBarcode === code ||
          normProdBc === normCode ||
          (compactCode && compactProdBc === compactCode))) ||
      normProdName === normCode
    ) {
      return {
        source: 'inventory',
        productId: prod.id,
        name: prod.name,
        company: resolved.company,
        barcode: prodBarcode || code,
        category: prod.category,
        unit: prod.unit,
        purchasePrice: prod.purchasePrice,
        sellingPrice: prod.sellingPrice,
        defaultDiscount: resolved.defaultDiscount,
        imageUrl: resolved.imageUrl,
        isCustomImage: resolved.isCustomImage,
        stock: prod.stock,
      };
    }
  }

  // 2. Check all saved purchase/inventory barcode metadata entries (catches barcode-keyed or renamed entries)
  const directBcKey = `bc_${normCode}`;
  const compactBcKey = `bc_${compactCode}`;
  const directCandidates: Array<[string, ProductMetaOverride]> = [];
  if (metaMap[directBcKey]) directCandidates.push([directBcKey, metaMap[directBcKey]]);
  if (compactBcKey !== directBcKey && metaMap[compactBcKey]) {
    directCandidates.push([compactBcKey, metaMap[compactBcKey]]);
  }
  const candidateMetaEntries: Array<[string, ProductMetaOverride]> =
    directCandidates.length > 0
      ? [...directCandidates, ...Object.entries(metaMap)]
      : Object.entries(metaMap);

  for (const [metaKey, entry] of candidateMetaEntries) {
    if (!entry?.barcode) continue;
    const entryBc = normalizeScannedBarcodeText(entry.barcode);
    const normEntryBc = bnToEnDigits(entryBc).toLowerCase();
    const compactEntryBc = normEntryBc.replace(/[\s-]+/g, '');
    if (
      entryBc !== code &&
      normEntryBc !== normCode &&
      (!compactCode || compactEntryBc !== compactCode)
    ) {
      continue;
    }

    const linkedProd =
      (entry.productId ? storeProducts.find((p) => p.id === entry.productId) : undefined) ||
      storeProducts.find((p) => p.id === metaKey) ||
      (entry.name
        ? storeProducts.find((p) => p.name.trim().toLowerCase() === entry.name!.trim().toLowerCase())
        : undefined) ||
      storeProducts.find((p) => p.name.trim().toLowerCase() === metaKey);

    if (linkedProd) {
      const resolved = resolveProductDisplay(storeId, linkedProd);
      return {
        source: 'inventory',
        productId: linkedProd.id,
        name: linkedProd.name,
        company: resolved.company || entry.company || 'বাংলাদেশ স্ট্যান্ডার্ড ব্র্যান্ড',
        barcode: entryBc || code,
        category: linkedProd.category,
        unit: linkedProd.unit,
        purchasePrice: linkedProd.purchasePrice,
        sellingPrice: linkedProd.sellingPrice,
        defaultDiscount: resolved.defaultDiscount || entry.defaultDiscount || 0,
        imageUrl: resolved.imageUrl || entry.imageUrl || '',
        isCustomImage: resolved.isCustomImage || Boolean(entry.imageUrl),
        stock: linkedProd.stock,
      };
    }

    if (entry.name) {
      return {
        source: 'catalog',
        name: entry.name,
        company: entry.company || 'বাংলাদেশ স্ট্যান্ডার্ড ব্র্যান্ড',
        barcode: entryBc || code,
        category: entry.category || 'others',
        unit: entry.unit || 'পিস',
        purchasePrice: entry.purchasePrice ?? 0,
        sellingPrice: entry.sellingPrice ?? 0,
        defaultDiscount: entry.defaultDiscount ?? 0,
        imageUrl: entry.imageUrl || '',
        isCustomImage: Boolean(entry.imageUrl),
      };
    }
  }

  // 3. Check Master Bangladeshi Grocery Catalog (O(1) by barcode, compact barcode, Bangla name, or English name)
  const catItem =
    CATALOG_BY_BARCODE.get(normCode) ||
    (compactCode ? CATALOG_BY_BARCODE.get(compactCode) : undefined) ||
    CATALOG_BY_NAME.get(normCode);
  if (catItem) {
    const existingInStore = storeProducts.find(
      (p) =>
        p.id === catItem.id ||
        p.name.trim().toLowerCase() === catItem.name.trim().toLowerCase() ||
        p.name.trim().toLowerCase() === catItem.nameEn.trim().toLowerCase()
    );
    const existingResolved = existingInStore ? resolveProductDisplay(storeId, existingInStore) : null;
    const catMeta = metaMap[catItem.id] || metaMap[catItem.name.trim().toLowerCase()];
    const preferEnglish = codeLang === 'en';

    return {
      source: existingInStore ? 'inventory' : 'catalog',
      productId: existingInStore?.id,
      catalogItem: catItem,
      name: existingInStore?.name || (preferEnglish ? catItem.nameEn : catItem.name),
      company: existingResolved?.company || catItem.company,
      barcode: codeLang === 'bn' ? code : catItem.barcode,
      category: existingInStore?.category || catItem.category,
      unit: existingInStore?.unit || catItem.unit,
      purchasePrice: existingInStore?.purchasePrice ?? catItem.purchasePrice,
      sellingPrice: existingInStore?.sellingPrice ?? catItem.sellingPrice,
      defaultDiscount: existingResolved?.defaultDiscount ?? (catMeta?.defaultDiscount || 0),
      imageUrl: existingResolved?.imageUrl ?? (catMeta?.imageUrl || CATEGORY_IMAGES[catItem.imageGroup]),
      isCustomImage: existingResolved?.isCustomImage ?? Boolean(catMeta?.imageUrl),
      stock: existingInStore?.stock,
    };
  }

  return null;
}

export function detectCompanyFromBarcodePrefix(barcode: string): string {
  const code = bnToEnDigits(barcode.trim());
  if (code.startsWith('894')) {
    return 'বাংলাদেশি পণ্য (GS1: 894)';
  }
  if (code.startsWith('890')) {
    return 'ভারতীয় / আমদানিকৃত পণ্য (GS1: 890)';
  }
  if (code.startsWith('885')) {
    return 'থাই / ইম্পোর্টেড ব্র্যান্ড';
  }
  return '';
}
