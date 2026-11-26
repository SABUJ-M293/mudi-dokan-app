import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Package,
  Plus,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { BranchSnapshot, Language, TabId } from '../types';
import { formatMoney, getTodayISO } from '../i18n';
import { createThirdBranch } from '../data/seedStore';

interface Props {
  branches: BranchSnapshot[];
  ownerUid: string;
  ownerEmail: string;
  lang: Language;
  onSelectBranch: (storeId: string, tab?: TabId) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const MultiBranchOverview: React.FC<Props> = ({
  branches,
  ownerUid,
  ownerEmail,
  lang,
  onSelectBranch,
  onToast,
}) => {
  const [showAddThird, setShowAddThird] = useState(false);
  const [b3Name, setB3Name] = useState('মোস্তফা মুদি স্টোর — শাখা ৩');
  const [b3NameEn, setB3NameEn] = useState('Mostofa Mudi Store — Branch 3');
  const [b3Phone, setB3Phone] = useState('01911-000003');
  const [b3Addr, setB3Addr] = useState('ধানমন্ডি, ঢাকা');
  const [creating, setCreating] = useState(false);

  const today = getTodayISO(0);

  const branchMetrics = branches.map((b) => {
    const todaySales = b.sales.filter((s) => s.date === today).reduce((sum, s) => sum + s.total, 0);
    const totalSales = b.sales.reduce((sum, s) => sum + s.total, 0);
    const totalPurchases = b.purchases.reduce((sum, p) => sum + p.totalAmount, 0);
    const supplierDue = b.suppliers.reduce((sum, s) => sum + s.dueAmount, 0);
    const customerDue = b.customers.reduce((sum, c) => sum + c.due, 0);

    const salesCash = b.sales.reduce((sum, s) => sum + s.paid, 0);
    const colCash = b.payments.reduce((sum, p) => sum + p.amount, 0);
    const manIn = b.cashbox.filter((e) => e.type === 'in').reduce((sum, e) => sum + e.amount, 0);
    const manOut = b.cashbox.filter((e) => e.type === 'out').reduce((sum, e) => sum + e.amount, 0);
    const cashBalance = salesCash + colCash + manIn - manOut;

    const stockCost = b.products.reduce((sum, p) => sum + p.stock * p.purchasePrice, 0);
    const managers = b.staff.filter((s) => s.role === 'manager' && s.active);
    const salesmen = b.staff.filter((s) => s.role === 'salesman' && s.active);

    const totalCOGS = b.sales.reduce(
      (sum, s) => sum + s.items.reduce((ia, item) => ia + item.purchasePrice * item.qty, 0),
      0
    );
    const grossProfit = totalSales - totalCOGS;

    return {
      branch: b,
      todaySales,
      totalSales,
      totalPurchases,
      supplierDue,
      customerDue,
      cashBalance,
      stockCost,
      grossProfit,
      managers,
      salesmen,
    };
  });

  const combined = branchMetrics.reduce(
    (acc, m) => ({
      todaySales: acc.todaySales + m.todaySales,
      totalSales: acc.totalSales + m.totalSales,
      totalPurchases: acc.totalPurchases + m.totalPurchases,
      customerDue: acc.customerDue + m.customerDue,
      supplierDue: acc.supplierDue + m.supplierDue,
      cashBalance: acc.cashBalance + m.cashBalance,
      managersCount: acc.managersCount + m.managers.length,
      salesmenCount: acc.salesmenCount + m.salesmen.length,
    }),
    {
      todaySales: 0,
      totalSales: 0,
      totalPurchases: 0,
      customerDue: 0,
      supplierDue: 0,
      cashBalance: 0,
      managersCount: 0,
      salesmenCount: 0,
    }
  );

  const handleCreateThird = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || branches.length >= 3) return;
    setCreating(true);
    try {
      const id = await createThirdBranch(ownerUid, ownerEmail, b3Name, b3NameEn, b3Phone, b3Addr);
      setShowAddThird(false);
      onToast(lang === 'bn' ? '৩য় দোকান (শাখা ৩) চালু হয়েছে!' : 'Branch 3 created!');
      onSelectBranch(id, 'dashboard');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Owner Consolidated Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-900 text-white rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
            <Building2 className="w-4 h-4" />
            <span>
              {lang === 'bn'
                ? `মালিকের একত্রিত ড্যাশবোর্ড (${branches.length}টি বিক্রয় কেন্দ্র · ${combined.managersCount} ম্যানেজার · ${combined.salesmenCount} সেলসম্যান)`
                : `Owner Multi-Branch Overview (${branches.length} Stores · ${combined.managersCount} Managers · ${combined.salesmenCount} Salesmen)`}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold">
            {lang === 'bn'
              ? 'সব দোকানের আলাদা ক্রয়-বিক্রয় হিসাব এক জায়গায়'
              : 'Separate Purchase & Sales Ledgers per Branch in One App'}
          </h2>
        </div>

        {branches.length < 3 && (
          <button
            onClick={() => setShowAddThird(true)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? '৩য় দোকান যোগ করুন' : 'Add 3rd Store'}</span>
          </button>
        )}
      </div>

      {/* Combined Grand Summary */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-emerald-600 text-white rounded-2xl p-4">
          <div className="text-xs opacity-90">{lang === 'bn' ? 'সকল দোকানে আজ বিক্রি' : 'Combined Today Sales'}</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums">{formatMoney(combined.todaySales)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'সকল দোকানে মোট বিক্রি' : 'Combined Total Sales'}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">{formatMoney(combined.totalSales)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'সকল দোকানে মোট ক্রয়' : 'Combined Purchases'}</div>
          <div className="mt-1.5 text-2xl font-bold text-indigo-700 tabular-nums">{formatMoney(combined.totalPurchases)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট বাকি পাওনা' : 'Combined Receivable'}</div>
          <div className="mt-1.5 text-2xl font-bold text-red-600 tabular-nums">{formatMoney(combined.customerDue)}</div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-amber-50 border border-amber-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-amber-900">{lang === 'bn' ? 'মোট ক্যাশ বক্স' : 'Combined Cash Box'}</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-800 tabular-nums">{formatMoney(combined.cashBalance)}</div>
        </div>
      </section>

      {/* Individual Store Cards (Separate Accounting per Branch) */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          {lang === 'bn' ? 'প্রতিটি দোকানের আলাদা হিসাব' : 'Individual Branch Accounts'}
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5">
          {branchMetrics.map((m) => {
            const st = m.branch.store;
            return (
              <div
                key={st.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:border-emerald-400 transition-colors"
              >
                <div className="p-5 space-y-4">
                  {/* Branch Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold shrink-0">
                        <Store className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {lang === 'bn' ? st.name : st.nameEn || st.name}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{st.address}</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 shrink-0">
                      {lang === 'bn' ? `শাখা ${st.branchNumber}` : `Branch ${st.branchNumber}`}
                    </span>
                  </div>

                  {/* Separate Purchase vs Sales Grid */}
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                      <div className="text-emerald-800 font-medium">{lang === 'bn' ? 'মোট বিক্রয়' : 'Total Sales'}</div>
                      <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">{formatMoney(m.totalSales)}</div>
                      <div className="text-[11px] text-emerald-700/80 tabular-nums">
                        {lang === 'bn' ? 'আজ' : 'Today'}: {formatMoney(m.todaySales)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200">
                      <div className="text-indigo-800 font-medium">{lang === 'bn' ? 'মোট ক্রয়' : 'Total Purchases'}</div>
                      <div className="text-base font-bold text-indigo-700 tabular-nums mt-0.5">{formatMoney(m.totalPurchases)}</div>
                      <div className="text-[11px] text-red-600 font-semibold tabular-nums">
                        {lang === 'bn' ? 'দেনা' : 'Payable'}: {formatMoney(m.supplierDue)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-slate-600">{lang === 'bn' ? 'ক্যাশ বক্স' : 'Cash Box'}</div>
                      <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{formatMoney(m.cashBalance)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-red-50/60 border border-red-200">
                      <div className="text-red-700">{lang === 'bn' ? 'কাস্টমার বাকি' : 'Customer Due'}</div>
                      <div className="text-sm font-bold text-red-600 tabular-nums mt-0.5">{formatMoney(m.customerDue)}</div>
                    </div>
                  </div>

                  {/* Stock & Staff Info */}
                  <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                    <span className="flex items-center gap-1">
                      <Package className="w-3.5 h-3.5 text-slate-400" />
                      {lang === 'bn' ? 'স্টক মূল্য' : 'Stock'}: <strong className="tabular-nums">{formatMoney(m.stockCost)}</strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {m.managers.length} {lang === 'bn' ? 'ম্যানেজার' : 'Mgr'} · {m.salesmen.length} {lang === 'bn' ? 'সেলসম্যান' : 'Sales'}
                    </span>
                  </div>
                </div>

                {/* Branch Quick Actions */}
                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 grid grid-cols-3 gap-2">
                  <button
                    onClick={() => onSelectBranch(st.id, 'pos')}
                    className="min-h-[36px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'বিক্রি' : 'POS'}</span>
                  </button>
                  <button
                    onClick={() => onSelectBranch(st.id, 'purchases')}
                    className="min-h-[36px] px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ক্রয়' : 'Buy'}</span>
                  </button>
                  <button
                    onClick={() => onSelectBranch(st.id, 'dashboard')}
                    className="min-h-[36px] px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'হিসাব' : 'Open'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Modal to add Branch 3 */}
      {showAddThird && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddThird(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? '৩য় বিক্রয় কেন্দ্র (দোকান ৩) যোগ করুন' : 'Create 3rd Store Branch'}
              </h3>
              <button onClick={() => setShowAddThird(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleCreateThird} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'দোকানের নাম (বাংলা) *' : 'Branch Name *'}</label>
                <input type="text" required value={b3Name} onChange={(e) => setB3Name(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'দোকানের নাম (English)' : 'Branch Name (English)'}</label>
                <input type="text" value={b3NameEn} onChange={(e) => setB3NameEn(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মোবাইল নম্বর *' : 'Phone *'}</label>
                <input type="tel" required value={b3Phone} onChange={(e) => setB3Phone(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ঠিকানা *' : 'Address *'}</label>
                <input type="text" required value={b3Addr} onChange={(e) => setB3Addr(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowAddThird(false)} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
                <button type="submit" disabled={creating} className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                  {creating ? '...' : lang === 'bn' ? 'দোকান চালু করুন' : 'Create Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
