import {
  BD_GROCERY_CATALOG,
  CATEGORY_IMAGES,
  getImageGroupForCategory,
  MasterGroceryItem,
} from '../data/bdGroceryCatalog';
import { Product } from '../types';

export interface ProductMetaOverride {
  company?: string;
  barcode?: string;
  imageUrl?: string;
  defaultDiscount?: number;
}

const storageKey = (storeId: string) => `mudi_product_meta_${storeId}`;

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
    curr[productKey] = {
      company: meta.company?.trim() || prev.company,
      barcode: meta.barcode?.trim() || prev.barcode,
      imageUrl: meta.imageUrl?.trim() || prev.imageUrl,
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

  const imageGroup = catalogMatch?.imageGroup || getImageGroupForCategory(product.category);
  const defaultImage = CATEGORY_IMAGES[imageGroup];

  const customImg = overrideById?.imageUrl || overrideByName?.imageUrl;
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
    imageUrl: customImg || defaultImage,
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
  stock?: number;
}

export function findMatchByBarcode(
  storeId: string,
  rawBarcode: string,
  storeProducts: Product[]
): BarcodeOrSearchMatch | null {
  const code = rawBarcode.trim();
  if (!code) return null;

  const metaMap = getStoreProductMetaMap(storeId);

  // 1. Check store inventory products + custom barcode overrides
  for (const prod of storeProducts) {
    const resolved = resolveProductDisplay(storeId, prod);
    const override = metaMap[prod.id] || metaMap[prod.name.trim().toLowerCase()];
    const prodBarcode = override?.barcode || resolved.barcode;
    if (prodBarcode && prodBarcode === code) {
      return {
        source: 'inventory',
        productId: prod.id,
        name: prod.name,
        company: resolved.company,
        barcode: prodBarcode,
        category: prod.category,
        unit: prod.unit,
        purchasePrice: prod.purchasePrice,
        sellingPrice: prod.sellingPrice,
        defaultDiscount: resolved.defaultDiscount,
        imageUrl: resolved.imageUrl,
        stock: prod.stock,
      };
    }
  }

  // 2. Check Master Bangladeshi Grocery Catalog
  const catItem = BD_GROCERY_CATALOG.find((item) => item.barcode === code);
  if (catItem) {
    const existingInStore = storeProducts.find(
      (p) => p.id === catItem.id || p.name.trim().toLowerCase() === catItem.name.trim().toLowerCase()
    );
    const existingResolved = existingInStore ? resolveProductDisplay(storeId, existingInStore) : null;
    const catMeta = metaMap[catItem.id] || metaMap[catItem.name.trim().toLowerCase()];
    return {
      source: existingInStore ? 'inventory' : 'catalog',
      productId: existingInStore?.id,
      catalogItem: catItem,
      name: existingInStore?.name || catItem.name,
      company: existingResolved?.company || catItem.company,
      barcode: catItem.barcode,
      category: existingInStore?.category || catItem.category,
      unit: existingInStore?.unit || catItem.unit,
      purchasePrice: existingInStore?.purchasePrice ?? catItem.purchasePrice,
      sellingPrice: existingInStore?.sellingPrice ?? catItem.sellingPrice,
      defaultDiscount: existingResolved?.defaultDiscount ?? (catMeta?.defaultDiscount || 0),
      imageUrl: existingResolved?.imageUrl || CATEGORY_IMAGES[catItem.imageGroup],
      stock: existingInStore?.stock,
    };
  }

  return null;
}

export function detectCompanyFromBarcodePrefix(barcode: string): string {
  const code = barcode.trim();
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
