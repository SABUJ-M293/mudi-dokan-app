import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { KeyRound, Lock, PlusCircle, ShieldAlert, TrendingUp, Unlock } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CapitalLog,
  CashboxEntry,
  Customer,
  Language,
  OwnerFinance,
  Product,
  Sale,
  StoreConfig,
  Supplier,
} from '../types';
import { formatMoney, generateDocId, getTodayISO } from '../i18n';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

interface Props {
  store: StoreConfig;
  ownerFinance: OwnerFinance | null;
  capitalLogs: CapitalLog[];
  products: Product[];
  sales: Sale[];
  customers: Customer[];
  suppliers: Supplier[];
  cashbox: CashboxEntry[];
  lang: Language;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const OwnerCapitalView: React.FC<Props> = ({
  store,
  ownerFinance,
  capitalLogs,
  products,
  sales,
  customers,
  suppliers,
  cashbox,
  lang,
  onToast,
}) => {
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [capType, setCapType] = useState<'add' | 'withdraw'>('add');
  const [capAmount, setCapAmount] = useState('');
  const [capNote, setCapNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (bnToEnDigits(pinInput.trim()) === bnToEnDigits(store.ownerPin || '1234')) {
      setUnlocked(true);
      setPinInput('');
    } else {
      onToast(lang === 'bn' ? 'ভুল পিন কোড! (ডিফল্ট পিন: 1234)' : 'Incorrect PIN (Default: 1234)', 'error');
    }
  };

  if (!unlocked) {
    return (
      <div className="max-w-md mx-auto my-8 bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-5 shadow-xs">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
          <Lock className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">
            {lang === 'bn' ? 'মালিকের প্রাইভেট পুঁজি ও লাভ-ক্ষতি' : 'Owner-Only Capital & Profit/Loss'}
          </h2>
          <p className="text-xs text-slate-500">
            {lang === 'bn'
              ? 'দোকানের মোট পুঁজি, ক্রয় মূল্য এবং নিট লাভ-ক্ষতি শুধুমাত্র মালিকের দেখার জন্য। প্রবেশ করতে ৪-সংখ্যার পিন দিন (ডিফল্ট: 1234)।'
              : 'Enter the 4-digit Owner PIN to unlock confidential capital and profit/loss reports (default: 1234).'}
          </p>
        </div>
        <form onSubmit={handleUnlock} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="••••"
            className="w-full min-h-[46px] text-center tracking-widest text-lg font-bold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500/30"
          />
          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold flex items-center justify-center gap-2"
          >
            <KeyRound className="w-4 h-4" />
            <span>{lang === 'bn' ? 'আনলক করুন' : 'Unlock Owner Panel'}</span>
          </button>
        </form>
      </div>
    );
  }

  // Financial Calculations
  const initialCap = ownerFinance?.initialCapital || 0;
  const addedCap = ownerFinance?.addedCapital || 0;
  const withdrawnCap = ownerFinance?.withdrawnCapital || 0;
  const netInvestedCapital = initialCap + addedCap - withdrawnCap;

  const inventoryCostValue = products.reduce((a, p) => a + p.stock * p.purchasePrice, 0);
  const inventoryRetailValue = products.reduce((a, p) => a + p.stock * p.sellingPrice, 0);

  const totalRevenue = sales.reduce((a, s) => a + s.total, 0);
  const totalCOGS = sales.reduce(
    (a, s) => a + s.items.reduce((ia, item) => ia + item.purchasePrice * item.qty, 0),
    0
  );
  const grossProfit = totalRevenue - totalCOGS;
  const shopExpenses = cashbox.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount, 0);
  const netProfit = grossProfit - shopExpenses;

  const customerReceivable = customers.reduce((a, c) => a + c.due, 0);
  const supplierPayable = suppliers.reduce((a, s) => a + s.dueAmount, 0);
  const netBusinessEquity = inventoryCostValue + customerReceivable - supplierPayable;

