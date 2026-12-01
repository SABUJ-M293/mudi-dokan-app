import {
  BD_GROCERY_CATALOG,
  CATEGORY_IMAGES,
  MasterGroceryItem,
} from '../data/bdGroceryCatalog';
import { Product } from '../types';
import { bnToEnDigits } from './numberInput';

export interface ProductMetaOverride {
  company?: string;
  barcode?: string;
  imageUrl?: string;
  defaultDiscount?: number;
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
      company: meta.company !== undefined ? meta.company.trim() || prev.company : prev.company,
      barcode: meta.barcode !== undefined ? meta.barcode.trim() || prev.barcode : prev.barcode,
      imageUrl: nextImageUrl || undefined,
      defaultDiscount:
        meta.defaultDiscount !== undefined && Number.isFinite(meta.defaultDiscount)
          ? Math.max(0, meta.defaultDiscount)
          : prev.defaultDiscount,
    };
    localStorage.setItem(storageKey(storeId), JSON.stringify(curr));
  } catch {
    // ignore storage quota failures
  }
}

export function findCatalogItemForProduct(p: Pick<Product, 'id' | 'name' | 'category'>): MasterGroceryItem | undefined {
  const byId = BD_GROCERY_CATALOG.find((item) => item.id === p.id);
  if (byId) return byId;
  const cleanName = p.name.trim().toLowerCase();
  return BD_GROCERY_CATALOG.find(
    (item) =>
      item.name.trim().toLowerCase() === cleanName ||
      item.nameEn.trim().toLowerCase() === cleanName
  );
}

export interface ResolvedProductDisplay {
  company: string;
  barcode: string;
  imageUrl: string;
  packBadge: string;
  accentBg: string;
  isCustomImage: boolean;
  defaultDiscount: number;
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

  return {
    company:
      overrideById?.company ||
      overrideByName?.company ||
      catalogMatch?.company ||
      'বাংলাদেশ স্ট্যান্ডার্ড ব্র্যান্ড',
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
  const codeLang = detectBarcodeLanguage(code);
  const metaMap = getStoreProductMetaMap(storeId);

  // 1. Check store inventory products + custom barcode overrides (exact or digit/case normalized, or name match)
  for (const prod of storeProducts) {
    const resolved = resolveProductDisplay(storeId, prod);
    const override = metaMap[prod.id] || metaMap[prod.name.trim().toLowerCase()];
    const prodBarcode = (override?.barcode || resolved.barcode || '').trim();
    const normProdBc = prodBarcode ? bnToEnDigits(prodBarcode).toLowerCase() : '';
    const normProdName = bnToEnDigits(prod.name.trim()).toLowerCase();

    if (
      (prodBarcode && (prodBarcode === code || normProdBc === normCode)) ||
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

  // 2. Check Master Bangladeshi Grocery Catalog (by barcode, Bangla name, or English name)
  const catItem = BD_GROCERY_CATALOG.find(
    (item) =>
      item.barcode === code ||
      bnToEnDigits(item.barcode).toLowerCase() === normCode ||
      item.name.trim().toLowerCase() === normCode ||
      item.nameEn.trim().toLowerCase() === normCode
  );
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
