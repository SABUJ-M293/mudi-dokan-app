import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { BusinessNote, Purchase, StoreConfig } from '../types';
import { bnToEnDigits } from './numberInput';
import { saveProductMetaOverride, ProductMetaOverride, getStoreProductMetaMap } from './productMeta';
import { saveCustomerMetaOverride, CustomerMetaOverride, getStoreCustomerMetaMap } from './customerMeta';
import { compressImageDataUrlForCloudSync } from './imageCompress';

export const ARCHIVE_NOTE_PREFIX = '__CUST_ARCHIVE__:';
export const CASHBOX_CLOSE_NOTE_PREFIX = '__CASHBOX_CLOSE__:';
export const SYS_COOWNER_PREFIX = '__SYS_COOWNER__:';
export const SYS_PMETA_PREFIX = '__SYS_PMETA__:';
export const SYS_CMETA_PREFIX = '__SYS_CMETA__:';
export const SYS_DEMO_TEMP_PREFIX = '__SYS_DEMO_TEMP__:';
export const SYS_CUSTOM_CAT_PREFIX = '__SYS_CAT__:';
export const SYS_HIDDEN_CAT_PREFIX = '__SYS_HIDE_CAT__:';
export const SYS_HIDDEN_CATALOG_PREFIX = '__SYS_HIDE_ITEM__:';
export const SYS_RENAME_GROUP_PREFIX = '__SYS_RENAME_GRP__:';
export const SYS_USER_PING_PREFIX = '__SYS_USER_PING__:';
export const SYS_IMG_CHUNK_PREFIX = '__SYS_IMG__:';
export const SYS_PUR_FEED_PREFIX = '__SYS_PUR_FEED__:';
export const SYS_CLEAN_START_PREFIX = '__SYS_CLEAN_START__:';

export interface CustomerArchiveCycle {
  id: string;
  customerId: string;
  closedAtMs: number;
  closedDate: string;
  closeType: 'full' | 'partial';
  prevDilam: number;
  prevPelam: number;
  settlementPaid: number;
  carriedDue: number;
  txCount: number;
  note: string;
}

export interface CashboxClosedCycle {
  id: string;
  closedAtMs: number;
  closedDate: string;
  periodKind: 'daily' | 'monthly' | 'all';
  totalAmount: number;
  entryCount: number;
  cashBalanceAtClose: number;
  note: string;
}

const localArchiveKey = (storeId: string) => `mudi_cust_archives_${storeId}`;
const localCashboxCloseKey = (storeId: string) => `mudi_cashbox_closes_${storeId}`;
const localCustomCatsKey = (storeId: string) => `mudi_custom_cats_${storeId}`;
const localHiddenCatsKey = (storeId: string) => `mudi_hidden_cats_${storeId}`;
const localHiddenCatalogKey = (storeId: string) => `mudi_hidden_catalog_${storeId}`;
const localCatImagesKey = (storeId: string) => `mudi_cat_images_${storeId}`;
const localGroupRenamesKey = (storeId: string) => `mudi_group_renames_${storeId}`;

export function isSystemArchiveNote(note: Pick<BusinessNote, 'title'>): boolean {
  return Boolean(
    note.title &&
      (note.title.startsWith(ARCHIVE_NOTE_PREFIX) ||
        note.title.startsWith(CASHBOX_CLOSE_NOTE_PREFIX) ||
        note.title.startsWith(SYS_COOWNER_PREFIX) ||
        note.title.startsWith(SYS_PMETA_PREFIX) ||
        note.title.startsWith(SYS_CMETA_PREFIX) ||
        note.title.startsWith(SYS_DEMO_TEMP_PREFIX) ||
        note.title.startsWith(SYS_CUSTOM_CAT_PREFIX) ||
        note.title.startsWith(SYS_HIDDEN_CAT_PREFIX) ||
        note.title.startsWith(SYS_HIDDEN_CATALOG_PREFIX) ||
        note.title.startsWith(SYS_RENAME_GROUP_PREFIX) ||
        note.title.startsWith(SYS_USER_PING_PREFIX) ||
        note.title.startsWith(SYS_IMG_CHUNK_PREFIX) ||
        note.title.startsWith(SYS_PUR_FEED_PREFIX) ||
        note.title.startsWith(SYS_CLEAN_START_PREFIX))
  );
}

export function extractCoOwnerEmailsFromNotes(notes: BusinessNote[]): string[] {
  const result = new Set<string>();
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_COOWNER_PREFIX) || !n.content) return;
    try {
      const parsed = JSON.parse(n.content) as { emails?: string[] };
      if (Array.isArray(parsed.emails)) {
        parsed.emails.forEach((e) => {
          const clean = String(e || '').trim().toLowerCase();
          if (clean.includes('@')) result.add(clean);
        });
      }
    } catch {
      // ignore malformed co-owner system note
    }
  });
  return Array.from(result);
}

function safeDocSlug(raw: string): string {
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  const ascii = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return `${ascii || 'k'}_${hash.toString(36)}`;
}

