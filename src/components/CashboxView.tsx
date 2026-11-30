import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Download,
  FileText,
  Printer,
  Receipt,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { CashboxEntry, CustomerPayment, Language, Sale, StoreConfig } from '../types';
import { formatMoney, generateDocId, getTodayISO } from '../i18n';
import { PinConfirmModal } from './PinConfirmModal';
import { StoreMemoHeader } from './StoreMemoHeader';
import { formatMemoPhones, STORE_BRAND } from '../constants/storeBranding';
import { parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

interface Props {
  store: StoreConfig;
  cashbox: CashboxEntry[];
  sales: Sale[];
  payments: CustomerPayment[];
  lang: Language;
  onToast: (msg: string) => void;
}

type CashboxMode = 'expense' | 'capital_out' | 'in';
type ExpensePeriod = 'daily' | 'monthly';
type ParsedKind = 'daily_expense' | 'monthly_expense' | 'capital_out' | 'in';
type HistoryFilter = 'all' | ParsedKind;

interface ParsedEntry extends CashboxEntry {
  kind: ParsedKind;
  cleanCategory: string;
}

const DAILY_PREFIX = '[দৈনিক খরচ] ';
const MONTHLY_PREFIX = '[মাসিক খরচ] ';
const CAPITAL_PREFIX = '[মূলধন আউট] ';

const DAILY_PRESETS = ['বিদ্যুৎ বিল', 'পলিথিন / ব্যাগ', 'চা-নাস্তা আপ্যায়ন', 'ভ্যান / পরিবহন', 'মেরামত খরচ'];
const MONTHLY_PRESETS = ['দোকান ভাড়া', 'স্টাফ বেতন', 'বিদ্যুৎ বিল (মাসিক)', 'ইন্টারনেট / গ্যাস বিল', 'পৌর কর / লাইসেন্স'];
const CAPITAL_PRESETS = ['মালিকের ক্যাশ তোলা', 'পুঁজি উত্তোলন', 'ব্যাংকে জমা', 'জরুরি ক্যাশ আউট'];

function parseCashboxEntry(entry: CashboxEntry): ParsedEntry {
  const rawCat = (entry.category || '').trim();
  if (entry.type === 'in') {
    return {
      ...entry,
      kind: 'in',
      cleanCategory: rawCat || 'ক্যাশে জমা',
    };
  }
  if (rawCat.startsWith('[মাসিক খরচ]')) {
    return {
      ...entry,
      kind: 'monthly_expense',
      cleanCategory: rawCat.replace('[মাসিক খরচ]', '').trim() || 'মাসিক দোকান খরচ',
    };
  }
  if (rawCat.startsWith('[মূলধন আউট]') || rawCat.startsWith('[ক্যাশ আউট]')) {
    return {
      ...entry,
      kind: 'capital_out',
      cleanCategory: rawCat.replace(/^\[(মূলধন আউট|ক্যাশ আউট)\]\s*/, '').trim() || 'ক্যাশ / মূলধন আউট',
    };
  }
  if (rawCat.startsWith('[দৈনিক খরচ]')) {
    return {
      ...entry,
      kind: 'daily_expense',
      cleanCategory: rawCat.replace('[দৈনিক খরচ]', '').trim() || 'দৈনিক দোকান খরচ',
    };
  }
  if (rawCat.includes('মূলধন') || rawCat.includes('ক্যাশ আউট') || rawCat.includes('উত্তোলন')) {
    return {
      ...entry,
      kind: 'capital_out',
      cleanCategory: rawCat,
    };
  }
  return {
    ...entry,
    kind: 'daily_expense',
    cleanCategory: rawCat || 'দোকান খরচ',
  };
}

function getKindLabel(kind: ParsedKind, lang: Language): string {
  if (kind === 'daily_expense') return lang === 'bn' ? 'দৈনিক দোকান খরচ' : 'Daily Expense';
  if (kind === 'monthly_expense') return lang === 'bn' ? 'মাসিক দোকান খরচ' : 'Monthly Expense';
  if (kind === 'capital_out') return lang === 'bn' ? 'ক্যাশ / মূলধন আউট' : 'Cash / Capital Out';
  return lang === 'bn' ? 'ক্যাশে জমা' : 'Cash In';
}

function getKindBadgeClass(kind: ParsedKind): string {
  if (kind === 'daily_expense') return 'bg-orange-100 text-orange-800 border-orange-200';
  if (kind === 'monthly_expense') return 'bg-rose-100 text-rose-800 border-rose-200';
  if (kind === 'capital_out') return 'bg-purple-100 text-purple-800 border-purple-200';
  return 'bg-emerald-100 text-emerald-800 border-emerald-200';
}

function formatMonthTitle(ym: string, lang: Language): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', { month: 'long', year: 'numeric' });
}

