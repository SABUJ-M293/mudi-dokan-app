import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ArrowDownLeft, ArrowUpRight, Trash2, Wallet } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { CashboxEntry, CustomerPayment, Language, Sale, StoreConfig } from '../types';
import { formatMoney, generateDocId, getTodayISO } from '../i18n';

interface Props {
  store: StoreConfig;
  cashbox: CashboxEntry[];
  sales: Sale[];
  payments: CustomerPayment[];
  lang: Language;
  onToast: (msg: string) => void;
}

export const CashboxView: React.FC<Props> = ({ store, cashbox, sales, payments, lang, onToast }) => {
  const [entryType, setEntryType] = useState<'in' | 'out'>('out');
  const [category, setCategory] = useState('দোকান খরচ');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(getTodayISO(0));
  const [saving, setSaving] = useState(false);

  const salesCash = sales.reduce((a, s) => a + s.paid, 0);
  const dueCollections = payments.reduce((a, p) => a + p.amount, 0);
  const manualIn = cashbox.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount, 0);
  const manualOut = cashbox.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount, 0);
  const currentBalance = salesCash + dueCollections + manualIn - manualOut;

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amount) || 0;
    if (amt <= 0 || saving) return;
    setSaving(true);
    const id = generateDocId('cb');
    const ts = serverTimestamp();
    try {
      await setDoc(doc(db, 'stores', store.id, 'cashbox', id), {
        ownerUid: store.ownerUid,
        date,
        type: entryType,
        category: category.trim() || (entryType === 'in' ? 'ক্যাশে জমা' : 'খরচ'),
        amount: amt,
        note: note.trim(),
        authorizedEmails: store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail],
        createdAt: ts,
        updatedAt: ts,
      });
      setAmount('');
      setNote('');
      onToast(lang === 'bn' ? 'ক্যাশ বক্স এন্ট্রি সংরক্ষিত হয়েছে' : 'Cashbox entry saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/cashbox/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'stores', store.id, 'cashbox', id));
      onToast(lang === 'bn' ? 'এন্ট্রি মুছে ফেলা হয়েছে' : 'Entry deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/cashbox/${id}`);
    }
  };

  const sorted = [...cashbox].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="space-y-6">
      {/* Live Cashbox Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5">
          <div className="text-xs font-semibold opacity-90 flex items-center gap-1.5">
            <Wallet className="w-4 h-4" />
            <span>{lang === 'bn' ? 'বর্তমান ক্যাশ বক্স' : 'Current Cash Box'}</span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{formatMoney(currentBalance)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'নগদ বিক্রি + বাকি আদায়' : 'Sales + Collections'}</div>
          <div className="mt-1.5 text-xl font-bold text-emerald-700 tabular-nums">{formatMoney(salesCash + dueCollections)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'হাতে/অতিরিক্ত জমা (In)' : 'Manual Cash In'}</div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">{formatMoney(manualIn)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট খরচ / আউট (Out)' : 'Cash Out / Expenses'}</div>
          <div className="mt-1.5 text-xl font-bold text-red-600 tabular-nums">{formatMoney(manualOut)}</div>
        </div>
      </div>

      {/* Add Cash In / Cash Out Form + History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAddEntry} className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">
            {lang === 'bn' ? 'ক্যাশ বক্স এন্ট্রি (জমা / খরচ)' : 'New Cash Box Entry'}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setEntryType('in');
                setCategory(lang === 'bn' ? 'হাতে নগদ / জমা' : 'Cash In');
              }}
              className={`min-h-[42px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                entryType === 'in' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>{lang === 'bn' ? 'ক্যাশে জমা (In)' : 'Cash In'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('out');
                setCategory(lang === 'bn' ? 'দোকান খরচ' : 'Shop Expense');
              }}
              className={`min-h-[42px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                entryType === 'out' ? 'bg-red-600 border-red-600 text-white' : 'border-slate-200 text-slate-700'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>{lang === 'bn' ? 'খরচ / আউট (Out)' : 'Cash Out'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'টাকা (৳) *' : 'Amount *'}</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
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
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'খাত / বিবরণ' : 'Category'}</label>
            <input
              type="text"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Note'}</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={lang === 'bn' ? 'যেমন: বিদ্যুৎ বিল / পলিথিন ক্রয়...' : 'e.g. Electricity bill...'}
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

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">{lang === 'bn' ? 'ক্যাশ বক্স লেনদেন ইতিহাস' : 'Cash Box History'}</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {sorted.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">{lang === 'bn' ? 'কোনো ক্যাশ এন্ট্রি নেই' : 'No cash entries yet'}</div>
            ) : (
              sorted.map((entry) => (
                <div key={entry.id} className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{entry.category}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {entry.date}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-sm font-bold tabular-nums ${entry.type === 'in' ? 'text-emerald-700' : 'text-red-600'}`}>
                      {entry.type === 'in' ? '+' : '-'}
                      {formatMoney(entry.amount)}
                    </span>
                    <button onClick={() => handleDelete(entry.id)} className="text-slate-400 hover:text-red-600 p-1">
                      <Trash2 className="w-4 h-4" />
                    </button>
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