export async function syncSharedProductMetaNote(
  store: Pick<StoreConfig, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'>,
  productKey: string,
  meta: ProductMetaOverride
): Promise<void> {
  if (!store?.id || !productKey) return;
  try {
    const payload: Record<string, unknown> = {};
    if (meta.productId) payload.pid = meta.productId.trim().slice(0, 128);
    if (meta.name) payload.nm = meta.name.trim().slice(0, 100);
    if (meta.company) payload.cp = meta.company.trim().slice(0, 100);
    if (meta.barcode) payload.bc = meta.barcode.trim().slice(0, 100);
    if (meta.category) payload.ct = meta.category.trim().slice(0, 40);
    if (meta.unit) payload.un = meta.unit.trim().slice(0, 20);
    if (meta.purchasePrice !== undefined) payload.pp = Number(meta.purchasePrice) || 0;
    if (meta.sellingPrice !== undefined) payload.sp = Number(meta.sellingPrice) || 0;
    if (meta.defaultDiscount !== undefined) payload.dd = Number(meta.defaultDiscount) || 0;
    if (meta.productType) payload.pt = meta.productType;
    if (Object.keys(payload).length === 0) return;

    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);

    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_pm_${safeDocSlug(productKey)}`);
    const noteTitle = `${SYS_PMETA_PREFIX}${productKey}`.slice(0, 140);
    const noteContent = JSON.stringify(payload).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);

    try {
      await updateDoc(noteRef, {
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        updatedAt: ts,
      });
    } catch {
      try {
        await updateDoc(noteRef, {
          title: noteTitle,
          content: noteContent,
          date: noteDate,
          done: true,
          updatedAt: ts,
        });
      } catch {
        await setDoc(noteRef, {
          ownerUid: store.ownerUid,
          title: noteTitle,
          content: noteContent,
          date: noteDate,
          done: true,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }
  } catch {
    // non-fatal metadata sync fallback
  }
}

export async function syncSharedCustomerMetaNote(
  store: Pick<StoreConfig, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'>,
  customerId: string,
  meta: CustomerMetaOverride
): Promise<void> {
  if (!store?.id || !customerId || !meta.serialNo) return;
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);

    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_cm_${safeDocSlug(customerId)}`);
    const noteTitle = `${SYS_CMETA_PREFIX}${customerId}`.slice(0, 140);
    const noteContent = JSON.stringify({ sn: meta.serialNo.trim().slice(0, 20) }).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);

    try {
      await updateDoc(noteRef, {
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        updatedAt: ts,
      });
    } catch {
      try {
        await updateDoc(noteRef, {
          title: noteTitle,
          content: noteContent,
          date: noteDate,
          done: true,
          updatedAt: ts,
        });
      } catch {
        await setDoc(noteRef, {
          ownerUid: store.ownerUid,
          title: noteTitle,
          content: noteContent,
          date: noteDate,
          done: true,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }
  } catch {
    // non-fatal metadata sync fallback
  }
}

export function applySharedMetaFromNotes(storeId: string, notes: BusinessNote[]): boolean {
  if (!storeId || notes.length === 0) return false;
  const prodMap = getStoreProductMetaMap(storeId);
  const custMap = getStoreCustomerMetaMap(storeId);
  const catImagesMap = getCategoryImageOverrides(storeId);
  const imgBuckets = new Map<
    string,
    {
      kind: 'prod' | 'cust' | 'cat';
      entityId: string;
      revisions: Map<string, { revNum: number; total: number; parts: Map<number, string> }>;
    }
  >();
  let anyChanged = false;

  notes.forEach((n) => {
    if (!n.title || !n.content) return;
    if (n.title.startsWith(SYS_PMETA_PREFIX)) {
      const key = n.title.slice(SYS_PMETA_PREFIX.length);
      if (!key) return;
      try {
        const d = JSON.parse(n.content) as {
          pid?: string;
          nm?: string;
          cp?: string;
          bc?: string;
          ct?: string;
          un?: string;
          pp?: number;
          sp?: number;
          dd?: number;
          pt?: 'brand' | 'local';
        };
        const existing = prodMap[key];
        const changed =
          (d.pid && d.pid !== existing?.productId) ||
          (d.nm && d.nm !== existing?.name) ||
          (d.cp && d.cp !== existing?.company) ||
          (d.bc && d.bc !== existing?.barcode) ||
          (d.dd !== undefined && d.dd !== existing?.defaultDiscount) ||
          (d.pt && d.pt !== existing?.productType);
        const overridePayload: ProductMetaOverride = {
          productId: d.pid,
          name: d.nm,
          company: d.cp,
          barcode: d.bc,
          category: d.ct,
          unit: d.un,
          purchasePrice: d.pp,
          sellingPrice: d.sp,
          defaultDiscount: d.dd,
          productType: d.pt,
        };
        if (changed) {
          saveProductMetaOverride(storeId, key, overridePayload);
          anyChanged = true;
        }
        if (d.bc) {
          const normBc = bnToEnDigits(d.bc).trim().toLowerCase();
          const compactBc = normBc.replace(/[\s-]+/g, '');
          if (normBc && !prodMap[`bc_${normBc}`]) {
            saveProductMetaOverride(storeId, `bc_${normBc}`, overridePayload);
            anyChanged = true;
          }
          if (compactBc && compactBc !== normBc && !prodMap[`bc_${compactBc}`]) {
            saveProductMetaOverride(storeId, `bc_${compactBc}`, overridePayload);
            anyChanged = true;
          }
        }
      } catch {
        // ignore malformed shared product meta
      }
    } else if (n.title.startsWith(SYS_CMETA_PREFIX)) {
      const customerId = n.title.slice(SYS_CMETA_PREFIX.length);
      if (!customerId) return;
      try {
        const d = JSON.parse(n.content) as { sn?: string };
        if (d.sn && d.sn !== custMap[customerId]?.serialNo) {
          saveCustomerMetaOverride(storeId, customerId, { serialNo: d.sn });
          anyChanged = true;
        }
      } catch {
        // ignore malformed shared customer meta
      }
    } else if (n.title.startsWith(SYS_IMG_CHUNK_PREFIX)) {
      const rest = n.title.slice(SYS_IMG_CHUNK_PREFIX.length);
      const lastColon = rest.lastIndexOf(':');
      const firstColon = rest.indexOf(':');
      if (firstColon <= 0 || lastColon <= firstColon) return;
      const kind = rest.slice(0, firstColon);
      if (kind !== 'prod' && kind !== 'cust' && kind !== 'cat') return;
      const partMeta = rest.slice(lastColon + 1);
      const slashIdx = partMeta.indexOf('/');
      if (slashIdx <= 0) return;
      const idx = Number(partMeta.slice(0, slashIdx));
      const total = Number(partMeta.slice(slashIdx + 1));
      if (!Number.isInteger(idx) || !Number.isInteger(total) || total < 1 || total > 15 || idx < 0 || idx >= total) {
        return;
      }
      // Support both v19 format `kind:entityId:rev:idx/total` and legacy v18 `kind:entityId:idx/total`
      const middle = rest.slice(firstColon + 1, lastColon);
      const revColon = middle.lastIndexOf(':');
      let entityId = middle;
      let rev = '0';
      let revNum = 0;
      if (revColon > 0) {
        const maybeRev = middle.slice(revColon + 1);
        if (/^[0-9a-z]{6,12}$/i.test(maybeRev)) {
          entityId = middle.slice(0, revColon);
          rev = maybeRev;
          const parsed = parseInt(maybeRev, 36);
          revNum = Number.isFinite(parsed) ? parsed : 0;
        }
      }
      if (!entityId) return;
      const bucketKey = `${kind}:${entityId}`;
      let bucket = imgBuckets.get(bucketKey);
      if (!bucket) {
        bucket = { kind, entityId, revisions: new Map() };
        imgBuckets.set(bucketKey, bucket);
      }
      let revEntry = bucket.revisions.get(rev);
      if (!revEntry) {
        revEntry = { revNum, total, parts: new Map<number, string>() };
        bucket.revisions.set(rev, revEntry);
      } else if (total !== revEntry.total && idx === 0) {
        revEntry.total = total;
        revEntry.parts.clear();
      }
      revEntry.parts.set(idx, n.content);
    }
  });

  imgBuckets.forEach(({ kind, entityId, revisions }) => {
    // Pick the newest COMPLETE revision so updating/removing photos never collides with stale chunks
    let winning: { revNum: number; total: number; parts: Map<number, string> } | null = null;
    revisions.forEach((entry) => {
      if (entry.parts.size < entry.total) return;
      if (!winning || entry.revNum >= winning.revNum) {
        winning = entry;
      }
    });
    if (!winning) return;
    const { total, parts } = winning as { revNum: number; total: number; parts: Map<number, string> };
    let assembled = '';
    for (let i = 0; i < total; i += 1) {
      const seg = parts.get(i);
      if (seg === undefined) return;
      assembled += seg;
    }
    if (assembled === '__REMOVED__') {
      if (kind === 'prod') {
        const prodNameKey = (prodMap[entityId]?.name || '').trim().toLowerCase();
        if (prodMap[entityId]?.imageUrl) {
          saveProductMetaOverride(storeId, entityId, { imageUrl: '' });
          anyChanged = true;
        }
        if (prodNameKey && prodMap[prodNameKey]?.imageUrl) {
          saveProductMetaOverride(storeId, prodNameKey, { imageUrl: '' });
          anyChanged = true;
        }
      } else if (kind === 'cust' && custMap[entityId]?.photoUrl) {
        saveCustomerMetaOverride(storeId, entityId, { photoUrl: '' });
        anyChanged = true;
      } else if (kind === 'cat' && catImagesMap[entityId]) {
        saveCategoryImageOverride(storeId, entityId, '');
        anyChanged = true;
      }
    } else if (assembled.startsWith('data:image/')) {
      if (kind === 'prod') {
        const prodNameKey = (prodMap[entityId]?.name || '').trim().toLowerCase();
        if (prodMap[entityId]?.imageUrl !== assembled) {
          saveProductMetaOverride(storeId, entityId, { imageUrl: assembled });
          anyChanged = true;
        }
        if (prodNameKey && prodMap[prodNameKey]?.imageUrl !== assembled) {
          saveProductMetaOverride(storeId, prodNameKey, { imageUrl: assembled });
          anyChanged = true;
        }
      } else if (kind === 'cust' && custMap[entityId]?.photoUrl !== assembled) {
        saveCustomerMetaOverride(storeId, entityId, { photoUrl: assembled });
        anyChanged = true;
      } else if (kind === 'cat' && catImagesMap[entityId] !== assembled) {
        saveCategoryImageOverride(storeId, entityId, assembled);
        anyChanged = true;
      }
    }
  });

  return anyChanged;
}

export function getDocTimestampMs(id: string, createdAt?: unknown): number {
  const m = /^(?:sale|cp|cb)_(\d+)_/.exec(id || '');
  if (m) return Number(m[1]);
  if (createdAt && typeof (createdAt as { toMillis?: () => number }).toMillis === 'function') {
    return (createdAt as { toMillis: () => number }).toMillis();
  }
  if (
    createdAt &&
    typeof createdAt === 'object' &&
    'seconds' in createdAt &&
    typeof (createdAt as { seconds: unknown }).seconds === 'number'
  ) {
    return (createdAt as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export function getLocalCustomerArchives(storeId: string, customerId: string): CustomerArchiveCycle[] {
  try {
    const raw = localStorage.getItem(localArchiveKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomerArchiveCycle[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c) => c.customerId === customerId);
  } catch {
    return [];
  }
}

export function saveLocalCustomerArchive(storeId: string, cycle: CustomerArchiveCycle): void {
  try {
    const raw = localStorage.getItem(localArchiveKey(storeId));
    const existing: CustomerArchiveCycle[] = raw ? JSON.parse(raw) : [];
    const filtered = Array.isArray(existing) ? existing.filter((c) => c.id !== cycle.id) : [];
    filtered.push(cycle);
    localStorage.setItem(localArchiveKey(storeId), JSON.stringify(filtered));
  } catch {
    // ignore storage quota errors
  }
}

export function extractCustomerArchives(
  storeId: string,
  customerId: string,
  notes: BusinessNote[]
): CustomerArchiveCycle[] {
  const map = new Map<string, CustomerArchiveCycle>();

  // 1. Local cache fallback
  getLocalCustomerArchives(storeId, customerId).forEach((c) => {
    map.set(c.id, c);
  });

  // 2. Real-time Firestore notes docs (authoritative across devices)
  const expectedTitle = `${ARCHIVE_NOTE_PREFIX}${customerId}`;
  notes.forEach((n) => {
    if (n.title !== expectedTitle || !n.content) return;
    try {
      const data = JSON.parse(n.content) as Partial<CustomerArchiveCycle> & {
        cAt?: number;
        d?: string;
        t?: 'full' | 'partial';
        dl?: number;
        pl?: number;
        sp?: number;
        cd?: number;
        tc?: number;
        nt?: string;
      };
      const cycle: CustomerArchiveCycle = {
        id: n.id,
        customerId,
        closedAtMs: Number(data.closedAtMs ?? data.cAt ?? 0),
        closedDate: String(data.closedDate ?? data.d ?? n.date ?? ''),
        closeType: (data.closeType ?? data.t ?? 'full') === 'partial' ? 'partial' : 'full',
        prevDilam: Number(data.prevDilam ?? data.dl ?? 0),
        prevPelam: Number(data.prevPelam ?? data.pl ?? 0),
        settlementPaid: Number(data.settlementPaid ?? data.sp ?? 0),
        carriedDue: Number(data.carriedDue ?? data.cd ?? 0),
        txCount: Number(data.txCount ?? data.tc ?? 0),
        note: String(data.note ?? data.nt ?? ''),
      };
      map.set(cycle.id, cycle);
    } catch {
      // ignore malformed archive note
    }
  });

  return Array.from(map.values()).sort((a, b) => a.closedAtMs - b.closedAtMs);
}

export function serializeArchiveNoteContent(cycle: Omit<CustomerArchiveCycle, 'id' | 'customerId'>): string {
  const compact = {
    cAt: cycle.closedAtMs,
    d: cycle.closedDate,
    t: cycle.closeType,
    dl: Number(cycle.prevDilam.toFixed(2)),
    pl: Number(cycle.prevPelam.toFixed(2)),
    sp: Number(cycle.settlementPaid.toFixed(2)),
    cd: Number(cycle.carriedDue.toFixed(2)),
    tc: cycle.txCount,
    nt: (cycle.note || '').slice(0, 220),
  };
  return JSON.stringify(compact).slice(0, 990);
}

export function getLocalCashboxCycles(storeId: string): CashboxClosedCycle[] {
  try {
    const raw = localStorage.getItem(localCashboxCloseKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CashboxClosedCycle[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalCashboxCycle(storeId: string, cycle: CashboxClosedCycle): void {
  try {
    const raw = localStorage.getItem(localCashboxCloseKey(storeId));
    const existing: CashboxClosedCycle[] = raw ? JSON.parse(raw) : [];
    const filtered = Array.isArray(existing) ? existing.filter((c) => c.id !== cycle.id) : [];
    filtered.push(cycle);
    localStorage.setItem(localCashboxCloseKey(storeId), JSON.stringify(filtered));
  } catch {
    // ignore storage quota errors
  }
}

export function extractCashboxClosedCycles(storeId: string, notes: BusinessNote[]): CashboxClosedCycle[] {
  const map = new Map<string, CashboxClosedCycle>();
  getLocalCashboxCycles(storeId).forEach((c) => map.set(c.id, c));

  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(CASHBOX_CLOSE_NOTE_PREFIX) || !n.content) return;
    try {
      const data = JSON.parse(n.content) as Partial<CashboxClosedCycle> & {
        cAt?: number;
        d?: string;
        pk?: 'daily' | 'monthly' | 'all';
        tot?: number;
        cnt?: number;
        bal?: number;
        nt?: string;
      };
      const cycle: CashboxClosedCycle = {
        id: n.id,
        closedAtMs: Number(data.closedAtMs ?? data.cAt ?? 0),
        closedDate: String(data.closedDate ?? data.d ?? n.date ?? ''),
        periodKind: (data.periodKind ?? data.pk ?? 'daily') as 'daily' | 'monthly' | 'all',
        totalAmount: Number(data.totalAmount ?? data.tot ?? 0),
        entryCount: Number(data.entryCount ?? data.cnt ?? 0),
        cashBalanceAtClose: Number(data.cashBalanceAtClose ?? data.bal ?? 0),
        note: String(data.note ?? data.nt ?? ''),
      };
      map.set(cycle.id, cycle);
    } catch {
      // ignore malformed cashbox close note
    }
  });

  return Array.from(map.values()).sort((a, b) => a.closedAtMs - b.closedAtMs);
}

export function serializeCashboxCycleNoteContent(cycle: Omit<CashboxClosedCycle, 'id'>): string {
  const compact = {
    cAt: cycle.closedAtMs,
    d: cycle.closedDate,
    pk: cycle.periodKind,
    tot: Number(cycle.totalAmount.toFixed(2)),
    cnt: cycle.entryCount,
    bal: Number(cycle.cashBalanceAtClose.toFixed(2)),
    nt: (cycle.note || '').slice(0, 220),
  };
  return JSON.stringify(compact).slice(0, 990);
}

export function getTxTimestamp(item: { id: string; createdAt?: unknown }): number {
  return getDocTimestampMs(item.id, item.createdAt);
}

export function formatTimeLabel(tsMs: number, lang: 'bn' | 'en' = 'bn'): string {
  if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return '';
  try {
    return new Date(tsMs).toLocaleTimeString(lang === 'bn' ? 'bn-BD' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export function formatShortDateLabel(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!m) return isoDate;
  return `${m[3]}.${m[2]}.${m[1].slice(2)}`;
}

function getLocalCustomCats(storeId: string): string[] {
  try {
    const raw = localStorage.getItem(localCustomCatsKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

export function extractCustomCategoriesFromNotes(storeId: string, notes: BusinessNote[]): string[] {
  const set = new Set<string>(getLocalCustomCats(storeId).map((c) => c.trim()).filter(Boolean));
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_CUSTOM_CAT_PREFIX)) return;
    const catFromTitle = n.title.slice(SYS_CUSTOM_CAT_PREFIX.length).trim();
    if (catFromTitle) set.add(catFromTitle);
    if (n.content) {
      try {
        const parsed = JSON.parse(n.content) as { name?: string };
        if (parsed.name && parsed.name.trim()) set.add(parsed.name.trim());
      } catch {
        // ignore
      }
    }
  });
  return Array.from(set);
}

export async function syncCustomCategoryNote(
  store: Pick<StoreConfig, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'>,
  categoryName: string
): Promise<void> {
  const cleanCat = categoryName.trim().slice(0, 40);
  if (!store?.id || !cleanCat) return;
  try {
    const curr = getLocalCustomCats(store.id);
    if (!curr.some((c) => c.trim().toLowerCase() === cleanCat.toLowerCase())) {
      localStorage.setItem(localCustomCatsKey(store.id), JSON.stringify([...curr, cleanCat]));
    }
  } catch {
    // ignore storage errors
  }
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);

    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_cat_${safeDocSlug(cleanCat.toLowerCase())}`);
    const noteTitle = `${SYS_CUSTOM_CAT_PREFIX}${cleanCat}`.slice(0, 140);
    const noteContent = JSON.stringify({ name: cleanCat }).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);

    try {
      await updateDoc(noteRef, { title: noteTitle, content: noteContent, date: noteDate, done: true, updatedAt: ts });
    } catch {
      await setDoc(noteRef, {
        ownerUid: store.ownerUid,
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }
  } catch {
    // non-fatal custom category sync fallback
  }
}

export async function syncSharedPurchaseFeedNote(
  store: Pick<StoreConfig, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'>,
  purchase: {
    id: string;
    date: string;
    supplierName: string;
    company?: string;
    phone?: string;
    items: string;
    totalAmount: number;
    paidAmount: number;
    dueAmount: number;
  }
): Promise<void> {
  if (!store?.id || !purchase.id) return;
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);

    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_pur_${safeDocSlug(purchase.id)}`);
    const noteTitle = `${SYS_PUR_FEED_PREFIX}${purchase.id}`.slice(0, 140);
    const noteContent = JSON.stringify({
      id: purchase.id,
      dt: purchase.date,
      sn: purchase.supplierName.slice(0, 80),
      cp: (purchase.company || '').slice(0, 80),
      ph: (purchase.phone || '').slice(0, 30),
      it: purchase.items.slice(0, 500),
      ta: Number(purchase.totalAmount) || 0,
      pa: Number(purchase.paidAmount) || 0,
      da: Number(purchase.dueAmount) || 0,
    }).slice(0, 990);

    try {
      await updateDoc(noteRef, {
        title: noteTitle,
        content: noteContent,
        date: purchase.date,
        done: true,
        authorizedEmails: authEmails,
        updatedAt: ts,
      });
    } catch {
      try {
        await updateDoc(noteRef, { title: noteTitle, content: noteContent, date: purchase.date, done: true, updatedAt: ts });
      } catch {
        await setDoc(noteRef, {
          ownerUid: store.ownerUid,
          title: noteTitle,
          content: noteContent,
          date: purchase.date,
          done: true,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }
  } catch {
    // non-fatal purchase feed sync fallback
  }
}

export async function deleteSharedPurchaseFeedNote(storeId: string, purchaseId: string): Promise<void> {
  if (!storeId || !purchaseId) return;
  try {
    await deleteDoc(doc(db, 'stores', storeId, 'notes', `__sys_pur_${safeDocSlug(purchaseId)}`));
  } catch {
    // ignore if note did not exist or permission denied
  }
}

export async function backfillPurchasesFeedToCloud(
  store: Pick<StoreConfig, 'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'>,
  purchases: Purchase[],
  notes: BusinessNote[]
): Promise<number> {
  if (!store?.id || purchases.length === 0) return 0;
  const existingIds = new Set<string>();
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_PUR_FEED_PREFIX)) return;
    const pid = n.title.slice(SYS_PUR_FEED_PREFIX.length).trim();
    if (pid) existingIds.add(pid);
  });

  const missing = purchases.filter((p) => p.id && !existingIds.has(p.id)).slice(0, 40);
  let synced = 0;
  for (const p of missing) {
    await syncSharedPurchaseFeedNote(store, {
      id: p.id,
      date: p.date,
      supplierName: p.supplierName,
      company: p.company,
      phone: p.phone,
      items: p.items,
      totalAmount: p.totalAmount,
      paidAmount: p.paidAmount,
      dueAmount: p.dueAmount,
    });
    synced += 1;
  }
  return synced;
}

export function extractSharedPurchasesFromNotes(storeOwnerUid: string, notes: BusinessNote[]): Purchase[] {
  const list: Purchase[] = [];
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_PUR_FEED_PREFIX) || !n.content) return;
    try {
      const d = JSON.parse(n.content) as {
        id?: string;
        dt?: string;
        sn?: string;
        cp?: string;
        ph?: string;
        it?: string;
        ta?: number;
        pa?: number;
        da?: number;
      };
      if (!d.it && !d.sn) return;
      list.push({
        id: d.id || n.id,
        ownerUid: storeOwnerUid,
        date: d.dt || n.date || '',
        supplierId: '',
        supplierName: d.sn || 'নগদ / মার্কেট ক্রয়',
        company: d.cp || 'নগদ / মার্কেট ক্রয়',
        phone: d.ph || 'N/A',
        items: d.it || '',
        totalAmount: Number(d.ta) || 0,
        paidAmount: Number(d.pa) || 0,
        dueAmount: Number(d.da) || 0,
      });
    } catch {
      // ignore malformed shared purchase note
    }
  });
  return list.sort((a, b) => b.date.localeCompare(a.date));
}

