import React, { useEffect, useMemo, useRef, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  History,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import { BusinessNote, CashboxEntry, CustomerPayment, Language, Sale, StoreConfig } from '../types';
import { formatMoney, generateDocId, getTodayISO } from '../i18n';
import { PinConfirmModal } from './PinConfirmModal';
import { StoreMemoHeader } from './StoreMemoHeader';
import { PrinterSelectModal } from './PrinterSelectModal';
import { formatMemoPhones, STORE_BRAND } from '../constants/storeBranding';
import { parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';
import {
  CASHBOX_CLOSE_NOTE_PREFIX,
  CashboxClosedCycle,
  extractCashboxClosedCycles,
  getDocTimestampMs,
  saveLocalCashboxCycle,
  serializeCashboxCycleNoteContent,
} from '../utils/customerArchive';

interface Props {
  store: StoreConfig;
  cashbox: CashboxEntry[];
  sales: Sale[];
  payments: CustomerPayment[];
  notes?: BusinessNote[];
  viewMode?: 'cashbox' | 'expenses';
  onOpenExpenses?: () => void;
  lang: Language;
  onToast: (msg: string) => void;
}

type CashboxMode = 'expense' | 'capital_out' | 'in';
type ExpensePeriod = 'daily' | 'monthly';
type ParsedKind = 'daily_expense' | 'monthly_expense' | 'capital_out' | 'in';
type HistoryFilter = 'all' | ParsedKind;
type ViewScope = 'open' | 'all' | 'closed';

interface ParsedEntry extends CashboxEntry {
  kind: ParsedKind;
  cleanCategory: string;
  tsMs: number;
}

interface SummaryVoucherData {
  title: string;
  subtitle: string;
  periodKind: 'daily_voucher' | 'closed_summary' | 'monthly';
  rows: { serial: number; date: string; dotDate: string; detail: string; note?: string; kind: ParsedKind; amount: number; isOut: boolean }[];
  totalExpense: number;
  dailyExpenseTotal: number;
  monthlyExpenseTotal: number;
  capitalOutTotal: number;
  cashBalance: number;
  closedNote?: string;
}

const DAILY_PREFIX = '[দৈনিক খরচ] ';
const MONTHLY_PREFIX = '[মাসিক খরচ] ';
const CAPITAL_PREFIX = '[মূলধন আউট] ';

const DAILY_PRESETS = ['ভাড়া', 'বিদ্যুৎ বিল', 'পলিথিন / ব্যাগ', 'চা-নাস্তা আপ্যায়ন', 'ভ্যান / পরিবহন', 'মেরামত খরচ'];
const MONTHLY_PRESETS = ['দোকান ভাড়া', 'স্টাফ বেতন', 'বিদ্যুৎ বিল (মাসিক)', 'ইন্টারনেট / গ্যাস বিল', 'পৌর কর / লাইসেন্স'];
const CAPITAL_PRESETS = ['মালিকের ক্যাশ তোলা', 'পুঁজি উত্তোলন', 'ব্যাংকে জমা', 'জরুরি ক্যাশ আউট'];

function formatDotDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!m) return isoDate;
  return `${m[3]}.${m[2]}.${m[1].slice(2)}`;
}

function formatTableTaka(amount: number, lang: Language): string {
  const num = Number(amount) || 0;
  if (lang === 'bn') {
    return num.toLocaleString('bn-BD', { maximumFractionDigits: 2 });
  }
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function resolveEntryTimestampMs(entry: CashboxEntry): number {
  const docTs = getDocTimestampMs(entry.id, (entry as CashboxEntry & { createdAt?: unknown }).createdAt);
  if (docTs > 0) return docTs;
  const parsed = Date.parse(`${entry.date}T12:00:00`);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseCashboxEntry(entry: CashboxEntry): ParsedEntry {
  const rawCat = (entry.category || '').trim();
  const tsMs = resolveEntryTimestampMs(entry);
  if (entry.type === 'in') {
    return {
      ...entry,
      kind: 'in',
      cleanCategory: rawCat || 'ক্যাশে জমা',
      tsMs,
    };
  }
  if (rawCat.startsWith('[মাসিক খরচ]')) {
    return {
      ...entry,
      kind: 'monthly_expense',
      cleanCategory: rawCat.replace('[মাসিক খরচ]', '').trim() || 'মাসিক দোকান খরচ',
      tsMs,
    };
  }
  if (rawCat.startsWith('[মূলধন আউট]') || rawCat.startsWith('[ক্যাশ আউট]')) {
    return {
      ...entry,
      kind: 'capital_out',
      cleanCategory: rawCat.replace(/^\[(মূলধন আউট|ক্যাশ আউট)\]\s*/, '').trim() || 'ক্যাশ / মূলধন আউট',
      tsMs,
    };
  }
  if (rawCat.startsWith('[দৈনিক খরচ]')) {
    return {
      ...entry,
      kind: 'daily_expense',
      cleanCategory: rawCat.replace('[দৈনিক খরচ]', '').trim() || 'দৈনিক দোকান খরচ',
      tsMs,
    };
  }
  if (rawCat.includes('মূলধন') || rawCat.includes('ক্যাশ আউট') || rawCat.includes('উত্তোলন')) {
    return {
      ...entry,
      kind: 'capital_out',
      cleanCategory: rawCat,
      tsMs,
    };
  }
  return {
    ...entry,
    kind: 'daily_expense',
    cleanCategory: rawCat || 'দোকান খরচ',
    tsMs,
  };
}

function getKindLabel(kind: ParsedKind, lang: Language): string {
  if (kind === 'daily_expense') return lang === 'bn' ? 'দৈনিক খরচ' : 'Daily Expense';
  if (kind === 'monthly_expense') return lang === 'bn' ? 'মাসিক খরচ' : 'Monthly Expense';
  if (kind === 'capital_out') return lang === 'bn' ? 'মূলধন আউট' : 'Capital Out';
  return lang === 'bn' ? 'ক্যাশে জমা' : 'Cash In';
}

function getKindBadgeClass(kind: ParsedKind): string {
  if (kind === 'daily_expense') return 'bg-orange-100 text-orange-800 border-orange-200';
  if (kind === 'monthly_expense') return 'bg-rose-100 text-rose-800 border-rose-200';
  if (kind === 'capital_out') return 'bg-purple-100 text-purple-800 border-purple-200';
  return 'bg-emerald-100 text-emerald-800 border-emerald-200';
}

async function renderCashVoucherCanvas(opts: {
  title: string;
  subtitle: string;
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>;
  lang: Language;
  rows: { serial: number; date: string; detail: string; amount: number; isOut: boolean }[];
  totals: { label: string; value: string; color?: string }[];
}): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const width = 760;
  const rowH = 38;
  const headerH = 264;
  const tableHeaderH = 40;
  const rowsH = Math.max(1, opts.rows.length) * rowH + 16;
  const totalsH = opts.totals.length * 32 + 40;
  const footerH = 74;
  const height = headerH + tableHeaderH + rowsH + totalsH + footerH;

  canvas.width = width;
  canvas.height = height;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, 14);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 24, width - 28, height - 36);

  try {
    const logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = STORE_BRAND.logoUrl;
    });
    if (logoImg) {
      ctx.drawImage(logoImg, 44, 52, 68, 68);
    }
  } catch {
    // Ignore image load failure
  }

  const storeTitle = opts.lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn;
  let y = 52;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '12px "Hind Siliguri", sans-serif';
  ctx.fillText(opts.lang === 'bn' ? STORE_BRAND.bismillahBn : STORE_BRAND.bismillahEn, width / 2, y);
  y += 28;

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(storeTitle, width / 2 + 22, y);
  y += 22;

  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
  ctx.fillText(opts.lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn, width / 2 + 22, y);
  y += 22;

  ctx.fillStyle = '#475569';
  ctx.font = '14px "Hind Siliguri", sans-serif';
  ctx.fillText(opts.store.address || STORE_BRAND.addressBn, width / 2, y);
  y += 20;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
  ctx.fillText(formatMemoPhones(opts.store.phone, opts.lang), width / 2, y);
  y += 24;

  ctx.fillStyle = '#9F1239';
  ctx.font = 'bold 17px "Hind Siliguri", sans-serif';
  ctx.fillText(opts.title, width / 2, y);
  y += 22;
  ctx.fillStyle = '#334155';
  ctx.font = '14px "Hind Siliguri", sans-serif';
  ctx.fillText(opts.subtitle, width / 2, y);
  y += 22;

  // Screenshot-2 4-Column Table Header: সিরিয়াল | তারিখ | বিবরণ | টাকা
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(32, y, width - 64, 36);
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(opts.lang === 'bn' ? 'সিরিয়াল' : 'Serial', 44, y + 23);
  ctx.fillText(opts.lang === 'bn' ? 'তারিখ' : 'Date', 130, y + 23);
  ctx.fillText(opts.lang === 'bn' ? 'বিবরণ' : 'Description', 260, y + 23);
  ctx.textAlign = 'right';
  ctx.fillText(opts.lang === 'bn' ? 'টাকা' : 'Taka', width - 44, y + 23);
  y += 52;

  opts.rows.forEach((r) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
    ctx.fillText(`${r.serial}`, 58, y);
    ctx.font = '14px "Hind Siliguri", sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(r.date, 130, y);
    const shortDesc = r.detail.length > 36 ? r.detail.slice(0, 35) + '…' : r.detail;
    ctx.fillStyle = '#0F172A';
    ctx.fillText(shortDesc, 260, y);

    ctx.textAlign = 'right';
    ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
    ctx.fillStyle = r.isOut ? '#B91C1C' : '#059669';
    ctx.fillText(formatTableTaka(r.amount, opts.lang), width - 44, y);

    ctx.strokeStyle = '#F1F5F9';
    ctx.beginPath();
    ctx.moveTo(32, y + 12);
    ctx.lineTo(width - 32, y + 12);
    ctx.stroke();
    y += rowH;
  });

  y += 12;
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(32, y);
  ctx.lineTo(width - 32, y);
  ctx.stroke();
  y += 28;

  opts.totals.forEach((t) => {
    ctx.font = 'bold 16px "Hind Siliguri", sans-serif';
    ctx.fillStyle = t.color || '#0F172A';
    ctx.textAlign = 'left';
    ctx.fillText(t.label, 330, y);
    ctx.textAlign = 'right';
    ctx.fillText(t.value, width - 44, y);
    y += 30;
  });

  y += 12;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = '12px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('App Developed by SABUJ MAHMUD', width / 2, y);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

