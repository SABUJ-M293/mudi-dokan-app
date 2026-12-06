import React from 'react';
import {
  ArrowRight,
  Building2,
  Package,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { BranchSnapshot, Language, TabId } from '../types';
import { formatMoney, getTodayISO } from '../i18n';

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
  lang,
  onSelectBranch,
}) => {
  const today = getTodayISO(0);
  const allBranches = branches.filter(
    (b) => (b.store.branchNumber === 1 || b.store.branchNumber === 2) && !b.store.id.startsWith('branch_3_')
  );

  const branchMetrics = allBranches.map((b) => {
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

    return {
      branch: b,
      todaySales,
      totalSales,
      totalPurchases,
      supplierDue,
      customerDue,
      cashBalance,
      stockCost,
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

  return (
    <div className="space-y-6">
      {/* Owner Consolidated Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-900 text-white rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="text-sm sm:text-base font-bold text-emerald-300 flex items-center gap-2">
            <Building2 className="w-5 h-5 shrink-0" />
            <span className="leading-snug">
              {lang === 'bn'
                ? `মালিকের একত্রিত ড্যাশবোর্ড (${allBranches.length}টি বিক্রয় কেন্দ্র · ${combined.managersCount} ম্যানেজার · ${combined.salesmenCount} সেলসম্যান)`
                : `Owner Multi-Branch Overview (${allBranches.length} Stores · ${combined.managersCount} Managers · ${combined.salesmenCount} Salesmen)`}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">
            {lang === 'bn'
              ? 'সকল দোকানের ক্রয়-বিক্রয় হিসাব এক জায়গায়'
              : 'Separate Purchase & Sales Ledgers in One App'}
          </h2>
        </div>
      </div>

      {/* Combined Grand Summary */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="min-w-0 overflow-hidden bg-emerald-600 text-white rounded-2xl p-3.5 sm:p-5">
          <div className="text-sm sm:text-base font-extrabold opacity-95 leading-snug">{lang === 'bn' ? 'আজ মোট বিক্রি' : 'Combined Today Sales'}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold tabular-nums break-words leading-tight">{formatMoney(combined.todaySales)}</div>
        </div>
        <div className="min-w-0 overflow-hidden bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5">
          <div className="text-sm sm:text-base font-extrabold text-slate-700 leading-snug">{lang === 'bn' ? 'সর্বমোট বিক্রি' : 'Combined Total Sales'}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums break-words leading-tight">{formatMoney(combined.totalSales)}</div>
        </div>
        <div className="min-w-0 overflow-hidden bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5">
          <div className="text-sm sm:text-base font-extrabold text-slate-700 leading-snug">{lang === 'bn' ? 'সর্বমোট ক্রয়' : 'Combined Purchases'}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-indigo-700 tabular-nums break-words leading-tight">{formatMoney(combined.totalPurchases)}</div>
        </div>
        <div className="min-w-0 overflow-hidden bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5">
          <div className="text-sm sm:text-base font-extrabold text-slate-700 leading-snug">{lang === 'bn' ? 'মোট বাকি পাওনা' : 'Combined Receivable'}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-red-600 tabular-nums break-words leading-tight">{formatMoney(combined.customerDue)}</div>
        </div>
        <div className="min-w-0 overflow-hidden col-span-2 lg:col-span-1 bg-amber-50 border border-amber-200 rounded-2xl p-3.5 sm:p-5">
          <div className="text-sm sm:text-base font-extrabold text-amber-900 leading-snug">{lang === 'bn' ? 'মোট ক্যাশ বক্স' : 'Combined Cash Box'}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-amber-800 tabular-nums break-words leading-tight">{formatMoney(combined.cashBalance)}</div>
        </div>
      </section>

      {/* Individual Store Cards (Separate Accounting for Each Branch) */}
      <section className="space-y-3">
        <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
          {lang === 'bn' ? 'প্রতিটি দোকানের আলাদা হিসাব' : 'Individual Branch Accounts'}
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {branchMetrics.map((m) => {
            const st = m.branch.store;
            return (
              <div
                key={st.id}
                className="min-w-0 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:border-emerald-400 transition-colors"
              >
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold shrink-0">
                        <Store className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                          {lang === 'bn' ? st.name : st.nameEn || st.name}
                        </div>
                        <div className="text-sm text-slate-600 truncate">{st.address}</div>
                      </div>
                    </div>
                    <span className="text-xs sm:text-sm font-extrabold px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 shrink-0">
                      {lang === 'bn' ? `শাখা:${st.branchNumber === 1 ? '১' : '২'}` : `Branch ${st.branchNumber}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="min-w-0 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                      <div className="text-emerald-800 font-bold">{lang === 'bn' ? 'মোট বিক্রয়' : 'Total Sales'}</div>
                      <div className="text-xl sm:text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5 break-words">{formatMoney(m.totalSales)}</div>
                      <div className="text-xs sm:text-sm font-semibold text-emerald-700/90 tabular-nums">
                        {lang === 'bn' ? 'আজ' : 'Today'}: {formatMoney(m.todaySales)}
                      </div>
                    </div>
                    <div className="min-w-0 p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
                      <div className="text-indigo-800 font-bold">{lang === 'bn' ? 'মোট ক্রয়' : 'Total Purchases'}</div>
                      <div className="text-xl sm:text-2xl font-extrabold text-indigo-700 tabular-nums mt-0.5 break-words">{formatMoney(m.totalPurchases)}</div>
                      <div className="text-xs sm:text-sm text-red-600 font-bold tabular-nums">
                        {lang === 'bn' ? 'দেনা' : 'Payable'}: {formatMoney(m.supplierDue)}
                      </div>
                    </div>
                    <div className="min-w-0 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-slate-700 font-bold">{lang === 'bn' ? 'ক্যাশ বক্স' : 'Cash Box'}</div>
                      <div className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums mt-0.5 break-words">{formatMoney(m.cashBalance)}</div>
                    </div>
                    <div className="min-w-0 p-3.5 rounded-xl bg-red-50/60 border border-red-200">
                      <div className="text-red-700 font-bold">{lang === 'bn' ? 'কাস্টমার বাকি' : 'Customer Due'}</div>
                      <div className="text-lg sm:text-xl font-extrabold text-red-600 tabular-nums mt-0.5 break-words">{formatMoney(m.customerDue)}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600 pt-1">
                    <span className="flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-slate-400 shrink-0" />
                      {lang === 'bn' ? 'স্টক মূল্য' : 'Stock'}: <strong className="tabular-nums text-slate-900">{formatMoney(m.stockCost)}</strong>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-slate-400 shrink-0" />
                      {m.managers.length} {lang === 'bn' ? 'ম্যানেজার' : 'Mgr'} · {m.salesmen.length} {lang === 'bn' ? 'সেলসম্যান' : 'Sales'}
                    </span>
                  </div>
                </div>

                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 grid grid-cols-3 gap-2">
                  <button
                    onClick={() => onSelectBranch(st.id, 'pos')}
                    className="min-h-[44px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm sm:text-base font-extrabold flex items-center justify-center gap-1"
                  >
                    <ShoppingCart className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'বিক্রি' : 'POS'}</span>
                  </button>
                  <button
                    onClick={() => onSelectBranch(st.id, 'purchases')}
                    className="min-h-[44px] px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-sm sm:text-base font-extrabold flex items-center justify-center gap-1"
                  >
                    <Truck className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'ক্রয়' : 'Buy'}</span>
                  </button>
                  <button
                    onClick={() => onSelectBranch(st.id, 'dashboard')}
                    className="min-h-[44px] px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-sm sm:text-base font-extrabold flex items-center justify-center gap-1"
                  >
                    <Wallet className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'হিসাব' : 'Open'}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