function getLocalStringList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function extractHiddenCategoriesFromNotes(storeId: string, notes: BusinessNote[]): string[] {
  const set = new Set<string>(getLocalStringList(localHiddenCatsKey(storeId)));
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_HIDDEN_CAT_PREFIX)) return;
    const catId = n.title.slice(SYS_HIDDEN_CAT_PREFIX.length).trim();
    if (catId) set.add(catId);
  });
  return Array.from(set);
}

export async function syncHiddenCategoryNote(
  store: Pick<
    StoreConfig,
    'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >,
  catId: string
): Promise<void> {
  const cleanId = catId.trim().slice(0, 60);
  if (!store?.id || !cleanId) return;
  try {
    const curr = getLocalStringList(localHiddenCatsKey(store.id));
    if (!curr.includes(cleanId)) {
      localStorage.setItem(localHiddenCatsKey(store.id), JSON.stringify([...curr, cleanId]));
    }
  } catch {
    // ignore storage errors
  }
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);
    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_hcat_${safeDocSlug(cleanId.toLowerCase())}`);
    const noteTitle = `${SYS_HIDDEN_CAT_PREFIX}${cleanId}`.slice(0, 140);
    const noteContent = JSON.stringify({ id: cleanId }).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(noteRef, { title: noteTitle, content: noteContent, date: noteDate, done: true, updatedAt: ts });
    } catch {
      await setDoc(noteRef, {
        ownerUid: store.ownerUid,
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }
  } catch {
    // non-fatal hidden category sync fallback
  }
}

export function extractHiddenCatalogIdsFromNotes(storeId: string, notes: BusinessNote[]): string[] {
  const set = new Set<string>(getLocalStringList(localHiddenCatalogKey(storeId)));
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_HIDDEN_CATALOG_PREFIX)) return;
    const itemId = n.title.slice(SYS_HIDDEN_CATALOG_PREFIX.length).trim();
    if (itemId) set.add(itemId);
  });
  return Array.from(set);
}

export async function syncHiddenCatalogItemNote(
  store: Pick<
    StoreConfig,
    'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >,
  itemId: string
): Promise<void> {
  const cleanId = itemId.trim().slice(0, 100);
  if (!store?.id || !cleanId) return;
  try {
    const curr = getLocalStringList(localHiddenCatalogKey(store.id));
    if (!curr.includes(cleanId)) {
      localStorage.setItem(localHiddenCatalogKey(store.id), JSON.stringify([...curr, cleanId]));
    }
  } catch {
    // ignore storage errors
  }
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);
    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_hitem_${safeDocSlug(cleanId.toLowerCase())}`);
    const noteTitle = `${SYS_HIDDEN_CATALOG_PREFIX}${cleanId}`.slice(0, 140);
    const noteContent = JSON.stringify({ id: cleanId }).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(noteRef, { title: noteTitle, content: noteContent, date: noteDate, done: true, updatedAt: ts });
    } catch {
      await setDoc(noteRef, {
        ownerUid: store.ownerUid,
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }
  } catch {
    // non-fatal hidden catalog item sync fallback
  }
}

