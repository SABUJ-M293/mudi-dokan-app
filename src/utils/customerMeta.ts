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
  const match = /^cust_(\d+)_/.exec(id);
  if (match) return Number(match[1]);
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

function parseNumericSerial(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const pure = /^(\d+)\.?$/.exec(trimmed);
  if (pure) return parseInt(pure[1], 10);
  const legacy = /^(?:BK|NG)-0*(\d+)$/i.exec(trimmed);
  if (legacy) return parseInt(legacy[1], 10);
  return null;
}

export function formatSerialCode(indexOneBased: number): string {
  return `${Math.max(1, indexOneBased)}`;
}

export type CustomerSerialBucket = 'monthly_credit' | 'temp_credit' | 'cash';

export function getCustomerSerialBucket(
  c: Pick<Customer, 'customerType' | 'isTemporary'>
): CustomerSerialBucket {
  if (c.customerType === 'cash') return 'cash';
  return c.isTemporary ? 'temp_credit' : 'monthly_credit';
}

export function suggestNextSerialNo(
  storeId: string,
  customerType: CustomerSerialBucket | 'credit',
  customers: Customer[]
): string {
  const targetBucket: CustomerSerialBucket = customerType === 'credit' ? 'monthly_credit' : customerType;
  const sameBucket = customers.filter((c) => getCustomerSerialBucket(c) === targetBucket);
  const metaMap = getStoreCustomerMetaMap(storeId);
  let maxNum = sameBucket.length;

  sameBucket.forEach((c) => {
    const custom = metaMap[c.id]?.serialNo || c.serialNo || '';
    const parsed = parseNumericSerial(custom);
    if (parsed !== null) {
      maxNum = Math.max(maxNum, parsed);
    }
  });

  return formatSerialCode(maxNum + 1);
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

  const rawOverride = override?.serialNo?.trim() || customer.serialNo?.trim() || '';
  let serialNo = '';

  if (rawOverride) {
    // Convert legacy BK-001/NG-001 overrides cleanly to numeric serials (1, 2, 3...)
    const legacy = /^(?:BK|NG)-0*(\d+)$/i.exec(rawOverride);
    serialNo = legacy ? String(parseInt(legacy[1], 10)) : rawOverride.replace(/\.$/, '');
  }

  if (!serialNo) {
    const targetBucket = getCustomerSerialBucket(customer);
    const sameBucket = allCustomers.filter((c) => getCustomerSerialBucket(c) === targetBucket);
    const ordered = sortCustomersChronologically(sameBucket);
    const idx = ordered.findIndex((c) => c.id === customer.id);
    serialNo = formatSerialCode(idx >= 0 ? idx + 1 : 1);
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
