import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Language, Purchase, StoreConfig, Supplier } from '../types';
import { formatMoney, generateDocId, getTodayISO } from '../i18n';

interface Props {
  store: StoreConfig;
  suppliers: Supplier[];
  purchases: Purchase[];
  lang: Language;
  onToast: (msg: string) => void;
}

export const PurchasesView: React.FC<Props> = ({ store, suppliers, purchases, lang, onToast }) => {
  const [subTab, setSubTab] = useState<'suppliers' | 'history'>('suppliers');
  const [showModal, setShowModal] = useState(false);
  const [payingSupplier, setPayingSupplier] = useState<Supplier | null>(null);
  const [payAmt, setPayAmt] = useState('');

  const [sName, setSName] = useState('');
  const [sCompany, setSCompany] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sItems, setSItems] = useState('');
  const [sTotal, setSTotal] = useState('');
  const [sPaid, setSPaid] = useState('');

  const totalSupplierDue = suppliers.reduce((a, s) => a + s.dueAmount, 0);
  const totalPurchased = purchases.reduce((a, p) => a + p.totalAmount, 0);

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const tot = parseFloat(sTotal) || 0;
    const paid = Math.min(tot, parseFloat(sPaid) || 0);
    const due = Math.max(0, tot - paid);
    const ts = serverTimestamp();
    const batch = writeBatch(db);

    const mgrEmails = Array.from(new Set([store.ownerEmail, ...(store.managerEmails || [])])).slice(0, 10);
    const existingSup = suppliers.find(
      (s) => s.name.toLowerCase() === sName.trim().toLowerCase() || s.phone === sPhone.trim()
    );
    const supId = existingSup ? existingSup.id : generateDocId('sup');
    if (existingSup) {
      batch.update(doc(db, 'stores', store.id, 'suppliers', supId), {
        totalAmount: existingSup.totalAmount + tot,
        paidAmount: existingSup.paidAmount + paid,
        dueAmount: existingSup.dueAmount + due,
        updatedAt: ts,
      });
    } else {
      batch.set(doc(db, 'stores', store.id, 'suppliers', supId), {
        ownerUid: store.ownerUid,
        name: sName.trim(),
        company: sCompany.trim(),
        phone: sPhone.trim(),
        totalAmount: tot,
        paidAmount: paid,
        dueAmount: due,
        managerEmails: mgrEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    const purId = generateDocId('pur');
    batch.set(doc(db, 'stores', store.id, 'purchases', purId), {
      ownerUid: store.ownerUid,
      date: getTodayISO(0),
      supplierId: supId,
      supplierName: sName.trim(),
      company: sCompany.trim(),
      phone: sPhone.trim(),
      items: sItems.trim(),
      totalAmount: tot,
      paidAmount: paid,
      dueAmount: due,
      managerEmails: mgrEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    try {
      await batch.commit();
      setShowModal(false);
      setSName('');
      setSCompany('');
      setSPhone('');
      setSItems('');
      setSTotal('');
      setSPaid('');
      onToast(lang === 'bn' ? 'ক্রয় হিসাব সংরক্ষিত হয়েছে' : 'Purchase recorded');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/purchases/${purId}`);
    }
  };

  const handlePaySupplierDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSupplier) return;
    const amt = Math.min(payingSupplier.dueAmount, parseFloat(payAmt) || 0);
    if (amt <= 0) return;

    const ts = serverTimestamp();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id, 'suppliers', payingSupplier.id), {
      paidAmount: payingSupplier.paidAmount + amt,
      dueAmount: Math.max(0, payingSupplier.dueAmount - amt),
      updatedAt: ts,
    });
    try {
      await batch.commit();
      setPayingSupplier(null);
      setPayAmt('');
      onToast(lang === 'bn' ? 'সাপ্লায়ার বাকি পরিশোধ হয়েছে' : 'Supplier due paid');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/suppliers/${payingSupplier.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট ক্রয়' : 'Total Purchased'}</div>
          <div className="mt-1.5 text-xl font-bold tabular-nums">{formatMoney(totalPurchased)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'সাপ্লায়ার বাকি (দেনা)' : 'Supplier Due'}</div>
          <div className="mt-1.5 text-xl font-bold text-red-600 tabular-nums">{formatMoney(totalSupplierDue)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">{lang === 'bn' ? 'সাপ্লায়ার সংখ্যা' : 'Suppliers'}</div>
            <div className="text-lg font-bold tabular-nums">{suppliers.length}</div>
          </div>
          <button
            onClick={() => setShowModal(true)}
            className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? 'নতুন ক্রয়' : 'Record Purchase'}</span>
          </button>
        </div>
      </div>

      <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70">
        <button
          onClick={() => setSubTab('suppliers')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${subTab === 'suppliers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
        >
          {lang === 'bn' ? 'সাপ্লায়ার খাতা' : 'Supplier Ledger'}
        </button>
        <button
          onClick={() => setSubTab('history')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${subTab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
        >
          {lang === 'bn' ? 'ক্রয়ের ইতিহাস' : 'Purchase History'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
        {subTab === 'suppliers'
          ? suppliers.map((s) => (
              <div key={s.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {s.name} <span className="font-normal text-slate-500">· {s.company}</span>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {s.phone} · {lang === 'bn' ? 'মোট' : 'Total'}: {formatMoney(s.totalAmount)} · {lang === 'bn' ? 'জমা' : 'Paid'}: {formatMoney(s.paidAmount)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-sm font-bold tabular-nums ${s.dueAmount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {formatMoney(s.dueAmount)}
                  </span>
                  {s.dueAmount > 0 && (
                    <button
                      onClick={() => {
                        setPayingSupplier(s);
                        setPayAmt(String(s.dueAmount));
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                    >
                      {lang === 'bn' ? 'পরিশোধ' : 'Pay Due'}
                    </button>
                  )}
                </div>
              </div>
            ))
          : [...purchases]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((p) => (
                <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {p.supplierName} <span className="font-normal text-slate-500">· {p.company}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{p.items}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">{p.date} · {p.phone}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold tabular-nums">{formatMoney(p.totalAmount)}</div>
                    <div className={`text-xs tabular-nums ${p.dueAmount > 0 ? 'text-red-600 font-semibold' : 'text-emerald-700'}`}>
                      {lang === 'bn' ? 'জমা' : 'Paid'}: {formatMoney(p.paidAmount)}
                      {p.dueAmount > 0 ? ` · ${lang === 'bn' ? 'বাকি' : 'Due'}: ${formatMoney(p.dueAmount)}` : ''}
                    </div>
                  </div>
                </div>
              ))}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setShowModal(false)}>
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold">{lang === 'bn' ? 'নতুন ক্রয় এন্ট্রি' : 'Record Purchase'}</h3>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleSavePurchase} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <input type="text" required value={sName} onChange={(e) => setSName(e.target.value)} placeholder={lang === 'bn' ? 'সাপ্লায়ার নাম *' : 'Supplier *'} className="min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
                <input type="text" required value={sCompany} onChange={(e) => setSCompany(e.target.value)} placeholder={lang === 'bn' ? 'কোম্পানি *' : 'Company *'} className="min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <input type="tel" required value={sPhone} onChange={(e) => setSPhone(e.target.value)} placeholder={lang === 'bn' ? 'মোবাইল নম্বর *' : 'Phone *'} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              <textarea rows={2} required value={sItems} onChange={(e) => setSItems(e.target.value)} placeholder={lang === 'bn' ? 'ক্রয়কৃত পণ্যের বিবরণ *' : 'Items purchased *'} className="w-full p-3 rounded-xl border border-slate-200 text-sm" />
              <div className="grid grid-cols-2 gap-3">
                <input type="number" min="1" step="any" required value={sTotal} onChange={(e) => setSTotal(e.target.value)} placeholder={lang === 'bn' ? 'মোট বিল (৳) *' : 'Total *'} className="min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                <input type="number" min="0" step="any" required value={sPaid} onChange={(e) => setSPaid(e.target.value)} placeholder={lang === 'bn' ? 'পরিশোধ (৳) *' : 'Paid *'} className="min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowModal(false)} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
                <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">{lang === 'bn' ? 'সংরক্ষণ' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {payingSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setPayingSupplier(null)}>
          <div className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center">
              <h3 className="text-sm font-bold">{payingSupplier.name}</h3>
              <button onClick={() => setPayingSupplier(null)} className="w-8 h-8 rounded-lg">✕</button>
            </div>
            <form onSubmit={handlePaySupplierDue} className="p-5 space-y-4">
              <div className="text-xs text-slate-600">
                {lang === 'bn' ? 'বাকি' : 'Due'}: <strong className="text-red-600 tabular-nums">{formatMoney(payingSupplier.dueAmount)}</strong>
              </div>
              <input type="number" min="1" max={payingSupplier.dueAmount} step="any" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums" />
              <button type="submit" className="w-full min-h-[42px] rounded-xl bg-emerald-600 text-white text-xs font-bold">{lang === 'bn' ? 'পরিশোধ করুন' : 'Confirm Payment'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