export function getCategoryImageOverrides(storeId: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(localCatImagesKey(storeId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveCategoryImageOverride(storeId: string, catId: string, imageUrl: string): void {
  if (!storeId || !catId) return;
  try {
    const curr = getCategoryImageOverrides(storeId);
    if (!imageUrl.trim()) {
      delete curr[catId];
    } else {
      curr[catId] = imageUrl.trim();
    }
    localStorage.setItem(localCatImagesKey(storeId), JSON.stringify(curr));
  } catch {
    // ignore storage quota errors
  }
}

export function extractGroupNameOverridesFromNotes(
  storeId: string,
  notes: BusinessNote[]
): Record<string, string> {
  const map: Record<string, string> = {};
  try {
    const raw = localStorage.getItem(localGroupRenamesKey(storeId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed as Record<string, unknown>).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim()) {
            map[k] = v.trim();
          }
        });
      }
    }
  } catch {
    // ignore storage errors
  }

  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_RENAME_GROUP_PREFIX)) return;
    const keyFromTitle = n.title.slice(SYS_RENAME_GROUP_PREFIX.length).trim();
    try {
      const parsed = n.content ? (JSON.parse(n.content) as { k?: string; t?: string }) : {};
      const grpKey = (parsed.k || keyFromTitle || '').trim();
      const newTitle = (parsed.t || '').trim();
      if (!grpKey) return;
      if (newTitle) {
        map[grpKey] = newTitle;
      } else {
        delete map[grpKey];
      }
    } catch {
      // ignore malformed rename note
    }
  });
  return map;
}