interface DraftExpenseRow {
  id: string;
  description: string;
  amount: string;
}

const makeBlankRow = (): DraftExpenseRow => ({
  id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  description: '',
  amount: '',
});

export const CashboxView: React.FC<Props> = ({
  store,
  cashbox,
  sales,
  payments,
  notes = [],
  viewMode = 'cashbox',
  onOpenExpenses,
  lang,
  onToast,
}) => {
  const isExpensesView = viewMode === 'expenses';
  const today = getTodayISO(0);
  const [mode, setMode] = useState<CashboxMode>(isExpensesView ? 'expense' : 'in');
  const [expensePeriod, setExpensePeriod] = useState<ExpensePeriod>('daily');
  const [draftRows, setDraftRows] = useState<DraftExpenseRow[]>(() =>
    isExpensesView
      ? [makeBlankRow(), makeBlankRow(), makeBlankRow()]
      : [{ ...makeBlankRow(), description: lang === 'bn' ? 'হাতে নগদ / জমা' : 'Cash In' }]
  );

  useEffect(() => {
    setMode(isExpensesView ? 'expense' : 'in');
    setHistoryFilter('all');
    setViewScope('open');
    if (isExpensesView) {
      setDraftRows([makeBlankRow(), makeBlankRow(), makeBlankRow()]);
    } else {
      setDraftRows([{ ...makeBlankRow(), description: lang === 'bn' ? 'হাতে নগদ / জমা' : 'Cash In' }]);
    }
  }, [isExpensesView, lang]);
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);

  const [viewScope, setViewScope] = useState<ViewScope>('open');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [voucherFromDate, setVoucherFromDate] = useState(today);
  const [voucherToDate, setVoucherToDate] = useState(today);
  const [dateFilterActive, setDateFilterActive] = useState(false);

  // Modals
  const [voucherEntry, setVoucherEntry] = useState<{ parsed: ParsedEntry; serial: number } | null>(null);
  const [activeSummaryVoucher, setActiveSummaryVoucher] = useState<SummaryVoucherData | null>(null);
  const [showClosePeriodModal, setShowClosePeriodModal] = useState(false);
  const [closeDateInput, setCloseDateInput] = useState(today);
  const [closeNoteInput, setCloseNoteInput] = useState('');
  const [closingPeriod, setClosingPeriod] = useState(false);
  const [cycleRefreshVer, setCycleRefreshVer] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<ParsedEntry | null>(null);
  const singlePrintRef = useRef<HTMLDivElement>(null);
  const summaryPrintRef = useRef<HTMLDivElement>(null);
  const [printerModalTarget, setPrinterModalTarget] = useState<'single' | 'summary' | null>(null);

  const parsedEntries = useMemo(() => {
    return [...cashbox]
      .map(parseCashboxEntry)
      .sort((a, b) => a.date.localeCompare(b.date) || a.tsMs - b.tsMs || a.id.localeCompare(b.id));
  }, [cashbox]);

  // Closed Expense Periods (synced via Firestore notes + localStorage)
  const closedCycles = useMemo(
    () => extractCashboxClosedCycles(store.id, notes),
    [store.id, notes, cycleRefreshVer]
  );

  const latestClosedCycle = closedCycles.length > 0 ? closedCycles[closedCycles.length - 1] : null;
  const openCutoffMs = latestClosedCycle ? latestClosedCycle.closedAtMs : 0;

  // Cashbox balance ALWAYS counts all cash in/out accurately across entire history
  const salesCash = sales.reduce((a, s) => a + s.paid, 0);
  const dueCollections = payments.reduce((a, p) => a + p.amount, 0);
  const manualIn = parsedEntries.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount, 0);
  const manualOut = parsedEntries.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount, 0);
  const currentBalance = Number((salesCash + dueCollections + manualIn - manualOut).toFixed(2));

  // All entries after last closed period
  const openEntries = useMemo(
    () => parsedEntries.filter((e) => e.tsMs > openCutoffMs),
    [parsedEntries, openCutoffMs]
  );

  const openOutEntries = useMemo(
    () => openEntries.filter((e) => e.type === 'out'),
    [openEntries]
  );

  const openDailyEntries = openEntries.filter((e) => e.kind === 'daily_expense');
  const openMonthlyEntries = openEntries.filter((e) => e.kind === 'monthly_expense');
  const dailyExpenseTotal = openDailyEntries.reduce((a, e) => a + e.amount, 0);
  const monthlyExpenseTotal = openMonthlyEntries.reduce((a, e) => a + e.amount, 0);
  const capitalOutTotal = openEntries
    .filter((e) => e.kind === 'capital_out')
    .reduce((a, e) => a + e.amount, 0);
  const openTotalOut = dailyExpenseTotal + monthlyExpenseTotal + capitalOutTotal;

  const todayShopExpensesTotal = parsedEntries
    .filter((e) => (e.kind === 'daily_expense' || e.kind === 'monthly_expense') && e.date === today)
    .reduce((a, e) => a + e.amount, 0);

  const allTimeShopExpensesTotal = parsedEntries
    .filter((e) => e.kind === 'daily_expense' || e.kind === 'monthly_expense')
    .reduce((a, e) => a + e.amount, 0);

  const allTimeExpensesTotal = parsedEntries
    .filter((e) => e.type === 'out')
    .reduce((a, e) => a + e.amount, 0);

  const viewOpenEntriesCount = useMemo(
    () =>
      openEntries.filter((e) =>
        isExpensesView
          ? e.kind === 'daily_expense' || e.kind === 'monthly_expense'
          : e.kind === 'in' || e.kind === 'capital_out'
      ).length,
    [openEntries, isExpensesView]
  );

  const viewAllEntriesCount = useMemo(
    () =>
      parsedEntries.filter((e) =>
        isExpensesView
          ? e.kind === 'daily_expense' || e.kind === 'monthly_expense'
          : e.kind === 'in' || e.kind === 'capital_out'
      ).length,
    [parsedEntries, isExpensesView]
  );

  const [normalizedFromDate, normalizedToDate] = useMemo(() => {
    const a = voucherFromDate || today;
    const b = voucherToDate || today;
    return a <= b ? [a, b] : [b, a];
  }, [voucherFromDate, voucherToDate, today]);

  // Partition closed buckets for viewing historical closed summary vouchers
  const closedCycleBuckets = useMemo(() => {
    return closedCycles
      .map((cycle, idx) => {
        const prevMs = idx > 0 ? closedCycles[idx - 1].closedAtMs : -1;
        const bucketEntries = parsedEntries.filter(
          (e) => e.type === 'out' && e.tsMs > prevMs && e.tsMs <= cycle.closedAtMs
        );
        return { cycle, entries: bucketEntries, archiveNumber: idx + 1 };
      })
      .reverse();
  }, [closedCycles, parsedEntries]);

  const filteredClosedBuckets = useMemo(() => {
    if (!dateFilterActive) return closedCycleBuckets;
    return closedCycleBuckets.filter(({ cycle, entries }) => {
      if (cycle.closedDate >= normalizedFromDate && cycle.closedDate <= normalizedToDate) {
        return true;
      }
      return entries.some((e) => e.date >= normalizedFromDate && e.date <= normalizedToDate);
    });
  }, [closedCycleBuckets, dateFilterActive, normalizedFromDate, normalizedToDate]);

  const displayedEntries = useMemo(() => {
    const base = viewScope === 'all' ? parsedEntries : openEntries;
    const byView = isExpensesView
      ? base.filter((e) => e.kind === 'daily_expense' || e.kind === 'monthly_expense')
      : base.filter((e) => e.kind === 'in' || e.kind === 'capital_out');
    const byKind = historyFilter === 'all' ? byView : byView.filter((e) => e.kind === historyFilter);
    const byDate = dateFilterActive
      ? byKind.filter((e) => e.date >= normalizedFromDate && e.date <= normalizedToDate)
      : byKind;
    return byDate.map((entry, idx) => ({
      entry,
      serial: idx + 1,
    }));
  }, [viewScope, parsedEntries, openEntries, isExpensesView, historyFilter, dateFilterActive, normalizedFromDate, normalizedToDate]);

  const displayedTotalOut = useMemo(
    () => displayedEntries.filter(({ entry }) => entry.type === 'out').reduce((s, { entry }) => s + entry.amount, 0),
    [displayedEntries]
  );

  const displayedTotalIn = useMemo(
    () => displayedEntries.filter(({ entry }) => entry.type === 'in').reduce((s, { entry }) => s + entry.amount, 0),
    [displayedEntries]
  );

  const draftSummary = useMemo(() => {
    let validCount = 0;
    let total = 0;
    draftRows.forEach((r) => {
      const amt = parseFlexNumber(r.amount);
      if (r.description.trim() && amt > 0) {
        validCount += 1;
        total += amt;
      }
    });
    return { validCount, total: Number(total.toFixed(2)) };
  }, [draftRows]);

  const updateDraftRow = (id: string, patch: Partial<DraftExpenseRow>) => {
    setDraftRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addDraftRow = () => {
    setDraftRows((prev) => [...prev, makeBlankRow()]);
  };

  const removeDraftRow = (id: string) => {
    setDraftRows((prev) => {
      if (prev.length <= 1) {
        return [makeBlankRow()];
      }
      return prev.filter((r) => r.id !== id);
    });
  };

  const applyPresetToDraft = (preset: string) => {
    setDraftRows((prev) => {
      const emptyIdx = prev.findIndex((r) => !r.description.trim());
      if (emptyIdx >= 0) {
        return prev.map((r, i) => (i === emptyIdx ? { ...r, description: preset } : r));
      }
      return [...prev, { ...makeBlankRow(), description: preset }];
    });
  };

  const switchMode = (nextMode: CashboxMode) => {
    setMode(nextMode);
    if (nextMode === 'expense') {
      setDraftRows([makeBlankRow(), makeBlankRow(), makeBlankRow()]);
    } else if (nextMode === 'capital_out') {
      setDraftRows([{ ...makeBlankRow(), description: '' }]);
    } else {
      setDraftRows([{ ...makeBlankRow(), description: lang === 'bn' ? 'হাতে নগদ / জমা' : 'Cash In' }]);
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    // Validate rows
    for (let i = 0; i < draftRows.length; i++) {
      const row = draftRows[i];
      const desc = row.description.trim();
      const amt = parseFlexNumber(row.amount);
      if (amt > 0 && !desc) {
        onToast(
          lang === 'bn'
            ? `সিরিয়াল ${i + 1}-এ খরচের বিবরণ লিখুন`
            : `Enter description in row #${i + 1}`
        );
        return;
      }
    }

    const validRows = draftRows
      .map((r) => ({
        description: r.description.trim(),
        amount: parseFlexNumber(r.amount),
      }))
      .filter((r) => r.description.length > 0 && r.amount > 0);

    if (validRows.length === 0) {
      onToast(
        lang === 'bn'
          ? 'অন্তত একটি সিরিয়াল লাইনে বিবরণ ও টাকার পরিমাণ লিখুন'
          : 'Enter description and amount in at least one row'
      );
      return;
    }

    setSaving(true);
    const batch = writeBatch(db);
    const ts = serverTimestamp();
    const baseTs = Math.max(Date.now(), openCutoffMs + 50);
    const { authorizedEmails: authEmails } = getStoreEmailLists(store);
    const cleanNote = note.trim().slice(0, 240);

    let storedType: 'in' | 'out' = 'out';
    let totalSaved = 0;
    let firstId = '';

    validRows.forEach((row, idx) => {
      const id = `cb_${baseTs + idx}_${Math.random().toString(36).slice(2, 6)}`;
      if (idx === 0) firstId = id;
      totalSaved += row.amount;

      let storedCategory = '';
      if (mode === 'in') {
        storedType = 'in';
        storedCategory = (row.description || 'হাতে নগদ জমা').slice(0, 60);
      } else if (mode === 'capital_out') {
        storedType = 'out';
        storedCategory = `${CAPITAL_PREFIX}${row.description || 'ক্যাশ / মূলধন আউট'}`.slice(0, 60);
      } else {
        storedType = 'out';
        const prefix = expensePeriod === 'monthly' ? MONTHLY_PREFIX : DAILY_PREFIX;
        storedCategory = `${prefix}${row.description || (expensePeriod === 'monthly' ? 'মাসিক দোকান খরচ' : 'দৈনিক দোকান খরচ')}`.slice(
          0,
          60
        );
      }

      batch.set(doc(db, 'stores', store.id, 'cashbox', id), {
        ownerUid: store.ownerUid,
        date,
        type: storedType,
        category: storedCategory,
        amount: row.amount,
        note: cleanNote,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    });

    try {
      await batch.commit();
      setDraftRows(
        mode === 'expense'
          ? [makeBlankRow(), makeBlankRow(), makeBlankRow()]
          : [
              {
                ...makeBlankRow(),
                description: mode === 'in' ? (lang === 'bn' ? 'হাতে নগদ / জমা' : 'Cash In') : '',
              },
            ]
      );
      setNote('');
      onToast(
        storedType === 'out'
          ? lang === 'bn'
            ? `${validRows.length}টি খরচ (${formatMoney(totalSaved)}) হিসাবে যোগ ও ক্যাশ থেকে সমন্বয় হয়েছে`
            : `${validRows.length} expense(s) (${formatMoney(totalSaved)}) saved`
          : lang === 'bn'
          ? `${validRows.length}টি ক্যাশ জমা (${formatMoney(totalSaved)}) সংরক্ষিত হয়েছে`
          : `${validRows.length} Cash In entries saved`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/cashbox/${firstId}`);
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await deleteDoc(doc(db, 'stores', store.id, 'cashbox', target.id));
      setDeleteTarget(null);
      onToast(lang === 'bn' ? 'এন্ট্রি মুছে ফেলা হয়েছে' : 'Entry deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/cashbox/${target.id}`);
    }
  };

  const buildSummaryVoucherData = (
    entriesList: ParsedEntry[],
    opts: {
      title: string;
      subtitle: string;
      periodKind: SummaryVoucherData['periodKind'];
      cashBal: number;
      closedNote?: string;
    }
  ): SummaryVoucherData => {
    const outOnly = entriesList.filter((e) => e.type === 'out');
    const dTot = outOnly.filter((e) => e.kind === 'daily_expense').reduce((s, e) => s + e.amount, 0);
    const mTot = outOnly.filter((e) => e.kind === 'monthly_expense').reduce((s, e) => s + e.amount, 0);
    const cTot = outOnly.filter((e) => e.kind === 'capital_out').reduce((s, e) => s + e.amount, 0);
    return {
      title: opts.title,
      subtitle: opts.subtitle,
      periodKind: opts.periodKind,
      rows: outOnly.map((e, i) => ({
        serial: i + 1,
        date: e.date,
        dotDate: formatDotDate(e.date),
        detail: e.cleanCategory,
        note: e.note,
        kind: e.kind,
        amount: e.amount,
        isOut: true,
      })),
      totalExpense: Number((dTot + mTot + cTot).toFixed(2)),
      dailyExpenseTotal: dTot,
      monthlyExpenseTotal: mTot,
      capitalOutTotal: cTot,
      cashBalance: opts.cashBal,
      closedNote: opts.closedNote,
    };
  };

  const openDateRangeVoucher = (fromIso: string, toIso: string) => {
    const start = fromIso <= toIso ? fromIso : toIso;
    const end = fromIso <= toIso ? toIso : fromIso;
    const isSingleDay = start === end;
    const rangeOut = parsedEntries.filter(
      (e) =>
        e.type === 'out' &&
        e.date >= start &&
        e.date <= end &&
        (historyFilter === 'all' || e.kind === historyFilter)
    );
    setActiveSummaryVoucher(
      buildSummaryVoucherData(rangeOut, {
        title: isSingleDay
          ? lang === 'bn'
            ? 'দৈনিক খরচের ভাউচার'
            : 'Daily Expense Voucher'
          : lang === 'bn'
          ? 'তারিখ-ভিত্তিক খরচের হিসাব ভাউচার'
          : 'Date Range Expense Voucher',
        subtitle: isSingleDay
          ? `${lang === 'bn' ? 'তারিখ' : 'Date'}: ${formatDotDate(start)} (${start})`
          : `${lang === 'bn' ? 'হতে' : 'From'}: ${formatDotDate(start)} — ${lang === 'bn' ? 'পর্যন্ত' : 'To'}: ${formatDotDate(end)}`,
        periodKind: 'daily_voucher',
        cashBal: currentBalance,
      })
    );
  };

  const handleConfirmClosePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (closingPeriod) return;
    if (openOutEntries.length === 0) {
      onToast(
        lang === 'bn' ? 'ক্লোজ করার মতো নতুন কোনো খরচ নেই' : 'No open expenses to close'
      );
      setShowClosePeriodModal(false);
      return;
    }

    setClosingPeriod(true);
    const nowMs = Date.now();
    const maxEntryTs = openOutEntries.reduce((mx, x) => Math.max(mx, x.tsMs), 0);
    const closedAtMs = Math.max(nowMs, maxEntryTs) + 10;
    const closeDate = closeDateInput || today;
    const cycleId = `cbc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    const { authorizedEmails: authEmails } = getStoreEmailLists(store);

    const summarySnapshot = buildSummaryVoucherData(openOutEntries, {
      title: lang === 'bn' ? 'মোট খরচের সামারি ভাউচার (হিসাব ক্লোজ)' : 'Closed Expense Summary Voucher',
      subtitle: `${lang === 'bn' ? 'ক্লোজ তারিখ' : 'Closed Date'}: ${formatDotDate(closeDate)} (${closeDate})`,
      periodKind: 'closed_summary',
      cashBal: currentBalance,
      closedNote: closeNoteInput.trim(),
    });

    const cyclePayload: CashboxClosedCycle = {
      id: cycleId,
      closedAtMs,
      closedDate: closeDate,
      periodKind: 'daily',
      totalAmount: summarySnapshot.totalExpense,
      entryCount: openOutEntries.length,
      cashBalanceAtClose: currentBalance,
      note: closeNoteInput.trim(),
    };

    const ts = serverTimestamp();
    try {
      await setDoc(doc(db, 'stores', store.id, 'notes', cycleId), {
        ownerUid: store.ownerUid,
        title: `${CASHBOX_CLOSE_NOTE_PREFIX}${closeDate}`,
        content: serializeCashboxCycleNoteContent(cyclePayload),
        date: closeDate,
        done: true,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
      saveLocalCashboxCycle(store.id, cyclePayload);
      setCycleRefreshVer((v) => v + 1);
      setShowClosePeriodModal(false);
      setCloseNoteInput('');
      setActiveSummaryVoucher(summarySnapshot);
      onToast(
        lang === 'bn'
          ? 'হিসাব ক্লোজ সম্পন্ন ও মোট সামারি খরচ ভাউচার তৈরি হয়েছে!'
          : 'Expense cycle closed & summary voucher generated!'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/notes/${cycleId}`);
    } finally {
      setClosingPeriod(false);
    }
  };

  const buildSingleVoucherPngBlob = async (): Promise<Blob | null> => {
    if (!voucherEntry) return null;
    const { parsed, serial } = voucherEntry;
    return renderCashVoucherCanvas({
      title: lang === 'bn' ? 'দোকান খরচ ও ক্যাশ-আউট ভাউচার' : 'Expense & Cash-Out Voucher',
      subtitle: `${lang === 'bn' ? 'সিরিয়াল' : 'Serial'}: ${serial} · ${lang === 'bn' ? 'তারিখ' : 'Date'}: ${formatDotDate(parsed.date)}`,
      store,
      lang,
      rows: [
        {
          serial,
          date: formatDotDate(parsed.date),
          detail: parsed.note ? `${parsed.cleanCategory} (${parsed.note})` : parsed.cleanCategory,
          amount: parsed.amount,
          isOut: parsed.type === 'out',
        },
      ],
      totals: [
        {
          label: lang === 'bn' ? 'মোট টাকা' : 'Total Amount',
          value: formatMoney(parsed.amount),
          color: parsed.type === 'out' ? '#DC2626' : '#059669',
        },
        {
          label: lang === 'bn' ? 'বর্তমান ক্যাশ ব্যালেন্স' : 'Current Cash Balance',
          value: formatMoney(currentBalance),
          color: '#059669',
        },
      ],
    });
  };

  const downloadSingleVoucherPng = async () => {
    if (!voucherEntry) return;
    const { parsed, serial } = voucherEntry;
    const blob = await buildSingleVoucherPngBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cash-voucher-${serial}-${parsed.date}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'খরচের ভাউচার ছবি ডাউনলোড হয়েছে' : 'Expense voucher PNG downloaded');
  };

  const buildSummaryVoucherPngBlob = async (): Promise<Blob | null> => {
    if (!activeSummaryVoucher) return null;
    return renderCashVoucherCanvas({
      title: activeSummaryVoucher.title,
      subtitle: activeSummaryVoucher.subtitle,
      store,
      lang,
      rows: activeSummaryVoucher.rows.map((r) => ({
        serial: r.serial,
        date: r.dotDate,
        detail: r.note ? `${r.detail} (${r.note})` : r.detail,
        amount: r.amount,
        isOut: true,
      })),
      totals: [
        {
          label: lang === 'bn' ? 'সর্বমোট খরচ' : 'Total Expense',
          value: formatMoney(activeSummaryVoucher.totalExpense),
          color: '#B91C1C',
        },
        {
          label: lang === 'bn' ? 'ক্যাশ বক্স ব্যালেন্স' : 'Cash Box Balance',
          value: formatMoney(activeSummaryVoucher.cashBalance),
          color: '#059669',
        },
      ],
    });
  };

  const downloadSummaryVoucherPng = async () => {
    if (!activeSummaryVoucher) return;
    const blob = await buildSummaryVoucherPngBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expense-summary-voucher-${getTodayISO(0)}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'সামারি খরচ ভাউচার ছবি ডাউনলোড হয়েছে' : 'Summary expense voucher PNG downloaded');
  };

  const activePresets =
    mode === 'capital_out' ? CAPITAL_PRESETS : expensePeriod === 'monthly' ? MONTHLY_PRESETS : DAILY_PRESETS;

  return (
    <div className="space-y-6">
      {/* Live Summary Breakdown: Cashbox vs Daily & Monthly Expenses */}
      {isExpensesView ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-orange-500 to-rose-600 text-white rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-semibold opacity-90 flex items-center gap-1.5">
              <Receipt className="w-4 h-4" />
              <span>{lang === 'bn' ? 'দৈনিক খরচ (চলতি)' : 'Daily Expenses (Open)'}</span>
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums">{formatMoney(dailyExpenseTotal)}</div>
            <div className="mt-1 text-[11px] opacity-90 tabular-nums">
              {openDailyEntries.length} {lang === 'bn' ? 'টি দৈনিক এন্ট্রি' : 'daily entries'}
            </div>
          </div>
          <div className="bg-white border border-rose-200 rounded-2xl p-4">
            <div className="text-xs font-semibold text-rose-700">
              {lang === 'bn' ? 'মাসিক খরচ (চলতি)' : 'Monthly Expenses (Open)'}
            </div>
            <div className="mt-1.5 text-xl font-bold text-rose-700 tabular-nums">{formatMoney(monthlyExpenseTotal)}</div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {openMonthlyEntries.length} {lang === 'bn' ? 'টি মাসিক এন্ট্রি' : 'monthly entries'}
            </div>
          </div>
          <div className="bg-white border border-orange-200 rounded-2xl p-4">
            <div className="text-xs font-semibold text-orange-700">
              {lang === 'bn' ? 'আজকের মোট খরচ' : 'Today Expenses'}
            </div>
            <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {formatMoney(todayShopExpensesTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{formatDotDate(today)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-600">
              {lang === 'bn' ? 'সর্বমোট দোকান খরচ' : 'Total Shop Expenses'}
            </div>
            <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {formatMoney(allTimeShopExpensesTotal)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {closedCycles.length} {lang === 'bn' ? 'বার ক্লোজ করা হয়েছে' : 'closed periods'}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-semibold opacity-90 flex items-center gap-1.5">
              <Wallet className="w-4 h-4" />
              <span>{lang === 'bn' ? 'বর্তমান ক্যাশ বক্স' : 'Current Cash Box'}</span>
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums">{formatMoney(currentBalance)}</div>
            <div className="mt-1 text-[11px] opacity-90 tabular-nums">
              {lang === 'bn' ? 'মোট জমা − মোট খরচ' : 'Total In − Total Expense'}
            </div>
          </div>
          <div className="bg-white border border-orange-200 rounded-2xl p-4">
            <div className="text-xs font-semibold text-orange-700">
              {lang === 'bn' ? 'চলতি হিসাব খরচ (ক্লোজের পর)' : 'Open Cycle Expense'}
            </div>
            <div className="mt-1.5 text-xl font-bold text-rose-700 tabular-nums">{formatMoney(openTotalOut)}</div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {openOutEntries.length} {lang === 'bn' ? 'টি এন্ট্রি' : 'entries'}
            </div>
          </div>
          <div className="bg-white border border-rose-200 rounded-2xl p-4">
            <div className="text-xs font-semibold text-rose-700">
              {lang === 'bn' ? 'আজকের মোট খরচ' : 'Today Expenses'}
            </div>
            <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {formatMoney(
                parsedEntries
                  .filter((e) => e.type === 'out' && e.date === today)
                  .reduce((a, e) => a + e.amount, 0)
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{formatDotDate(today)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs font-semibold text-slate-600">
              {lang === 'bn' ? 'সর্বমোট দোকান খরচ' : 'Total Expenses (All)'}
            </div>
            <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">{formatMoney(allTimeExpensesTotal)}</div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {closedCycles.length} {lang === 'bn' ? 'বার ক্লোজ করা হয়েছে' : 'closed periods'}
            </div>
          </div>
        </div>
      )}

      {/* Add Entry Form (Serial Multi-Row) + Expense Table & Date-Range Vouchers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAddEntry} className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {isExpensesView
                ? lang === 'bn'
                  ? 'দৈনিক ও মাসিক দোকান খরচ এন্ট্রি'
                  : 'Daily & Monthly Shop Expense Entry'
                : lang === 'bn'
                ? 'ক্যাশে জমা / মূলধন আউট এন্ট্রি'
                : 'Cash In / Capital Out Entry'}
            </h3>
            {draftSummary.validCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[11px] font-bold tabular-nums">
                {draftSummary.validCount} {lang === 'bn' ? 'টি' : 'items'} · {formatMoney(draftSummary.total)}
              </span>
            )}
          </div>

          {/* Mode Selector (Cashbox: Cash In / Capital Out; Expenses: Expense only) */}
          {!isExpensesView && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => switchMode('in')}
                className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'in' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'bn' ? 'ক্যাশে জমা' : 'Cash In'}</span>
              </button>
              <button
                type="button"
                onClick={() => switchMode('capital_out')}
                className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'capital_out' ? 'bg-purple-700 border-purple-700 text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'bn' ? 'মূলধন আউট' : 'Capital Out'}</span>
              </button>
            </div>
          )}

          {/* Daily vs Monthly Accounting Toggle */}
          {mode === 'expense' && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2">
              <div className="text-[11px] font-bold text-slate-700">
                {lang === 'bn' ? 'দোকান খরচের হিসাবের ধরন নির্বাচন করুন:' : 'Select Shop Expense Type:'}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setExpensePeriod('daily')}
                  className={`min-h-[36px] rounded-lg border text-xs font-bold ${
                    expensePeriod === 'daily'
                      ? 'bg-orange-100 border-orange-400 text-orange-900'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  {lang === 'bn' ? 'দৈনিক হিসাব' : 'Daily Expense'}
                </button>
                <button
                  type="button"
                  onClick={() => setExpensePeriod('monthly')}
                  className={`min-h-[36px] rounded-lg border text-xs font-bold ${
                    expensePeriod === 'monthly'
                      ? 'bg-rose-100 border-rose-400 text-rose-900'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  {lang === 'bn' ? 'মাসিক হিসাব' : 'Monthly Expense'}
                </button>
              </div>
            </div>
          )}

          {/* Quick Category Chips (adds/fills next blank serial row) */}
          {mode !== 'in' && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">
                {lang === 'bn' ? 'দ্রুত খরচের ধরন যোগ করতে ট্যাপ করুন:' : 'Tap to fill next row:'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activePresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPresetToDraft(preset)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition-colors"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Date & Optional Note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'তারিখ' : 'Date'}</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'অতিরিক্ত নোট (ঐচ্ছিক)' : 'Note (Optional)'}
              </label>
              <input
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={lang === 'bn' ? 'রশিদ নং বা বিস্তারিত...' : 'e.g. Receipt no...'}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          {/* Serial Multi-Row Entry Box: সিরিয়াল | বিবরণ (খরচের ধরন) | টাকা (৳) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
            <div className="flex items-center gap-2 px-1 text-[11px] font-bold text-slate-600">
              <span className="w-7 text-center shrink-0">{lang === 'bn' ? 'নং' : 'SL'}</span>
              <span className="flex-1">{lang === 'bn' ? 'বিবরণ (খরচের ধরন) *' : 'Description *'}</span>
              <span className="w-24 sm:w-28 text-right pr-7 shrink-0">{lang === 'bn' ? 'টাকা (৳) *' : 'Taka *'}</span>
            </div>

            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-0.5">
              {draftRows.map((row, idx) => (
                <div key={row.id} className="flex items-center gap-1.5">
                  <span className="w-7 h-10 rounded-lg bg-slate-200/80 text-slate-800 text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    maxLength={42}
                    value={row.description}
                    onChange={(e) => updateDraftRow(row.id, { description: e.target.value })}
                    placeholder={
                      mode === 'in'
                        ? lang === 'bn'
                          ? 'জমার বিবরণ'
                          : 'Cash In source'
                        : lang === 'bn'
                        ? 'খরচের ধরন লিখুন'
                        : 'Expense type'
                    }
                    className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.amount}
                    onChange={(e) => updateDraftRow(row.id, { amount: sanitizeFlexDecimalInput(e.target.value) })}
                    placeholder="৳"
                    className="w-24 sm:w-28 min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-right text-xs sm:text-sm font-bold tabular-nums shrink-0 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                  />
                  <button
                    type="button"
                    onClick={() => removeDraftRow(row.id)}
                    className="w-7 h-10 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0"
                    title={lang === 'bn' ? 'সারি সরান' : 'Remove row'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
              <button
                type="button"
                onClick={addDraftRow}
                className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'আরও সারি যোগ করুন' : 'Add Row'}</span>
              </button>
              <div className="text-xs font-extrabold text-rose-700 tabular-nums">
                {lang === 'bn' ? 'মোট:' : 'Total:'} {formatMoney(draftSummary.total)}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs sm:text-sm font-bold"
          >
            {saving
              ? '...'
              : draftSummary.validCount > 0
              ? lang === 'bn'
                ? `হিসাবে যোগ করুন (${draftSummary.validCount}টি · ${formatMoney(draftSummary.total)})`
                : `Save ${draftSummary.validCount} Entries (${formatMoney(draftSummary.total)})`
              : lang === 'bn'
              ? 'দিন শেষে হিসাবে যোগ করুন (ক্যাশ থেকে সমন্বয় হবে)'
              : 'Save Day-End Summary Entries'}
          </button>
        </form>

        {/* Right: Expense Table (সিরিয়াল | তারিখ | বিবরণ | টাকা) + Two-Date Filter & Vouchers + Old Archive */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isExpensesView
                    ? lang === 'bn'
                      ? 'দোকান খরচের হিসাব ও ভাউচার'
                      : 'Shop Expense Ledger & Vouchers'
                    : lang === 'bn'
                    ? 'ক্যাশ বক্স লেনদেন ইতিহাস'
                    : 'Cash Box Ledger'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isExpensesView
                    ? lang === 'bn'
                      ? 'তারিখ অনুযায়ী আপডেট ভাউচার তৈরি করুন অথবা হিসাব ক্লোজ করে পুরোনো আর্কাইভে সংরক্ষণ করুন'
                      : 'Generate date-range voucher or close current period into the archive'
                    : lang === 'bn'
                    ? 'ক্যাশে জমা ও মূলধন আউটের তারিখভিত্তিক তালিকা ও ভাউচার'
                    : 'Date-wise cash in and capital out ledger & vouchers'}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => openDateRangeVoucher(voucherFromDate, voucherToDate)}
                  className="min-h-[36px] px-3 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'তারিখ অনুযায়ী ভাউচার' : 'Date Range Voucher'}</span>
                </button>
                {isExpensesView && (
                  <button
                    type="button"
                    onClick={() => {
                      setCloseDateInput(today);
                      setShowClosePeriodModal(true);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'হিসাব ক্লোজ ও সামারি ভাউচার' : 'Close & Summary Voucher'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Scope Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 border border-slate-200 gap-1">
                <button
                  type="button"
                  onClick={() => setViewScope('open')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                    viewScope === 'open' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'bn' ? `চলতি হিসাব (${viewOpenEntriesCount})` : `Open (${viewOpenEntriesCount})`}
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                    viewScope === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'bn' ? `সব এন্ট্রি (${viewAllEntriesCount})` : `All (${viewAllEntriesCount})`}
                </button>
                {isExpensesView && (
                  <button
                    type="button"
                    onClick={() => setViewScope('closed')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 ${
                      viewScope === 'closed' ? 'bg-rose-700 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <History className="w-3 h-3" />
                    <span>{lang === 'bn' ? `পুরোনো আর্কাইভ (${closedCycles.length})` : `Archive (${closedCycles.length})`}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Two-Date Range Picker: হতে (From) — পর্যন্ত (To) + Filter & Instant Voucher */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1">
                  <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                    {lang === 'bn' ? 'হতে:' : 'From:'}
                  </span>
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="date"
                    value={voucherFromDate}
                    onChange={(e) => {
                      setVoucherFromDate(e.target.value);
                      setDateFilterActive(true);
                    }}
                    className="bg-transparent text-xs font-bold text-slate-800 tabular-nums focus:outline-none"
                  />
                </label>

                <label className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1">
                  <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                    {lang === 'bn' ? 'পর্যন্ত:' : 'To:'}
                  </span>
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="date"
                    value={voucherToDate}
                    onChange={(e) => {
                      setVoucherToDate(e.target.value);
                      setDateFilterActive(true);
                    }}
                    className="bg-transparent text-xs font-bold text-slate-800 tabular-nums focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDateFilterActive((prev) => !prev)}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors ${
                    dateFilterActive
                      ? 'bg-indigo-700 border-indigo-700 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {dateFilterActive
                    ? lang === 'bn'
                      ? 'তারিখ ফিল্টার চালু ✓'
                      : 'Filtered ✓'
                    : lang === 'bn'
                    ? 'তারিখ ফিল্টার'
                    : 'Filter Dates'}
                </button>
                {dateFilterActive && (
                  <button
                    type="button"
                    onClick={() => setDateFilterActive(false)}
                    className="min-h-[30px] px-2 rounded-lg text-[11px] font-semibold border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  >
                    {lang === 'bn' ? 'সব তারিখ' : 'All Dates'}
                  </button>
                )}
              </div>
            </div>

            {viewScope !== 'closed' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(isExpensesView
                    ? ([
                        ['all', lang === 'bn' ? 'সকল' : 'All'],
                        ['daily_expense', lang === 'bn' ? 'দৈনিক খরচ' : 'Daily Exp.'],
                        ['monthly_expense', lang === 'bn' ? 'মাসিক খরচ' : 'Monthly Exp.'],
                      ] as const)
                    : ([
                        ['all', lang === 'bn' ? 'সকল' : 'All'],
                        ['in', lang === 'bn' ? 'ক্যাশে জমা' : 'Cash In'],
                        ['capital_out', lang === 'bn' ? 'মূলধন আউট' : 'Capital Out'],
                      ] as const)
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setHistoryFilter(key)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                        historyFilter === key
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {isExpensesView ? (
                  <div className="text-xs font-bold text-rose-700 tabular-nums">
                    {lang === 'bn' ? 'মোট খরচ:' : 'Total Expense:'} {formatMoney(displayedTotalOut)}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                    <span className="text-emerald-700">
                      {lang === 'bn' ? 'মোট জমা:' : 'In:'} {formatMoney(displayedTotalIn)}
                    </span>
                    <span className="text-purple-700">
                      {lang === 'bn' ? 'আউট:' : 'Out:'} {formatMoney(displayedTotalOut)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {viewScope === 'closed' ? (
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {filteredClosedBuckets.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {dateFilterActive
                    ? lang === 'bn'
                      ? 'নির্বাচিত তারিখের মধ্যে কোনো ক্লোজড আর্কাইভ পাওয়া যায়নি।'
                      : 'No closed archive found in the selected date range.'
                    : lang === 'bn'
                    ? 'এখনো কোনো খরচ হিসাব ক্লোজ করা হয়নি। উপরে "হিসাব ক্লোজ ও সামারি ভাউচার" চাপুন।'
                    : 'No closed expense cycles yet.'}
                </div>
              ) : (
                filteredClosedBuckets.map(({ cycle, entries, archiveNumber }) => {
                  const firstEntryDate = entries.length > 0 ? entries[0].date : cycle.closedDate;
                  const lastEntryDate = entries.length > 0 ? entries[entries.length - 1].date : cycle.closedDate;
                  const spanLabel =
                    firstEntryDate === lastEntryDate
                      ? formatDotDate(firstEntryDate)
                      : `${formatDotDate(firstEntryDate)} – ${formatDotDate(lastEntryDate)}`;
                  return (
                    <div key={cycle.id} className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-bold">
                            {lang === 'bn' ? `আর্কাইভ #${archiveNumber}` : `Archive #${archiveNumber}`}
                          </span>
                          <span className="text-xs font-bold text-slate-900 tabular-nums">
                            {lang === 'bn' ? 'ক্লোজ:' : 'Closed:'} {formatDotDate(cycle.closedDate)}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">({spanLabel})</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                          {entries.length || cycle.entryCount} {lang === 'bn' ? 'টি খরচ' : 'items'} ·{' '}
                          {lang === 'bn' ? 'মোট:' : 'Total:'}{' '}
                          <strong className="text-rose-700">{formatMoney(cycle.totalAmount)}</strong>
                          {cycle.note ? ` · ${cycle.note}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveSummaryVoucher(
                            buildSummaryVoucherData(entries, {
                              title:
                                lang === 'bn'
                                  ? `পুরোনো আর্কাইভ #${archiveNumber} — সামারি ভাউচার`
                                  : `Archive #${archiveNumber} — Closed Summary`,
                              subtitle: `${lang === 'bn' ? 'সময়কাল' : 'Period'}: ${spanLabel} · ${lang === 'bn' ? 'ক্লোজ তারিখ' : 'Closed'}: ${formatDotDate(cycle.closedDate)}`,
                              periodKind: 'closed_summary',
                              cashBal: cycle.cashBalanceAtClose,
                              closedNote: cycle.note,
                            })
                          )
                        }
                        className="min-h-[36px] px-3 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ভাউচার দেখুন' : 'View Voucher'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            /* Exact Screenshot-2 4-Column Expense Table: সিরিয়াল | তারিখ | বিবরণ | টাকা */
            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              {displayedEntries.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {lang === 'bn' ? 'কোনো খরচ বা লেনদেন এন্ট্রি নেই' : 'No expense entries found'}
                </div>
              ) : (
                <table className="w-full border-collapse text-xs sm:text-sm">
                  <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 z-10">
                    <tr className="text-slate-800 font-bold text-xs">
                      <th className="py-2.5 px-3 text-center w-16 whitespace-nowrap">
                        {lang === 'bn' ? 'সিরিয়াল' : 'Serial'}
                      </th>
                      <th className="py-2.5 px-3 text-left w-24 whitespace-nowrap">
                        {lang === 'bn' ? 'তারিখ' : 'Date'}
                      </th>
                      <th className="py-2.5 px-3 text-left">{lang === 'bn' ? 'বিবরণ' : 'Description'}</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        {lang === 'bn' ? 'টাকা' : 'Taka'}
                      </th>
                      <th className="py-2.5 px-2 text-right w-20" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedEntries.map(({ entry, serial }) => (
                      <tr key={entry.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800 tabular-nums">
                          {serial}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                          {formatDotDate(entry.date)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 break-words">{entry.cleanCategory}</div>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getKindBadgeClass(entry.kind)}`}>
                              {getKindLabel(entry.kind, lang)}
                            </span>
                            {entry.note && <span className="text-[11px] text-slate-500">{entry.note}</span>}
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-extrabold tabular-nums whitespace-nowrap ${
                            entry.type === 'in' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {entry.type === 'in' ? '+' : ''}
                          {formatTableTaka(entry.amount, lang)}
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setVoucherEntry({ parsed: entry, serial })}
                              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-rose-600"
                              title={lang === 'bn' ? 'একক ভাউচার' : 'Voucher'}
                            >
                              <Receipt className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(entry)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                              title={lang === 'bn' ? 'পিন দিয়ে ডিলিট' : 'Delete with PIN'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {isExpensesView ? (
                      <tr className="bg-slate-50 border-t-2 border-slate-200 font-extrabold text-xs sm:text-sm">
                        <td colSpan={3} className="py-2.5 px-3 text-right text-slate-800">
                          {lang === 'bn' ? 'সর্বমোট খরচ:' : 'Total Expenses:'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-rose-700 tabular-nums whitespace-nowrap">
                          {formatMoney(displayedTotalOut)}
                        </td>
                        <td />
                      </tr>
                    ) : (
                      <tr className="bg-slate-50 border-t-2 border-slate-200 font-extrabold text-xs sm:text-sm">
                        <td colSpan={3} className="py-2.5 px-3 text-right text-slate-800">
                          {lang === 'bn' ? 'মোট জমা / মূলধন আউট:' : 'Total In / Out:'}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <span className="text-emerald-700">+{formatMoney(displayedTotalIn)}</span>
                          {displayedTotalOut > 0 && (
                            <span className="text-purple-700 ml-2">−{formatMoney(displayedTotalOut)}</span>
                          )}
                        </td>
                        <td />
                      </tr>
                    )}
                  </tfoot>
                </table>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Close Current Expense Cycle Confirmation Modal */}
      {showClosePeriodModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !closingPeriod && setShowClosePeriodModal(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-rose-50">
              <div>
                <h3 className="text-sm font-bold text-rose-950">
                  {lang === 'bn' ? 'হিসাব ক্লোজ ও সামারি খরচ ভাউচার' : 'Close Expenses & Generate Summary'}
                </h3>
                <p className="text-[11px] text-rose-700">
                  {lang === 'bn'
                    ? 'চলতি খরচগুলো ক্লোজ হয়ে মোট সামারি খরচ ভাউচার তৈরি হবে এবং নতুন সিরিয়াল ১ থেকে শুরু হবে'
                    : 'Closes open expenses into a summary voucher and resets next serial to 1'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowClosePeriodModal(false)}
                className="w-8 h-8 rounded-lg hover:bg-rose-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmClosePeriod} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">{lang === 'bn' ? 'ক্লোজযোগ্য খরচের সংখ্যা:' : 'Open Entries:'}</span>
                  <span className="font-bold text-slate-900 tabular-nums">{openOutEntries.length} টি</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">{lang === 'bn' ? 'মোট সামারি খরচ:' : 'Total Expense:'}</span>
                  <span className="font-extrabold text-rose-700 tabular-nums">{formatMoney(openTotalOut)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">{lang === 'bn' ? 'বর্তমান ক্যাশ ব্যালেন্স:' : 'Cash Balance:'}</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{formatMoney(currentBalance)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'ক্লোজ করার তারিখ' : 'Closing Date'}
                </label>
                <input
                  type="date"
                  value={closeDateInput}
                  onChange={(e) => setCloseDateInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'মন্তব্য / নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={closeNoteInput}
                  onChange={(e) => setCloseNoteInput(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: সাপ্তাহিক বা মাসিক হিসাব ক্লোজ' : 'e.g. Monthly closing'}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowClosePeriodModal(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={closingPeriod || openOutEntries.length === 0}
                  className="min-h-[42px] px-4 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:bg-slate-400 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{closingPeriod ? '...' : lang === 'bn' ? 'ক্লোজ ও সামারি ভাউচার' : 'Close & Generate Voucher'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Expense / Cash-Out Voucher Modal */}
      {voucherEntry && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setVoucherEntry(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">
                {lang === 'bn' ? 'খরচ / ক্যাশ-আউট ভাউচার' : 'Expense / Cash Voucher'}
              </h3>
              <button onClick={() => setVoucherEntry(null)} className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div id="voucher-print-area" ref={singlePrintRef} className="border border-slate-200 rounded-xl overflow-hidden text-xs text-slate-900">
                <div className={`h-2 ${voucherEntry.parsed.type === 'out' ? 'bg-rose-700' : 'bg-emerald-600'}`} />
                <div className="p-4 space-y-3">
                  <StoreMemoHeader
                    store={store}
                    lang={lang}
                    accentTone={voucherEntry.parsed.type === 'out' ? 'red' : 'emerald'}
                    compact
                    memoLabel={`${getKindLabel(voucherEntry.parsed.kind, lang)} ${lang === 'bn' ? 'ভাউচার' : 'Voucher'}`}
                  />
                  <table className="w-full border-collapse border-y border-slate-200 text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                        <th className="py-1.5 px-2 text-center">{lang === 'bn' ? 'সিরিয়াল' : 'SL'}</th>
                        <th className="py-1.5 px-2 text-left">{lang === 'bn' ? 'তারিখ' : 'Date'}</th>
                        <th className="py-1.5 px-2 text-left">{lang === 'bn' ? 'বিবরণ' : 'Details'}</th>
                        <th className="py-1.5 px-2 text-right">{lang === 'bn' ? 'টাকা' : 'Taka'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="py-2 px-2 text-center font-bold tabular-nums">{voucherEntry.serial}</td>
                        <td className="py-2 px-2 tabular-nums whitespace-nowrap">{formatDotDate(voucherEntry.parsed.date)}</td>
                        <td className="py-2 px-2 font-semibold">
                          {voucherEntry.parsed.cleanCategory}
                          {voucherEntry.parsed.note && (
                            <div className="text-[11px] font-normal text-slate-500">{voucherEntry.parsed.note}</div>
                          )}
                        </td>
                        <td className={`py-2 px-2 text-right font-extrabold tabular-nums ${voucherEntry.parsed.type === 'out' ? 'text-red-600' : 'text-emerald-700'}`}>
                          {formatTableTaka(voucherEntry.parsed.amount, lang)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="text-center pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-400">
                    App Developed by SABUJ MAHMUD
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPrinterModalTarget('single')}
                  className="min-h-[42px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'প্রিন্ট / প্রিন্টার সিলেক্ট' : 'Print / Select Printer'}</span>
                </button>
                <button
                  type="button"
                  onClick={downloadSingleVoucherPng}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'ছবি ডাউনলোড' : 'Download PNG'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Daily or Closed-Summary Expense Voucher Modal (Screenshot-2 Table Layout) */}
      {activeSummaryVoucher && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSummaryVoucher(null)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-rose-50">
              <div>
                <h3 className="text-sm font-bold text-rose-950">{activeSummaryVoucher.title}</h3>
                <p className="text-[11px] text-rose-700 font-semibold">{activeSummaryVoucher.subtitle}</p>
              </div>
              <button onClick={() => setActiveSummaryVoucher(null)} className="w-8 h-8 rounded-lg hover:bg-rose-100 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              <div id="voucher-print-area" ref={summaryPrintRef} className="border border-slate-200 rounded-xl overflow-hidden text-xs text-slate-900 bg-white">
                <div className="h-2 bg-rose-800" />
                <div className="p-4 sm:p-5 space-y-4">
                  <StoreMemoHeader
                    store={store}
                    lang={lang}
                    accentTone="red"
                    memoLabel={activeSummaryVoucher.title}
                  />

                  <div className="text-xs font-bold text-slate-800">
                    {lang === 'bn' ? 'দোকান খরচের হিসাবের ধরন নির্বাচন করুন:' : 'Shop Expense Summary Table:'}
                  </div>

                  {activeSummaryVoucher.rows.length === 0 ? (
                    <div className="py-6 text-center text-slate-500 border border-dashed border-slate-200 rounded-xl">
                      {lang === 'bn' ? 'এই সময়ে কোনো খরচ পাওয়া যায়নি' : 'No expenses recorded for this period'}
                    </div>
                  ) : (
                    <table className="w-full border-collapse border border-slate-200">
                      <thead>
                        <tr className="bg-slate-100 text-xs font-bold text-slate-800 border-b border-slate-200">
                          <th className="py-2 px-3 text-center w-16">{lang === 'bn' ? 'সিরিয়াল' : 'Serial'}</th>
                          <th className="py-2 px-3 text-left">{lang === 'bn' ? 'তারিখ' : 'Date'}</th>
                          <th className="py-2 px-3 text-left">{lang === 'bn' ? 'বিবরণ' : 'Description'}</th>
                          <th className="py-2 px-3 text-right">{lang === 'bn' ? 'টাকা' : 'Taka'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeSummaryVoucher.rows.map((row) => (
                          <tr key={row.serial}>
                            <td className="py-2 px-3 text-center font-bold text-slate-800 tabular-nums">{row.serial}</td>
                            <td className="py-2 px-3 text-slate-700 tabular-nums whitespace-nowrap">{row.dotDate}</td>
                            <td className="py-2 px-3">
                              <span className="font-semibold text-slate-900">{row.detail}</span>
                              {row.note && <div className="text-[11px] text-slate-500">{row.note}</div>}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-rose-700 tabular-nums">
                              {formatTableTaka(row.amount, lang)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {activeSummaryVoucher.closedNote && (
                    <div className="text-[11px] text-slate-600 italic">
                      {lang === 'bn' ? 'নোট:' : 'Note:'} {activeSummaryVoucher.closedNote}
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <div className="w-full sm:w-72 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                      <div className="flex justify-between text-sm font-extrabold text-rose-700">
                        <span>{lang === 'bn' ? 'সর্বমোট খরচ:' : 'Total Expense:'}</span>
                        <span className="tabular-nums">{formatMoney(activeSummaryVoucher.totalExpense)}</span>
                      </div>
                      <div className="flex justify-between text-xs font-bold text-emerald-700 border-t border-slate-200 pt-1.5">
                        <span>{lang === 'bn' ? 'বর্তমান ক্যাশ ব্যালেন্স:' : 'Current Cash Box:'}</span>
                        <span className="tabular-nums">{formatMoney(activeSummaryVoucher.cashBalance)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-center pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-400">
                    App Developed by SABUJ MAHMUD
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPrinterModalTarget('summary')}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'প্রিন্ট / প্রিন্টার সিলেক্ট' : 'Print / Select Printer'}</span>
                </button>
                <button
                  type="button"
                  onClick={downloadSummaryVoucherPng}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'ছবি ডাউনলোড (PNG)' : 'Download PNG'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Owner PIN Protection for Deleting Cashbox/Expense Entries */}
      <PinConfirmModal
        open={Boolean(deleteTarget)}
        expectedPin={store.ownerPin || ''}
        lang={lang}
        title={lang === 'bn' ? 'খরচ / ক্যাশ এন্ট্রি ডিলিট যাচাই' : 'Delete Cash Entry'}
        description={
          deleteTarget
            ? lang === 'bn'
              ? `"${deleteTarget.cleanCategory}" (${formatMoney(deleteTarget.amount)}) এন্ট্রিটি মুছতে মালিকের পুঁজি ও লাভ পিন কোড দিন।`
              : `Enter Owner PIN to delete "${deleteTarget.cleanCategory}" (${formatMoney(deleteTarget.amount)}).`
            : undefined
        }
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
      <PrinterSelectModal
        open={printerModalTarget !== null}
        onClose={() => setPrinterModalTarget(null)}
        getSourceElement={() =>
          printerModalTarget === 'summary' ? summaryPrintRef.current : singlePrintRef.current
        }
        title={
          printerModalTarget === 'summary'
            ? activeSummaryVoucher?.title || (lang === 'bn' ? 'খরচ সামারি ভাউচার' : 'Expense Summary')
            : voucherEntry
            ? `${lang === 'bn' ? 'খরচ ভাউচার' : 'Expense Voucher'} #${voucherEntry.serial}`
            : lang === 'bn'
            ? 'খরচ ভাউচার'
            : 'Expense Voucher'
        }
        defaultPaperSize={printerModalTarget === 'summary' ? 'a4' : '80mm'}
        lang={lang}
        onRenderPngBlob={() =>
          printerModalTarget === 'summary' ? buildSummaryVoucherPngBlob() : buildSingleVoucherPngBlob()
        }
        onToast={(msg) => onToast(msg)}
      />
    </div>
  );
};