  const handleCapitalLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFlexNumber(capAmount);
    if (amt <= 0 || saving) return;
    setSaving(true);
    const logId = generateDocId('cap');
    const ts = serverTimestamp();

    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', store.id, 'capitalLogs', logId), {
      ownerUid: store.ownerUid,
      date: getTodayISO(0),
      type: capType,
      amount: amt,
      note: capNote.trim(),
      createdAt: ts,
      updatedAt: ts,
    });

    const finRef = doc(db, 'stores', store.id, 'ownerFinance', 'summary');
    if (ownerFinance) {
      batch.update(finRef, {
        addedCapital: capType === 'add' ? addedCap + amt : addedCap,
        withdrawnCapital: capType === 'withdraw' ? withdrawnCap + amt : withdrawnCap,
        updatedAt: ts,
      });
    } else {
      batch.set(finRef, {
        ownerUid: store.ownerUid,
        initialCapital: capType === 'add' ? amt : 0,
        addedCapital: 0,
        withdrawnCapital: capType === 'withdraw' ? amt : 0,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    try {
      await batch.commit();
      setCapAmount('');
      setCapNote('');
      onToast(lang === 'bn' ? 'মালিকের পুঁজি আপডেট হয়েছে' : 'Owner capital updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/ownerFinance/summary`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-rose-900">
          <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
          <span className="text-xs font-semibold">
            {lang === 'bn'
              ? 'মালিকের গোপন হিসাব আনলক করা আছে। কাজ শেষে লক করে রাখুন।'
              : 'Confidential owner financial report unlocked.'}
          </span>
        </div>
        <button
          onClick={() => setUnlocked(false)}
          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-bold text-rose-700 flex items-center gap-1"
        >
          <Unlock className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'লক করুন' : 'Lock'}</span>
        </button>
      </div>

      {/* Profit & Capital Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট বিনিয়োগকৃত পুঁজি' : 'Net Invested Capital'}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">{formatMoney(netInvestedCapital)}</div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {lang === 'bn' ? 'শুরু' : 'Init'}: {formatMoney(initialCap)} + {formatMoney(addedCap)} - {formatMoney(withdrawnCap)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'বর্তমান স্টকের ক্রয় মূল্য' : 'Stock Asset (Cost)'}</div>
          <div className="mt-1.5 text-2xl font-bold text-indigo-700 tabular-nums">{formatMoney(inventoryCostValue)}</div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {lang === 'bn' ? 'বিক্রয় মূল্য' : 'Retail'}: {formatMoney(inventoryRetailValue)}
          </div>
        </div>

        <div className={`border rounded-2xl p-4 ${netProfit >= 0 ? 'bg-emerald-50/70 border-emerald-200' : 'bg-red-50/70 border-red-200'}`}>
          <div className="text-xs font-semibold text-slate-700 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'নিট লাভ / ক্ষতি' : 'Net Profit / Loss'}</span>
          </div>
          <div className={`mt-1.5 text-2xl font-bold tabular-nums ${netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {formatMoney(netProfit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-600 tabular-nums">
            {lang === 'bn' ? 'গ্রস লাভ' : 'Gross'}: {formatMoney(grossProfit)} - {lang === 'bn' ? 'খরচ' : 'Exp'}: {formatMoney(shopExpenses)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মালিকের নিট সম্পদ (Equity)' : 'Net Business Equity'}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">{formatMoney(netBusinessEquity)}</div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {lang === 'bn' ? 'স্টক + পাওনা - দেনা' : 'Stock + Due - Debt'}
          </div>
        </div>
      </div>

      {/* Add / Withdraw Capital + Capital History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleCapitalLogSubmit} className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <PlusCircle className="w-4 h-4 text-emerald-600" />
            <span>{lang === 'bn' ? 'পুঁজি যোগ বা উত্তোলন' : 'Add or Withdraw Capital'}</span>
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCapType('add')}
              className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                capType === 'add' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700'
              }`}
            >
              {lang === 'bn' ? '+ পুঁজি যোগ' : '+ Add Capital'}
            </button>
            <button
              type="button"
              onClick={() => setCapType('withdraw')}
              className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                capType === 'withdraw' ? 'bg-rose-600 border-rose-600 text-white' : 'border-slate-200 text-slate-700'
              }`}
            >
              {lang === 'bn' ? '- পুঁজি উত্তোলন' : '- Withdraw'}
            </button>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'টাকার পরিমাণ (৳) *' : 'Amount *'}</label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={capAmount}
              onChange={(e) => setCapAmount(sanitizeFlexDecimalInput(e.target.value))}
              placeholder={lang === 'bn' ? 'যেমন: ৫০০০ বা 5000' : '0'}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মন্তব্য' : 'Note'}</label>
            <input
              type="text"
              value={capNote}
              onChange={(e) => setCapNote(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold"
          >
            {lang === 'bn' ? 'সংরক্ষণ করুন' : 'Update Capital'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">{lang === 'bn' ? 'পুঁজি লেনদেনের ইতিহাস' : 'Capital History'}</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {capitalLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">{lang === 'bn' ? 'কোনো পুঁজি লগ নেই' : 'No capital logs'}</div>
            ) : (
              capitalLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 flex justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{log.note || (log.type === 'add' ? 'পুঁজি যোগ' : 'পুঁজি উত্তোলন')}</div>
                    <div className="text-slate-500 tabular-nums">{log.date}</div>
                  </div>
                  <div className={`text-sm font-bold tabular-nums ${log.type === 'add' ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {log.type === 'add' ? '+' : '-'}
                    {formatMoney(log.amount)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