export async function syncGroupNameOverrideNote(
  store: Pick<
    StoreConfig,
    'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >,
  groupKey: string,
  newTitle: string
): Promise<void> {
  const cleanKey = groupKey.trim().slice(0, 80);
  const cleanTitle = newTitle.trim().slice(0, 80);
  if (!store?.id || !cleanKey) return;

  try {
    const raw = localStorage.getItem(localGroupRenamesKey(store.id));
    const curr: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (!cleanTitle) {
      delete curr[cleanKey];
    } else {
      curr[cleanKey] = cleanTitle;
    }
    localStorage.setItem(localGroupRenamesKey(store.id), JSON.stringify(curr));
  } catch {
    // ignore storage errors
  }

  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);
    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_rgrp_${safeDocSlug(cleanKey.toLowerCase())}`);
    const noteTitle = `${SYS_RENAME_GROUP_PREFIX}${cleanKey}`.slice(0, 140);
    const noteContent = JSON.stringify({ k: cleanKey, t: cleanTitle }).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(noteRef, { title: noteTitle, content: noteContent, date: noteDate, done: true, updatedAt: ts });
    } catch {
      await setDoc(noteRef, {
        ownerUid: store.ownerUid,
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }
  } catch {
    // non-fatal group rename sync fallback
  }
}

export interface UserPresenceRecord {
  email: string;
  name: string;
  role: string;
  appVersion: number;
  lastActiveAt: number;
  branchNumber?: number;
}

export async function syncUserPresencePingNote(
  store: Pick<
    StoreConfig,
    'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >,
  info: { email: string; name: string; role: string; appVersion: number; branchNumber?: number }
): Promise<void> {
  const cleanEmail = (info.email || '').trim().toLowerCase();
  if (!store?.id || !cleanEmail) return;
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          cleanEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);
    if (authEmails.length === 0) return;

    const ts = serverTimestamp();
    const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_ping_${safeDocSlug(cleanEmail)}`);
    const noteTitle = `${SYS_USER_PING_PREFIX}${cleanEmail}`.slice(0, 140);
    const noteContent = JSON.stringify({
      em: cleanEmail,
      nm: (info.name || cleanEmail.split('@')[0]).trim().slice(0, 80),
      rl: info.role,
      v: Number(info.appVersion) || 0,
      at: Date.now(),
      br: info.branchNumber || 1,
    }).slice(0, 990);
    const noteDate = new Date().toISOString().slice(0, 10);

    try {
      await updateDoc(noteRef, { title: noteTitle, content: noteContent, date: noteDate, done: true, updatedAt: ts });
    } catch {
      await setDoc(noteRef, {
        ownerUid: store.ownerUid,
        title: noteTitle,
        content: noteContent,
        date: noteDate,
        done: true,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }
  } catch {
    // non-fatal presence ping fallback
  }
}

