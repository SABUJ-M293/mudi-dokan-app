import { Customer } from '../types';

export interface CustomerMetaOverride {
  serialNo?: string;
  photoUrl?: string;
}

const storageKey = (storeId: string) => `mudi_customer_meta_${storeId}`;

export function getStoreCustomerMetaMap(storeId: string): Record<string, CustomerMetaOverride> {
  try {
    const raw = localStorage.getItem(storageKey(storeId));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, CustomerMetaOverride>;
  } catch {
    return {};
  }
}

export function saveCustomerMetaOverride(
  storeId: string,
  customerId: string,
  meta: CustomerMetaOverride
): void {
  try {
    const curr = getStoreCustomerMetaMap(storeId);
    const prev = curr[customerId] || {};
    const next: CustomerMetaOverride = {
      serialNo: meta.serialNo !== undefined ? meta.serialNo.trim() : prev.serialNo,
      photoUrl: meta.photoUrl !== undefined ? meta.photoUrl : prev.photoUrl,
    };
    curr[customerId] = next;
    localStorage.setItem(storageKey(storeId), JSON.stringify(curr));
  } catch {
    // ignore storage quota errors
  }
}

function extractCustomerOrderKey(id: string): number {
  // Matches generated IDs like cust_1732700000000_abcde
  const match = /^cust_(\d+)_/.exec(id);
  if (match) return Number(match[1]);
  // Seeded IDs like seed_cust_1 -> small deterministic order
  const seedMatch = /(\d+)$/.exec(id);
  if (seedMatch) return Number(seedMatch[1]);
  return 0;
}

export function sortCustomersChronologically(customers: Customer[]): Customer[] {
  return [...customers].sort((a, b) => {
    const ta = extractCustomerOrderKey(a.id);
    const tb = extractCustomerOrderKey(b.id);
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}

export function formatSerialCode(prefix: 'BK' | 'NG', indexOneBased: number): string {
  return `${prefix}-${String(Math.max(1, indexOneBased)).padStart(3, '0')}`;
}

export function suggestNextSerialNo(
  storeId: string,
  customerType: 'cash' | 'credit',
  customers: Customer[]
): string {
  const prefix = customerType === 'credit' ? 'BK' : 'NG';
  const metaMap = getStoreCustomerMetaMap(storeId);
  const sameType = customers.filter((c) => c.customerType === customerType);
  let maxNum = sameType.length;

  sameType.forEach((c) => {
    const custom = metaMap[c.id]?.serialNo || c.serialNo || '';
    const m = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(custom.trim());
    if (m) {
      maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
  });

  return formatSerialCode(prefix, maxNum + 1);
}

export interface ResolvedCustomerIdentity {
  serialNo: string;
  photoUrl: string;
  initials: string;
}

export function getCustomerInitials(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'C';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function resolveCustomerIdentity(
  storeId: string,
  customer: Customer,
  allCustomers: Customer[]
): ResolvedCustomerIdentity {
  const metaMap = getStoreCustomerMetaMap(storeId);
  const override = metaMap[customer.id];

  let serialNo = override?.serialNo?.trim() || customer.serialNo?.trim() || '';
  if (!serialNo) {
    const prefix = customer.customerType === 'credit' ? 'BK' : 'NG';
    const orderedSameType = sortCustomersChronologically(
      allCustomers.filter((c) => c.customerType === customer.customerType)
    );
    const idx = orderedSameType.findIndex((c) => c.id === customer.id);
    serialNo = formatSerialCode(prefix, idx >= 0 ? idx + 1 : 1);
  }

  return {
    serialNo,
    photoUrl: override?.photoUrl || customer.photoUrl || '',
    initials: getCustomerInitials(customer.name),
  };
}

export function compressImageFileToDataUrl(file: File, maxSize = 240, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Empty image data'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const w = img.naturalWidth || maxSize;
        const h = img.naturalHeight || maxSize;
        const scale = Math.min(1, maxSize / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}
