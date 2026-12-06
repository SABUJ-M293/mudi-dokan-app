import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Lock,
  Package,
  QrCode,
  ShoppingCart,
  StickyNote,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { CashboxEntry, Customer, CustomerPayment, Language, Product, Sale, TabId, UserRole } from '../types';
import { formatMoney, getTodayISO } from '../i18n';

interface Props {
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  payments: CustomerPayment[];
  cashbox: CashboxEntry[];
  userRole: UserRole;
  lang: Language;
  onNavigate: (tab: TabId) => void;
  onOpenVoucher: (sale: Sale) => void;
}

export const DashboardView: React.FC<Props> = ({
  products,
  customers,
  sales,
  payments,
  cashbox,
  userRole,
  lang,
  onNavigate,
  onOpenVoucher,
}) => {
  const today = getTodayISO(0);
  const todaySales = sales.filter((s) => s.date === today);
  const todayCashSales = todaySales.reduce((a, s) => a + s.paid, 0);
  const todayCreditSales = todaySales.reduce((a, s) => a + s.due, 0);
  const totalCustomerDue = customers.reduce((a, c) => a + c.due, 0);
  const lowStockItems = products.filter((p) => p.stock <= p.minStock);

  // Live Cashbox Balance
  const totalSalesCashIn = sales.reduce((a, s) => a + s.paid, 0);
  const totalCollectionCashIn = payments.reduce((a, p) => a + p.amount, 0);
  const manualCashIn = cashbox.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount, 0);
  const manualCashOut = cashbox.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount, 0);
  const cashboxBalance = totalSalesCashIn + totalCollectionCashIn + manualCashIn - manualCashOut;

  const recentSales = [...sales].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const dueList = customers.filter((c) => c.due > 0).sort((a, b) => b.due - a.due).slice(0, 5);

  const quickTiles: { id: TabId; labelBn: string; labelEn: string; icon: React.ReactNode; color: string }[] = [
    {
      id: 'pos',
      labelBn: 'নতুন বিক্রি / POS',
      labelEn: 'New Sale / POS',
      icon: <ShoppingCart className="w-5 h-5" />,
      color: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-2 border-blue-400 hover:from-blue-700 hover:to-indigo-700 shadow-sm',
    },
    {
      id: 'customers',
      labelBn: 'বাকি খাতা',
      labelEn: 'Due Khata',
      icon: <Users className="w-5 h-5 text-red-600" />,
      color: 'bg-red-50/80 text-red-950 border-2 border-red-300 hover:border-red-500 shadow-xs',
    },
    {
      id: 'cashbox',
      labelBn: 'ক্যাশ বক্স',
      labelEn: 'Cash Box',
      icon: <Wallet className="w-5 h-5 text-emerald-700" />,
      color: 'bg-emerald-50/80 text-emerald-950 border-2 border-emerald-300 hover:border-emerald-500 shadow-xs',
    },
    {
      id: 'inventory',
      labelBn: 'স্টক ও পণ্য',
      labelEn: 'Stock Items',
      icon: <Package className="w-5 h-5 text-teal-700" />,
      color: 'bg-teal-50/80 text-teal-950 border-2 border-teal-300 hover:border-teal-500 shadow-xs',
    },
    {
      id: 'purchases',
      labelBn: 'ক্রয় ও সাপ্লায়ার',
      labelEn: 'Purchases & Suppliers',
      icon: <BookOpen className="w-5 h-5 text-cyan-700" />,
      color: 'bg-cyan-50/80 text-cyan-950 border-2 border-cyan-300 hover:border-cyan-500 shadow-xs',
    },
    {
      id: 'notes',
      labelBn: 'ব্যবসার নোট',
      labelEn: 'Business Notes',
      icon: <StickyNote className="w-5 h-5 text-indigo-700" />,
      color: 'bg-indigo-50/80 text-indigo-950 border-2 border-indigo-300 hover:border-indigo-500 shadow-xs',
    },
    {
      id: 'qr',
      labelBn: 'QR কোড ও শেয়ার',
      labelEn: 'QR & Portal',
      icon: <QrCode className="w-5 h-5 text-violet-700" />,
      color: 'bg-violet-50/80 text-violet-950 border-2 border-violet-300 hover:border-violet-500 shadow-xs',
    },
    {
      id: 'owner',
      labelBn: 'মালিকের পুঁজি ও লাভ',
      labelEn: 'Owner Capital & P&L',
      icon: <Lock className="w-5 h-5 text-rose-700" />,
      color: 'bg-rose-50/80 text-rose-950 border-2 border-rose-300 hover:border-rose-500 shadow-xs',
    },
    {
      id: 'reports',
      labelBn: 'রিপোর্ট ও Excel',
      labelEn: 'Reports & Excel',
      icon: <TrendingUp className="w-5 h-5 text-sky-700" />,
      color: 'bg-sky-50/80 text-sky-950 border-2 border-sky-300 hover:border-sky-500 shadow-xs',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top 5 Vibrant Bordered KPI Cards (Baki Maroon/Red First, then Today's Sales, Today's Credit, Cash, Low Stock) */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        {/* 1. মোট পাওনা (বাকি) -> লাল/খয়েরী কালার (Maroon / Red) — সবার আগে */}
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="min-w-0 overflow-hidden text-left bg-gradient-to-br from-rose-900 via-red-800 to-red-900 text-white border-2 border-rose-400 hover:border-rose-300 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between shadow-sm transition-colors"
        >
          <div className="text-base sm:text-lg font-extrabold text-rose-100 leading-snug">
            {lang === 'bn' ? 'বাকি (মোট পাওনা)' : 'Total Due (Baki)'}
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold tabular-nums text-white break-words leading-tight">
            {formatMoney(totalCustomerDue)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-bold text-rose-100 tabular-nums leading-snug">
            {customers.filter((c) => c.due > 0).length} {lang === 'bn' ? 'জন কাস্টমার · বিস্তারিত →' : 'customers · View →'}
          </div>
        </button>

        {/* 2. আজকের বিক্রি -> নীল কালার (Blue) */}
        <button
          type="button"
          onClick={() => onNavigate('pos')}
          className="min-w-0 overflow-hidden text-left bg-gradient-to-br from-blue-600 to-blue-700 text-white border-2 border-blue-400 hover:border-blue-300 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between shadow-sm transition-colors"
        >
          <div className="text-base sm:text-lg font-extrabold text-blue-100 leading-snug">
            {lang === 'bn' ? 'আজকের বিক্রি' : "Today's Sales"}
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold tabular-nums break-words leading-tight">
            {formatMoney(todayCashSales)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-bold text-blue-100 tabular-nums leading-snug">
            {todaySales.length} {lang === 'bn' ? 'টি ভাউচার' : 'invoices'}
          </div>
        </button>

        {/* 3. আজকের বাকি বিক্রি -> কমলা কালার (Orange) */}
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="min-w-0 overflow-hidden text-left bg-gradient-to-br from-orange-600 to-amber-700 text-white border-2 border-orange-400 hover:border-orange-300 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between shadow-sm transition-colors"
        >
          <div className="text-base sm:text-lg font-extrabold text-orange-100 leading-snug">
            {lang === 'bn' ? 'আজকের বাকি বিক্রি' : "Today's Credit Sales"}
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold tabular-nums break-words leading-tight">
            {formatMoney(todayCreditSales)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-bold text-orange-100 leading-snug">
            {lang === 'bn' ? 'আজ নতুন বাকি' : 'Added today'}
          </div>
        </button>

        {/* 4. ক্যাশ ব্যালেন্স -> সবুজ কালার (Green) */}
        <button
          type="button"
          onClick={() => onNavigate('cashbox')}
          className="min-w-0 overflow-hidden text-left bg-gradient-to-br from-emerald-600 to-green-700 text-white border-2 border-emerald-400 hover:border-emerald-300 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between shadow-sm transition-colors"
        >
          <div className="text-base sm:text-lg font-extrabold text-emerald-100 leading-snug">
            {lang === 'bn' ? 'ক্যাশ ব্যালেন্স' : 'Cash Balance'}
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold tabular-nums break-words leading-tight">
            {formatMoney(cashboxBalance)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-bold text-emerald-100 leading-snug">
            {lang === 'bn' ? 'ক্যাশ মিলাও দেখুন →' : 'Open Cash Box →'}
          </div>
        </button>

        {/* 5. কম স্টক -> হলুদ কালার (Yellow) */}
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="min-w-0 overflow-hidden col-span-2 lg:col-span-1 text-left bg-gradient-to-br from-yellow-300 via-amber-300 to-yellow-400 text-amber-950 border-2 border-yellow-500 hover:border-yellow-600 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between shadow-sm transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-lg font-extrabold text-amber-950 leading-snug">
              {lang === 'bn' ? 'কম স্টক' : 'Low Stock'}
            </span>
            <AlertTriangle className="w-5 h-5 text-amber-900 shrink-0" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold tabular-nums text-amber-950 leading-tight">
            {lowStockItems.length}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm font-bold text-amber-900 leading-snug">
            {lowStockItems.length > 0
              ? `${lowStockItems.length} ${lang === 'bn' ? 'টি পণ্যের স্টক কম' : 'items low'}`
              : lang === 'bn'
              ? 'সব স্টক পর্যাপ্ত'
              : 'All stock healthy'}
          </div>
        </button>
      </section>

      {/* TallyKhata Quick Access Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{lang === 'bn' ? 'টালিখাতা শর্টকাট' : 'Store Shortcuts'}</span>
          </h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {quickTiles
            .filter((tile) => {
              if (userRole === 'salesman' && (tile.id === 'owner' || tile.id === 'purchases')) return false;
              if (userRole === 'manager' && tile.id === 'owner') return false;
              return true;
            })
            .map((tile) => (
              <button
                key={tile.id}
                onClick={() => onNavigate(tile.id)}
                className={`min-w-0 min-h-[70px] px-3.5 sm:px-4 py-3.5 rounded-2xl flex items-center gap-2.5 sm:gap-3 text-left transition-colors ${tile.color}`}
              >
                <span className="shrink-0">{tile.icon}</span>
                <span className="text-base sm:text-lg font-extrabold leading-snug break-words">
                  {lang === 'bn' ? tile.labelBn : tile.labelEn}
                </span>
              </button>
            ))}
        </div>
      </section>

      {/* Recent Vouchers & Customer Due List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-lg font-extrabold text-slate-900">
              {lang === 'bn' ? 'সাম্প্রতিক ভাউচার' : 'Recent Vouchers'}
            </h3>
            <button onClick={() => onNavigate('reports')} className="text-sm font-extrabold text-emerald-700 hover:underline">
              {lang === 'bn' ? 'সব দেখুন' : 'View All'}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {recentSales.length === 0 ? (
              <div className="p-6 text-center text-base text-slate-500">{lang === 'bn' ? 'কোনো ভাউচার নেই' : 'No vouchers yet'}</div>
            ) : (
              recentSales.map((s) => (
                <div key={s.id} className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-base sm:text-lg font-extrabold text-slate-900 truncate">{s.customerName}</div>
                    <div className="text-xs sm:text-sm font-medium text-slate-600 tabular-nums">
                      {s.invoiceNo} · {s.date} · {s.voucherType === 'credit' ? (lang === 'bn' ? 'বাকি' : 'Credit') : (lang === 'bn' ? 'নগদ' : 'Cash')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right">
                      <div className="text-base sm:text-lg font-extrabold tabular-nums">{formatMoney(s.total)}</div>
                      {s.due > 0 && <div className="text-xs sm:text-sm text-red-600 font-bold tabular-nums">{lang === 'bn' ? 'বাকি' : 'Due'}: {formatMoney(s.due)}</div>}
                    </div>
                    <button
                      onClick={() => onOpenVoucher(s)}
                      className="min-h-[38px] px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs sm:text-sm font-extrabold text-slate-700"
                    >
                      {lang === 'bn' ? 'ভাউচার' : 'View'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-lg font-extrabold text-slate-900">
              {lang === 'bn' ? 'সর্বোচ্চ বাকি কাস্টমার' : 'Top Due Customers'}
            </h3>
            <button onClick={() => onNavigate('customers')} className="text-sm font-extrabold text-emerald-700 hover:underline">
              {lang === 'bn' ? 'সব দেখুন' : 'View All'}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {dueList.length === 0 ? (
              <div className="p-6 text-center text-base text-slate-500">{lang === 'bn' ? 'কোনো বাকি নেই' : 'No pending dues'}</div>
            ) : (
              dueList.map((c) => (
                <div key={c.id} className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-base sm:text-lg font-extrabold text-slate-900 truncate">{c.name}</div>
                    <div className="text-xs sm:text-sm font-medium text-slate-600 tabular-nums">{c.phone}{c.dueDate ? ` · ${c.dueDate}` : ''}</div>
                  </div>
                  <div className="text-lg font-extrabold text-red-600 tabular-nums shrink-0">{formatMoney(c.due)}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
