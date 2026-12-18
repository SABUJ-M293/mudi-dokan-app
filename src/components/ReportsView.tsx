import React, { useState } from 'react';
import { Download, FileSpreadsheet, Receipt } from 'lucide-react';
import { CashboxEntry, CustomerPayment, Language, Product, Purchase, Sale, StoreConfig } from '../types';
import { formatMoney, getTodayISO } from '../i18n';
import { exportDailyBookExcel } from '../utils/exportUtils';
import { classifyCashboxOutKind } from '../utils/accounting';

interface Props {
  store: StoreConfig;
  sales: Sale[];
  purchases: Purchase[];
  cashbox: CashboxEntry[];
  payments?: CustomerPayment[];
  products?: Product[];
  lang: Language;
  onOpenVoucher: (sale: Sale) => void;
  onToast: (msg: string) => void;
}

export const ReportsView: React.FC<Props> = ({
  store,
  sales,
  purchases,
  cashbox,
  payments = [],
  products = [],
  lang,
  onOpenVoucher,
  onToast,
}) => {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const today = getTodayISO(0);
  const weekAgo = getTodayISO(-6);
  const monthAgo = getTodayISO(-29);

  const inPeriod = (d: string) => {
    if (period === 'daily') return d === today;
    if (period === 'weekly') return d >= weekAgo && d <= today;
    return d >= monthAgo && d <= today;
  };

  const filteredSales = sales.filter((s) => inPeriod(s.date));
  const filteredPurchases = purchases.filter((p) => inPeriod(p.date));
  const filteredPayments = payments.filter((p) => inPeriod(p.date));
  const filteredCashboxOut = cashbox.filter((e) => e.type === 'out' && inPeriod(e.date));

  const totalSales = filteredSales.reduce((a, s) => a + s.total, 0);
  const totalPaid = filteredSales.reduce((a, s) => a + s.paid, 0) + filteredPayments.reduce((a, p) => a + p.amount, 0);
  const totalDue = filteredSales.reduce((a, s) => a + s.due, 0);
  const totalPur = filteredPurchases.reduce((a, p) => a + p.totalAmount, 0);
  const totalShopExpenses = filteredCashboxOut
    .filter((e) => classifyCashboxOutKind(e.category || '') !== 'capital_out')
    .reduce((a, e) => a + e.amount, 0);
  const totalStockCost = products.reduce((a, p) => a + Math.max(0, p.stock) * Math.max(0, p.purchasePrice), 0);

  const trendDays = Array.from({ length: 7 }, (_, i) => {
    const d = getTodayISO(-(6 - i));
    const amt = sales.filter((s) => s.date === d).reduce((a, s) => a + s.total, 0);
    return { date: d.slice(5), amt };
  });
  const maxDay = Math.max(100, ...trendDays.map((x) => x.amt));

  const handleJsonBackup = () => {
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), store, sales, purchases, cashbox }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mudi-store-backup-${today}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'JSON ব্যাকআপ ডাউনলোড হয়েছে' : 'JSON backup downloaded');
  };

  return (
    <div className="space-y-6">
      {/* Period & Export Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 self-start">
          {(
            [
              { id: 'daily', bn: 'দৈনিক', en: 'Daily' },
              { id: 'weekly', bn: 'সাপ্তাহিক', en: 'Weekly' },
              { id: 'monthly', bn: 'মাসিক', en: 'Monthly' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setPeriod(t.id)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold ${
                period === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {lang === 'bn' ? t.bn : t.en}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => {
              exportDailyBookExcel(
                sales,
                purchases,
                cashbox,
                lang === 'bn' ? store.name : store.nameEn || store.name,
                lang
              );
              onToast(lang === 'bn' ? 'দৈনিক ক্রয়-বিক্রয় Excel ডাউনলোড হয়েছে' : 'Excel report downloaded');
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{lang === 'bn' ? 'ক্রয়-বিক্রয় Excel ডাউনলোড' : 'Download Daily Excel'}</span>
          </button>
          <button
            onClick={handleJsonBackup}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>{lang === 'bn' ? 'ব্যাকআপ (JSON)' : 'JSON Backup'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট বিক্রি' : 'Total Sales'}</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums">{formatMoney(totalSales)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট নগদ আদায় (বিক্রি+বাকি)' : 'Collected'}</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">{formatMoney(totalPaid)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'নতুন বাকি বিক্রি' : 'Credit Due'}</div>
          <div className="mt-1.5 text-2xl font-bold text-red-600 tabular-nums">{formatMoney(totalDue)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট ক্রয়' : 'Purchases'}</div>
          <div className="mt-1.5 text-2xl font-bold text-indigo-700 tabular-nums">{formatMoney(totalPur)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'দোকান খরচ (মূলধন ছাড়া)' : 'Shop Expenses'}</div>
          <div className="mt-1.5 text-2xl font-bold text-orange-700 tabular-nums">{formatMoney(totalShopExpenses)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'বর্তমান মোট স্টক মূল্য' : 'Current Stock Value'}</div>
          <div className="mt-1.5 text-2xl font-bold text-teal-700 tabular-nums">{formatMoney(totalStockCost)}</div>
        </div>
      </div>

      {/* 7-Day Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-4">
          {lang === 'bn' ? 'গত ৭ দিনের বিক্রির চিত্র' : 'Last 7 Days Sales Trend'}
        </h3>
        <div className="h-44 flex items-end justify-between gap-2 pt-4">
          {trendDays.map((d) => {
            const pct = Math.max(5, Math.round((d.amt / maxDay) * 100));
            return (
              <div key={d.date} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="text-[10px] font-semibold text-slate-600 tabular-nums truncate max-w-full">
                  {d.amt > 0 ? formatMoney(d.amt) : '৳0'}
                </div>
                <div className="w-full max-w-[44px] bg-emerald-600 rounded-t-lg transition-all" style={{ height: `${pct}%` }} />
                <div className="text-[11px] text-slate-500 tabular-nums">{d.date}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Invoices List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">
            {lang === 'bn' ? 'ভাউচার তালিকা' : 'Vouchers'} ({filteredSales.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {filteredSales.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">{lang === 'bn' ? 'এই সময়ে কোনো ভাউচার নেই' : 'No vouchers in this period'}</div>
          ) : (
            [...filteredSales]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{s.customerName}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {s.invoiceNo} · {s.date} · {s.voucherType === 'credit' ? (lang === 'bn' ? 'বাকি ভাউচার' : 'Credit') : (lang === 'bn' ? 'নগদ ভাউচার' : 'Cash')}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-bold tabular-nums">{formatMoney(s.total)}</div>
                      {s.due > 0 && <div className="text-[11px] text-red-600 font-semibold tabular-nums">{lang === 'bn' ? 'বাকি' : 'Due'}: {formatMoney(s.due)}</div>}
                    </div>
                    <button
                      onClick={() => onOpenVoucher(s)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ভাউচার' : 'View'}</span>
                    </button>
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
};