async function renderCashVoucherCanvas(
  opts: {
    title: string;
    subtitle: string;
    store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>;
    lang: Language;
    rows: { serial: number; date: string; kindLabel: string; detail: string; amount: number; isOut: boolean }[];
    totals: { label: string; value: string; color?: string }[];
  }
): Promise<Blob | null> {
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

  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(32, y, width - 64, 36);
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(opts.lang === 'bn' ? 'নং' : '#', 42, y + 23);
  ctx.fillText(opts.lang === 'bn' ? 'তারিখ' : 'Date', 86, y + 23);
  ctx.fillText(opts.lang === 'bn' ? 'ধরন ও বিবরণ' : 'Category & Details', 200, y + 23);
  ctx.textAlign = 'right';
  ctx.fillText(opts.lang === 'bn' ? 'টাকা' : 'Amount', width - 42, y + 23);
  y += 52;

  opts.rows.forEach((r) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
    ctx.fillText(`${r.serial}.`, 42, y);
    ctx.font = '14px "Hind Siliguri", sans-serif';
    ctx.fillText(r.date, 86, y);
    const desc = `${r.kindLabel} — ${r.detail}`;
    const shortDesc = desc.length > 44 ? desc.slice(0, 43) + '…' : desc;
    ctx.fillStyle = '#0F172A';
    ctx.fillText(shortDesc, 200, y);

    ctx.textAlign = 'right';
    ctx.font = 'bold 14px "Hind Siliguri", sans-serif';
    ctx.fillStyle = r.isOut ? '#DC2626' : '#059669';
    ctx.fillText(`${r.isOut ? '-' : '+'}${formatMoney(r.amount)}`, width - 42, y);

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
    ctx.fillText(t.value, width - 42, y);
    y += 30;
  });

  y += 12;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = '12px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('App Developed by SABUJ MAHMUD', width / 2, y);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