export function extractUserPresenceFromNotes(notes: BusinessNote[]): Record<string, UserPresenceRecord> {
  const map: Record<string, UserPresenceRecord> = {};
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_USER_PING_PREFIX) || !n.content) return;
    try {
      const d = JSON.parse(n.content) as {
        em?: string;
        nm?: string;
        rl?: string;
        v?: number;
        at?: number;
        br?: number;
      };
      const email = (d.em || n.title.slice(SYS_USER_PING_PREFIX.length)).trim().toLowerCase();
      if (!email || !email.includes('@')) return;
      const lastActiveAt = Number(d.at) || 0;
      const prev = map[email];
      if (!prev || lastActiveAt >= prev.lastActiveAt) {
        map[email] = {
          email,
          name: (d.nm || prev?.name || email.split('@')[0]).trim(),
          role: d.rl || prev?.role || 'salesman',
          appVersion: Number(d.v) || 0,
          lastActiveAt,
          branchNumber: d.br,
        };
      }
    } catch {
      // ignore malformed presence note
    }
  });
  return map;
}

export async function syncSharedImageChunks(
  store: Pick<
    StoreConfig,
    'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >,
  kind: 'prod' | 'cust' | 'cat',
  entityId: string,
  rawDataUrl: string
): Promise<void> {
  const cleanEntity = (entityId || '').trim().slice(0, 72);
  if (!store?.id || !cleanEntity) return;
  try {
    const authEmails = Array.from(
      new Set(
        [
          store.ownerEmail,
          ...(store.coOwnerEmails || []),
          ...(store.managerEmails || []),
          ...(store.salesmanEmails || []),
          ...(store.authorizedEmails || []),
        ]
          .map((e) => (e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 30);
    if (authEmails.length === 0) return;

    const keySlug = safeDocSlug(`${kind}:${cleanEntity}`);
    const noteDate = new Date().toISOString().slice(0, 10);
    const rev = Date.now().toString(36);
    const ts = serverTimestamp();

    const writeChunk = async (idx: number, total: number, content: string) => {
      const noteRef = doc(db, 'stores', store.id, 'notes', `__sys_img_${keySlug}_${idx}`);
      const title = `${SYS_IMG_CHUNK_PREFIX}${kind}:${cleanEntity}:${rev}:${idx}/${total}`.slice(0, 140);
      try {
        await updateDoc(noteRef, {
          title,
          content,
          date: noteDate,
          done: true,
          authorizedEmails: authEmails,
          updatedAt: ts,
        });
      } catch {
        try {
          await updateDoc(noteRef, { title, content, date: noteDate, done: true, updatedAt: ts });
        } catch {
          await setDoc(noteRef, {
            ownerUid: store.ownerUid,
            title,
            content,
            date: noteDate,
            done: true,
            authorizedEmails: authEmails,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      }
    };

    if (!rawDataUrl.trim()) {
      await writeChunk(0, 1, '__REMOVED__');
      return;
    }

    const compressed = await compressImageDataUrlForCloudSync(rawDataUrl.trim(), 12400);
    if (!compressed) return;

    const chunks: string[] = [];
    const chunkSize = 920;
    for (let i = 0; i < compressed.length && chunks.length < 14; i += chunkSize) {
      chunks.push(compressed.slice(i, i + chunkSize));
    }
    if (chunks.length === 0) return;
    await Promise.all(chunks.map((c, idx) => writeChunk(idx, chunks.length, c)));
  } catch {
    // non-fatal cloud photo sync fallback
  }
}

/**
 * One-time automatic migration: uploads any custom product, customer, or category/company photos
 * saved locally on the owner's device before v18 into cloud Firestore so all approved users see them live.
 */
export async function backfillLocalPhotosToCloud(
  store: Pick<
    StoreConfig,
    'id' | 'ownerUid' | 'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >,
  notes: BusinessNote[]
): Promise<number> {
  if (!store?.id) return 0;
  const existingKeys = new Set<string>();
  notes.forEach((n) => {
    if (!n.title || !n.title.startsWith(SYS_IMG_CHUNK_PREFIX)) return;
    const rest = n.title.slice(SYS_IMG_CHUNK_PREFIX.length);
    const firstColon = rest.indexOf(':');
    const lastColon = rest.lastIndexOf(':');
    if (firstColon <= 0 || lastColon <= firstColon) return;
    const kind = rest.slice(0, firstColon);
    const middle = rest.slice(firstColon + 1, lastColon);
    const revColon = middle.lastIndexOf(':');
    let entityId = middle;
    if (revColon > 0 && /^[0-9a-z]{6,12}$/i.test(middle.slice(revColon + 1))) {
      entityId = middle.slice(0, revColon);
    }
    if (entityId) existingKeys.add(`${kind}:${entityId}`);
  });

  const queue: Array<{ kind: 'prod' | 'cust' | 'cat'; entityId: string; dataUrl: string }> = [];

  const prodMap = getStoreProductMetaMap(store.id);
  const queuedProdIds = new Set<string>();
  Object.entries(prodMap).forEach(([key, meta]) => {
    if (key.startsWith('bc_') || !meta?.imageUrl?.startsWith('data:image/')) return;
    const entityId = meta.productId || key;
    if (queuedProdIds.has(entityId) || existingKeys.has(`prod:${entityId}`)) return;
    // Skip lowercase name alias when a real productId exists
    if (!meta.productId && key === key.toLowerCase() && key.includes(' ')) return;
    queuedProdIds.add(entityId);
    queue.push({ kind: 'prod', entityId, dataUrl: meta.imageUrl });
  });

  const custMap = getStoreCustomerMetaMap(store.id);
  Object.entries(custMap).forEach(([custId, meta]) => {
    if (!meta?.photoUrl?.startsWith('data:image/')) return;
    if (existingKeys.has(`cust:${custId}`)) return;
    queue.push({ kind: 'cust', entityId: custId, dataUrl: meta.photoUrl });
  });

  const catMap = getCategoryImageOverrides(store.id);
  Object.entries(catMap).forEach(([catKey, dataUrl]) => {
    if (!dataUrl?.startsWith('data:image/')) return;
    if (existingKeys.has(`cat:${catKey}`)) return;
    queue.push({ kind: 'cat', entityId: catKey, dataUrl });
  });

  const batchItems = queue.slice(0, 40);
  let uploaded = 0;
  for (const item of batchItems) {
    await syncSharedImageChunks(store, item.kind, item.entityId, item.dataUrl);
    uploaded += 1;
  }
  return uploaded;
}
