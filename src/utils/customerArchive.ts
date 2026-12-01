import { BusinessNote } from '../types';

export const ARCHIVE_NOTE_PREFIX = '__CUST_ARCHIVE__:';
export const CASHBOX_CLOSE_NOTE_PREFIX = '__CASHBOX_CLOSE__:';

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

export function isSystemArchiveNote(note: Pick<BusinessNote, 'title'>): boolean {
  return Boolean(
    note.title &&
      (note.title.startsWith(ARCHIVE_NOTE_PREFIX) || note.title.startsWith(CASHBOX_CLOSE_NOTE_PREFIX))
  );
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