export const CashboxView: React.FC<Props> = ({ store, cashbox, sales, payments, lang, onToast }) => {
  const [mode, setMode] = useState<CashboxMode>('expense');
  const [expensePeriod, setExpensePeriod] = useState<ExpensePeriod>('daily');
  const [category, setCategory] = useState('বিদ্যুৎ বিল');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(getTodayISO(0));
  const [saving, setSaving] = useState(false);

  const [selectedMonth, setSelectedMonth] = useState(getTodayISO(0).slice(0, 7));
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');

  const [voucherEntry, setVoucherEntry] = useState<{ parsed: ParsedEntry; serial: number } | null>(null);
  const [showMonthlyVoucher, setShowMonthlyVoucher] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ParsedEntry | null>(null);

  const parsedEntries = useMemo(() => {
    const chrono = [...cashbox]
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
      .map(parseCashboxEntry);
    return chrono;
  }, [cashbox]);

  const salesCash = sales.reduce((a, s) => a + s.paid, 0);
  const dueCollections = payments.reduce((a, p) => a + p.amount, 0);
  const manualIn = parsedEntries.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount, 0);
  const manualOut = parsedEntries.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount, 0);
  const currentBalance = salesCash + dueCollections + manualIn - manualOut;

  const monthEntries = useMemo(
    () => parsedEntries.filter((e) => e.date.startsWith(selectedMonth)),
    [parsedEntries, selectedMonth]
  );

  const dailyExpenseTotal = parsedEntries
    .filter((e) => e.kind === 'daily_expense')
    .reduce((a, e) => a + e.amount, 0);
  const monthlyExpenseTotal = parsedEntries
    .filter((e) => e.kind === 'monthly_expense')
    .reduce((a, e) => a + e.amount, 0);
  const capitalOutTotal = parsedEntries
    .filter((e) => e.kind === 'capital_out')
    .reduce((a, e) => a + e.amount, 0);

  const monthDailyTotal = monthEntries
    .filter((e) => e.kind === 'daily_expense')
    .reduce((a, e) => a + e.amount, 0);
  const monthMonthlyTotal = monthEntries
    .filter((e) => e.kind === 'monthly_expense')
    .reduce((a, e) => a + e.amount, 0);
  const monthCapitalOutTotal = monthEntries
    .filter((e) => e.kind === 'capital_out')
    .reduce((a, e) => a + e.amount, 0);
  const monthCashInTotal = monthEntries
    .filter((e) => e.kind === 'in')
    .reduce((a, e) => a + e.amount, 0);
  const monthTotalOut = monthDailyTotal + monthMonthlyTotal + monthCapitalOutTotal;

  const displayedEntries = useMemo(() => {
    const base = showAllMonths ? parsedEntries : monthEntries;
    const filtered = historyFilter === 'all' ? base : base.filter((e) => e.kind === historyFilter);
    // Assign chronological serials 1, 2, 3... then show latest or chronological cleanly
    return filtered.map((entry, idx) => ({
      entry,
      serial: idx + 1,
    }));
  }, [parsedEntries, monthEntries, showAllMonths, historyFilter]);

  const switchMode = (nextMode: CashboxMode) => {
    setMode(nextMode);
    if (nextMode === 'expense') {
      setCategory(expensePeriod === 'daily' ? DAILY_PRESETS[0] : MONTHLY_PRESETS[0]);
    } else if (nextMode === 'capital_out') {
      setCategory(CAPITAL_PRESETS[0]);
    } else {
      setCategory(lang === 'bn' ? 'হাতে নগদ / জমা' : 'Cash In');
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFlexNumber(amount);
    if (amt <= 0 || saving) return;

    const cleanInput = category.trim();
    let storedType: 'in' | 'out' = 'out';
    let storedCategory = '';

    if (mode === 'in') {
      storedType = 'in';
      storedCategory = (cleanInput || 'হাতে নগদ জমা').slice(0, 60);
    } else if (mode === 'capital_out') {
      storedType = 'out';
      storedCategory = `${CAPITAL_PREFIX}${cleanInput || 'ক্যাশ / মূলধন আউট'}`.slice(0, 60);
    } else {
      storedType = 'out';
      const prefix = expensePeriod === 'monthly' ? MONTHLY_PREFIX : DAILY_PREFIX;
      storedCategory = `${prefix}${cleanInput || (expensePeriod === 'monthly' ? 'মাসিক দোকান খরচ' : 'দৈনিক দোকান খরচ')}`.slice(0, 60);
    }

    setSaving(true);
    const id = generateDocId('cb');
    const ts = serverTimestamp();
    try {
      await setDoc(doc(db, 'stores', store.id, 'cashbox', id), {
        ownerUid: store.ownerUid,
        date,
        type: storedType,
        category: storedCategory,
        amount: amt,
        note: note.trim().slice(0, 240),
        authorizedEmails: store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail],
        createdAt: ts,
        updatedAt: ts,
      });
      setAmount('');
      setNote('');
      if (date.slice(0, 7) !== selectedMonth) {
        setSelectedMonth(date.slice(0, 7));
      }
      onToast(lang === 'bn' ? 'ক্যাশ বক্স এন্ট্রি সংরক্ষিত হয়েছে' : 'Cashbox entry saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/cashbox/${id}`);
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

  const downloadSingleVoucherPng = async () => {
    if (!voucherEntry) return;
    const { parsed, serial } = voucherEntry;
    const blob = await renderCashVoucherCanvas({
      title: lang === 'bn' ? 'দোকান খরচ ও ক্যাশ-আউট ভাউচার' : 'Expense & Cash-Out Voucher',
      subtitle: `${lang === 'bn' ? 'সিরিয়াল নং' : 'Serial'}: ${serial}. · ${lang === 'bn' ? 'তারিখ' : 'Date'}: ${parsed.date}`,
      store,
      lang,
      rows: [
        {
          serial,
          date: parsed.date,
          kindLabel: getKindLabel(parsed.kind, lang),
          detail: parsed.note ? `${parsed.cleanCategory} (${parsed.note})` : parsed.cleanCategory,
          amount: parsed.amount,
          isOut: parsed.type === 'out',
        },
      ],
      totals: [
        {
          label: lang === 'bn' ? 'মোট পরিমাণ' : 'Total Amount',
          value: formatMoney(parsed.amount),
          color: parsed.type === 'out' ? '#DC2626' : '#059669',
        },
      ],
    });
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cash-voucher-${serial}-${parsed.date}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'খরচের ভাউচার ছবি ডাউনলোড হয়েছে' : 'Expense voucher PNG downloaded');
  };

  const monthlyOutEntries = useMemo(
    () => monthEntries.filter((e) => e.type === 'out'),
    [monthEntries]
  );

  const downloadMonthlyVoucherPng = async () => {
    const blob = await renderCashVoucherCanvas({
      title: lang === 'bn' ? 'মাস ক্লোজ ও মাসিক খরচের ভাউচার' : 'Monthly Closing Expense Voucher',
      subtitle: `${lang === 'bn' ? 'মাস' : 'Month'}: ${formatMonthTitle(selectedMonth, lang)} (${selectedMonth})`,
      store,
      lang,
      rows: monthlyOutEntries.map((e, i) => ({
        serial: i + 1,
        date: e.date,
        kindLabel: getKindLabel(e.kind, lang),
        detail: e.note ? `${e.cleanCategory} (${e.note})` : e.cleanCategory,
        amount: e.amount,
        isOut: true,
      })),
      totals: [
        { label: lang === 'bn' ? 'দৈনিক দোকান খরচ মোট' : 'Daily Shop Expense', value: formatMoney(monthDailyTotal), color: '#C2410C' },
        { label: lang === 'bn' ? 'মাসিক দোকান খরচ মোট' : 'Monthly Shop Expense', value: formatMoney(monthMonthlyTotal), color: '#BE123C' },
        { label: lang === 'bn' ? 'ক্যাশ / মূলধন আউট মোট' : 'Cash / Capital Out', value: formatMoney(monthCapitalOutTotal), color: '#7E22CE' },
        { label: lang === 'bn' ? 'সর্বমোট মাসিক খরচ ও আউট' : 'Total Outflow', value: formatMoney(monthTotalOut), color: '#DC2626' },
        { label: lang === 'bn' ? 'বর্তমান ক্যাশ ব্যালেন্স' : 'Current Cash Balance', value: formatMoney(currentBalance), color: '#059669' },
      ],
    });
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monthly-closing-voucher-${selectedMonth}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'মাসিক ক্লোজিং ভাউচার ছবি ডাউনলোড হয়েছে' : 'Monthly closing voucher PNG downloaded');
  };

  const activePresets =
    mode === 'capital_out' ? CAPITAL_PRESETS : expensePeriod === 'monthly' ? MONTHLY_PRESETS : DAILY_PRESETS;

  return (
    <div className="space-y-6">
      {/* Live Cashbox Summary Breakdown */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-semibold opacity-90 flex items-center gap-1.5">
            <Wallet className="w-4 h-4" />
            <span>{lang === 'bn' ? 'বর্তমান ক্যাশ বক্স' : 'Current Cash Box'}</span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{formatMoney(currentBalance)}</div>
          <div className="mt-1 text-[11px] opacity-90 tabular-nums">
            {lang === 'bn' ? 'মোট নগদ + আদায়' : 'Sales + Due In'}: {formatMoney(salesCash + dueCollections + manualIn)}
          </div>
        </div>
        <div className="bg-white border border-orange-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-orange-700">{lang === 'bn' ? 'দৈনিক দোকান খরচ' : 'Daily Shop Expense'}</div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">{formatMoney(dailyExpenseTotal)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {lang === 'bn' ? 'এই মাস' : 'This month'}: {formatMoney(monthDailyTotal)}
          </div>
        </div>
        <div className="bg-white border border-rose-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-rose-700">{lang === 'bn' ? 'মাসিক দোকান খরচ' : 'Monthly Shop Expense'}</div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">{formatMoney(monthlyExpenseTotal)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {lang === 'bn' ? 'এই মাস' : 'This month'}: {formatMoney(monthMonthlyTotal)}
          </div>
        </div>
        <div className="bg-white border border-purple-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-purple-700">{lang === 'bn' ? 'ক্যাশ / মূলধন আউট' : 'Cash / Capital Out'}</div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">{formatMoney(capitalOutTotal)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {lang === 'bn' ? 'এই মাস' : 'This month'}: {formatMoney(monthCapitalOutTotal)}
          </div>
        </div>
      </div>

      {/* Add Entry Form + Serial-Numbered History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAddEntry} className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">
            {lang === 'bn' ? 'নতুন খরচ / ক্যাশ আউট / জমা এন্ট্রি' : 'New Expense / Cash Out / In Entry'}
          </h3>

          {/* 3-Way Mode Selector */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => switchMode('expense')}
              className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                mode === 'expense' ? 'bg-orange-600 border-orange-600 text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'দোকান খরচ' : 'Shop Exp.'}</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('capital_out')}
              className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                mode === 'capital_out' ? 'bg-purple-700 border-purple-700 text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'মূলধন আউট' : 'Capital Out'}</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('in')}
              className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                mode === 'in' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'ক্যাশে জমা' : 'Cash In'}</span>
            </button>
          </div>

          {/* Daily vs Monthly Accounting Toggle for Shop Expenses */}
          {mode === 'expense' && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2">
              <div className="text-[11px] font-bold text-slate-600">
                {lang === 'bn' ? 'দোকান খরচের হিসাবের ধরন নির্বাচন করুন:' : 'Expense Accounting Period:'}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setExpensePeriod('daily');
                    if (MONTHLY_PRESETS.includes(category)) setCategory(DAILY_PRESETS[0]);
                  }}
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
                  onClick={() => {
                    setExpensePeriod('monthly');
                    if (DAILY_PRESETS.includes(category)) setCategory(MONTHLY_PRESETS[0]);
                  }}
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

          {/* Quick Category Chips */}
          {mode !== 'in' && (
            <div className="flex flex-wrap gap-1.5">
              {activePresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCategory(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    category === preset
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'টাকা (৳) *' : 'Amount *'}</label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(sanitizeFlexDecimalInput(e.target.value))}
                placeholder={lang === 'bn' ? 'যেমন: ৫০০ বা 500' : '0'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'তারিখ' : 'Date'}</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'খাত / খরচের বিবরণ *' : 'Category / Description *'}</label>
            <input
              type="text"
              required
              maxLength={42}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={lang === 'bn' ? 'খরচ বা লেনদেনের নাম লিখুন...' : 'Enter expense title...'}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'বিস্তারিত নোট (ঐচ্ছিক)' : 'Note (Optional)'}</label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={lang === 'bn' ? 'যেমন: রশিদ নং, কার হাতে দেওয়া হলো...' : 'e.g. Receipt no, details...'}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold"
          >
            {saving ? '...' : lang === 'bn' ? 'হিসাবে যোগ করুন' : 'Save Cash Entry'}
          </button>
        </form>

        {/* Right: History with Serial No, Date, Description, Voucher & Monthly Closing */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {lang === 'bn' ? 'খরচ ও ক্যাশ বক্স লেনদেন খাতা' : 'Expenses & Cashbox Ledger'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {lang === 'bn'
                    ? 'সিরিয়াল ও তারিখ অনুযায়ী খরচ ও ক্যাশ আউটের ভাউচার প্রিন্ট বা ডাউনলোড করুন'
                    : 'Print or download individual or monthly closing vouchers'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMonthlyVoucher(true)}
                className="min-h-[38px] px-3.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
              >
                <FileText className="w-4 h-4" />
                <span>{lang === 'bn' ? 'মাস ক্লোজ / মাসিক খরচের ভাউচার' : 'Monthly Closing Voucher'}</span>
              </button>
            </div>

            {/* Month Picker + All Dates Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => {
                      setSelectedMonth(e.target.value);
                      setShowAllMonths(false);
                    }}
                    className="bg-transparent text-xs font-bold text-slate-800 tabular-nums focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllMonths((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                    showAllMonths
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {lang === 'bn' ? 'সব মাস দেখুন' : 'All Months'}
                </button>
              </div>

              <div className="text-xs font-bold text-rose-700 tabular-nums">
                {lang === 'bn' ? 'এই মাসের মোট খরচ/আউট:' : 'Month Outflow:'} {formatMoney(monthTotalOut)}
              </div>
            </div>

            {/* Type Filter Chips */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', lang === 'bn' ? 'সকল' : 'All'],
                  ['daily_expense', lang === 'bn' ? 'দৈনিক খরচ' : 'Daily Exp.'],
                  ['monthly_expense', lang === 'bn' ? 'মাসিক খরচ' : 'Monthly Exp.'],
                  ['capital_out', lang === 'bn' ? 'মূলধন/ক্যাশ আউট' : 'Capital Out'],
                  ['in', lang === 'bn' ? 'ক্যাশে জমা' : 'Cash In'],
                ] as const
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
          </div>

          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {displayedEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {lang === 'bn' ? 'নির্বাচিত সময়ে কোনো লেনদেন নেই' : 'No entries found for this period'}
              </div>
            ) : (
              displayedEntries.map(({ entry, serial }) => (
                <div key={entry.id} className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-800 tabular-nums shrink-0 mt-0.5">
                      {serial}.
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${getKindBadgeClass(entry.kind)}`}>
                          {getKindLabel(entry.kind, lang)}
                        </span>
                        <span className="text-sm font-bold text-slate-900 truncate">{entry.cleanCategory}</span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {entry.date}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-sm font-bold tabular-nums ${entry.type === 'in' ? 'text-emerald-700' : 'text-red-600'}`}>
                      {entry.type === 'in' ? '+' : '-'}
                      {formatMoney(entry.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setVoucherEntry({ parsed: entry, serial })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1"
                      title={lang === 'bn' ? 'ভাউচার দেখুন' : 'View Voucher'}
                    >
                      <Receipt className="w-3.5 h-3.5 text-rose-600" />
                      <span className="hidden sm:inline">{lang === 'bn' ? 'ভাউচার' : 'Voucher'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(entry)}
                      className="text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50"
                      title={lang === 'bn' ? 'পিন দিয়ে ডিলিট' : 'Delete with PIN'}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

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
              <div id="voucher-print-area" className="border border-slate-200 rounded-xl overflow-hidden text-xs text-slate-900">
                <div className={`h-2 ${voucherEntry.parsed.type === 'out' ? 'bg-rose-700' : 'bg-emerald-600'}`} />
                <div className="p-4 space-y-3">
                  <StoreMemoHeader
                    store={store}
                    lang={lang}
                    accentTone={voucherEntry.parsed.type === 'out' ? 'red' : 'emerald'}
                    compact
                    memoLabel={`${getKindLabel(voucherEntry.parsed.kind, lang)} ${lang === 'bn' ? 'ভাউচার' : 'Voucher'}`}
                  />
                  <div className="flex justify-between text-[11px]">
                    <span>
                      <strong className="text-slate-700">{lang === 'bn' ? 'সিরিয়াল নং' : 'Serial No'}:</strong>{' '}
                      <span className="font-mono font-bold">{voucherEntry.serial}.</span>
                    </span>
                    <span className="tabular-nums">
                      <strong className="text-slate-700">{lang === 'bn' ? 'তারিখ' : 'Date'}:</strong> {voucherEntry.parsed.date}
                    </span>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'খাত / বিবরণ' : 'Category'}</div>
                        <div className="text-sm font-bold text-slate-900">{voucherEntry.parsed.cleanCategory}</div>
                        {voucherEntry.parsed.note && (
                          <div className="text-xs text-slate-600 mt-0.5">{voucherEntry.parsed.note}</div>
                        )}
                      </div>
                      <div className={`text-base font-extrabold tabular-nums ${voucherEntry.parsed.type === 'out' ? 'text-red-600' : 'text-emerald-700'}`}>
                        {formatMoney(voucherEntry.parsed.amount)}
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
                  onClick={() => window.print()}
                  className="min-h-[42px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'প্রিন্ট / PDF' : 'Print / PDF'}</span>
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

      {/* Monthly Closing Expense & Cash-Out Summary Voucher Modal */}
      {showMonthlyVoucher && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowMonthlyVoucher(false)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-rose-50">
              <div>
                <h3 className="text-sm font-bold text-rose-950">
                  {lang === 'bn' ? 'মাস ক্লোজ ও মাসিক খরচের ভাউচার' : 'Monthly Closing Expense Voucher'}
                </h3>
                <p className="text-[11px] text-rose-700 font-semibold">
                  {formatMonthTitle(selectedMonth, lang)} ({selectedMonth})
                </p>
              </div>
              <button onClick={() => setShowMonthlyVoucher(false)} className="w-8 h-8 rounded-lg hover:bg-rose-100 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              <div id="voucher-print-area" className="border border-slate-200 rounded-xl overflow-hidden text-xs text-slate-900 bg-white">
                <div className="h-2 bg-rose-800" />
                <div className="p-4 sm:p-5 space-y-4">
                  <StoreMemoHeader
                    store={store}
                    lang={lang}
                    accentTone="red"
                    memoLabel={`${lang === 'bn' ? 'মাস ক্লোজ ভাউচার' : 'MONTHLY CLOSING'} · ${formatMonthTitle(selectedMonth, lang)}`}
                  />

                  {/* Category Totals Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-orange-50 border border-orange-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-semibold text-orange-800">{lang === 'bn' ? 'দৈনিক খরচ মোট' : 'Daily Exp.'}</div>
                      <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatMoney(monthDailyTotal)}</div>
                    </div>
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-semibold text-rose-800">{lang === 'bn' ? 'মাসিক খরচ মোট' : 'Monthly Exp.'}</div>
                      <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatMoney(monthMonthlyTotal)}</div>
                    </div>
                    <div className="bg-purple-50 border border-purple-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-semibold text-purple-800">{lang === 'bn' ? 'মূলধন/ক্যাশ আউট' : 'Capital Out'}</div>
                      <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatMoney(monthCapitalOutTotal)}</div>
                    </div>
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-semibold text-emerald-800">{lang === 'bn' ? 'মাসিক ক্যাশে জমা' : 'Cash In'}</div>
                      <div className="text-sm font-bold text-emerald-800 tabular-nums mt-0.5">{formatMoney(monthCashInTotal)}</div>
                    </div>
                  </div>

                  {/* Chronological Serial-Numbered Expense Table */}
                  {monthlyOutEntries.length === 0 ? (
                    <div className="py-6 text-center text-slate-500">
                      {lang === 'bn' ? 'এই মাসে কোনো খরচ বা ক্যাশ-আউট এন্ট্রি নেই।' : 'No expense entries in this month.'}
                    </div>
                  ) : (
                    <table className="w-full border-collapse border-t border-b border-slate-200">
                      <thead>
                        <tr className="bg-slate-50 text-[11px] font-bold text-slate-700 border-b border-slate-200">
                          <th className="py-2 px-2 text-left">{lang === 'bn' ? 'ক্রমিক' : 'SL'}</th>
                          <th className="py-2 px-2 text-left">{lang === 'bn' ? 'তারিখ' : 'Date'}</th>
                          <th className="py-2 px-2 text-left">{lang === 'bn' ? 'ধরন ও বিবরণ' : 'Category & Description'}</th>
                          <th className="py-2 px-2 text-right">{lang === 'bn' ? 'টাকা' : 'Amount'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {monthlyOutEntries.map((entry, idx) => (
                          <tr key={entry.id}>
                            <td className="py-2 px-2 font-bold text-slate-800 tabular-nums">{idx + 1}.</td>
                            <td className="py-2 px-2 text-slate-600 tabular-nums whitespace-nowrap">{entry.date}</td>
                            <td className="py-2 px-2">
                              <span className="font-semibold text-slate-900">{entry.cleanCategory}</span>
                              <span className="text-[10px] text-slate-500 ml-1.5">({getKindLabel(entry.kind, lang)})</span>
                              {entry.note && <div className="text-[11px] text-slate-500">{entry.note}</div>}
                            </td>
                            <td className="py-2 px-2 text-right font-bold text-red-600 tabular-nums">{formatMoney(entry.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {/* Bottom Right Grand Closing Box */}
                  <div className="flex justify-end pt-2">
                    <div className="w-full sm:w-72 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                      <div className="flex justify-between text-slate-700">
                        <span>{lang === 'bn' ? 'দৈনিক + মাসিক খরচ:' : 'Shop Expenses:'}</span>
                        <span className="font-bold tabular-nums">{formatMoney(monthDailyTotal + monthMonthlyTotal)}</span>
                      </div>
                      <div className="flex justify-between text-purple-800">
                        <span>{lang === 'bn' ? 'মূলধন / ক্যাশ আউট:' : 'Capital Out:'}</span>
                        <span className="font-bold tabular-nums">{formatMoney(monthCapitalOutTotal)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-extrabold text-red-700 border-t border-slate-200 pt-1.5">
                        <span>{lang === 'bn' ? 'সর্বমোট মাসিক আউট:' : 'Total Monthly Out:'}</span>
                        <span className="tabular-nums">{formatMoney(monthTotalOut)}</span>
                      </div>
                      <div className="flex justify-between text-xs font-bold text-emerald-700">
                        <span>{lang === 'bn' ? 'বর্তমান ক্যাশ ব্যালেন্স:' : 'Current Cash Box:'}</span>
                        <span className="tabular-nums">{formatMoney(currentBalance)}</span>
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
                  onClick={() => window.print()}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'মাসিক ভাউচার প্রিন্ট / PDF' : 'Print / Save PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={downloadMonthlyVoucherPng}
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
        expectedPin={store.ownerPin || '1234'}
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
    </div>
  );
};
