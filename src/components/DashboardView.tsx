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
      color: 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700',
    },
    {
      id: 'customers',
      labelBn: 'বাকি খাতা',
      labelEn: 'Due Khata',
      icon: <Users className="w-5 h-5 text-red-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-red-300',
    },
    {
      id: 'cashbox',
      labelBn: 'ক্যাশ বক্স',
      labelEn: 'Cash Box',
      icon: <Wallet className="w-5 h-5 text-amber-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-amber-300',
    },
    {
      id: 'inventory',
      labelBn: 'স্টক ও পণ্য',
      labelEn: 'Stock Items',
      icon: <Package className="w-5 h-5 text-teal-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-teal-300',
    },
    {
      id: 'purchases',
      labelBn: 'ক্রয় ও সাপ্লায়ার',
      labelEn: 'Purchases & Suppliers',
      icon: <BookOpen className="w-5 h-5 text-cyan-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-cyan-300',
    },
    {
      id: 'notes',
      labelBn: 'ব্যবসার নোট',
      labelEn: 'Business Notes',
      icon: <StickyNote className="w-5 h-5 text-indigo-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300',
    },
    {
      id: 'qr',
      labelBn: 'QR কোড ও শেয়ার',
      labelEn: 'QR & Portal',
      icon: <QrCode className="w-5 h-5 text-violet-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-violet-300',
    },
    {
      id: 'owner',
      labelBn: 'মালিকের পুঁজি ও লাভ',
      labelEn: 'Owner Capital & P&L',
      icon: <Lock className="w-5 h-5 text-rose-600" />,
      color: 'bg-rose-50/70 text-rose-900 border-rose-200 hover:border-rose-300',
    },
    {
      id: 'reports',
      labelBn: 'রিপোর্ট ও Excel',
      labelEn: 'Reports & Excel',
      icon: <TrendingUp className="w-5 h-5 text-sky-600" />,
      color: 'bg-white text-slate-900 border-slate-200 hover:border-sky-300',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top 5 Colorful Summary KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 flex flex-col justify-between">
          <div className="text-xs font-medium opacity-90">{lang === 'bn' ? 'আজকের নগদ বিক্রি' : "Today's Cash Sales"}</div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{formatMoney(todayCashSales)}</div>
          <div className="mt-1 text-[11px] opacity-85 tabular-nums">
            {todaySales.length} {lang === 'bn' ? 'টি ভাউচার' : 'invoices'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">{lang === 'bn' ? 'আজকের বাকি বিক্রি' : "Today's Credit"}</div>
          <div className="mt-2 text-2xl font-bold text-red-600 tabular-nums">{formatMoney(todayCreditSales)}</div>
          <div className="mt-1 text-[11px] text-slate-500">{lang === 'bn' ? 'আজ নতুন বাকি' : 'Added today'}</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">{lang === 'bn' ? 'মোট বাকি পাওনা' : 'Total Customer Due'}</div>
          <div className="mt-2 text-2xl font-bold text-red-600 tabular-nums">{formatMoney(totalCustomerDue)}</div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {customers.filter((c) => c.due > 0).length} {lang === 'bn' ? 'জন কাস্টমার' : 'customers'}
          </div>
        </div>

        <button
          onClick={() => onNavigate('cashbox')}
          className="text-left bg-amber-50/70 border border-amber-200 hover:border-amber-400 rounded-2xl p-4 flex flex-col justify-between transition-colors"
        >
          <div className="text-xs font-semibold text-amber-900">{lang === 'bn' ? 'ক্যাশ বক্স ব্যালেন্স' : 'Cash Box Balance'}</div>
          <div className="mt-2 text-2xl font-bold text-amber-800 tabular-nums">{formatMoney(cashboxBalance)}</div>
          <div className="mt-1 text-[11px] text-amber-800">{lang === 'bn' ? 'ক্যাশ মিলাও দেখুন →' : 'Open Cash Box →'}</div>
        </button>

        <button
          onClick={() => onNavigate('inventory')}
          className={`col-span-2 lg:col-span-1 text-left rounded-2xl p-4 border flex flex-col justify-between transition-colors ${
            lowStockItems.length > 0
              ? 'bg-red-50/60 border-red-200 hover:border-red-400'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">{lang === 'bn' ? 'কম স্টক সতর্কতা' : 'Low Stock Alerts'}</span>
            {lowStockItems.length > 0 && <AlertTriangle className="w-4 h-4 text-amber-600" />}
          </div>
          <div className={`mt-2 text-2xl font-bold tabular-nums ${lowStockItems.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {lowStockItems.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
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
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-emerald-600" />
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
                className={`min-h-[60px] px-4 py-3 rounded-2xl border flex items-center gap-3 text-left transition-colors ${tile.color}`}
              >
                <span className="shrink-0">{tile.icon}</span>
                <span className="text-xs sm:text-sm font-bold leading-tight">
                  {lang === 'bn' ? tile.labelBn : tile.labelEn}
                </span>
              </button>
            ))}
        </div>
      </section>

      {/* Recent Vouchers & Customer Due List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">{lang === 'bn' ? 'সাম্প্রতিক ভাউচার' : 'Recent Vouchers'}</h3>
            <button onClick={() => onNavigate('reports')} className="text-xs font-semibold text-emerald-700 hover:underline">
              {lang === 'bn' ? 'সব দেখুন' : 'View All'}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {recentSales.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">{lang === 'bn' ? 'কোনো ভাউচার নেই' : 'No vouchers yet'}</div>
            ) : (
              recentSales.map((s) => (
                <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-2 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{s.customerName}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {s.invoiceNo} · {s.date} · {s.voucherType === 'credit' ? (lang === 'bn' ? 'বাকি' : 'Credit') : (lang === 'bn' ? 'নগদ' : 'Cash')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-bold tabular-nums">{formatMoney(s.total)}</div>
                      {s.due > 0 && <div className="text-[11px] text-red-600 font-semibold tabular-nums">{lang === 'bn' ? 'বাকি' : 'Due'}: {formatMoney(s.due)}</div>}
                    </div>
                    <button
                      onClick={() => onOpenVoucher(s)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                    >
                      {lang === 'bn' ? 'ভাউচার' : 'View'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">{lang === 'bn' ? 'সর্বোচ্চ বাকি কাস্টমার' : 'Top Due Customers'}</h3>
            <button onClick={() => onNavigate('customers')} className="text-xs font-semibold text-emerald-700 hover:underline">
              {lang === 'bn' ? 'সব দেখুন' : 'View All'}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {dueList.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">{lang === 'bn' ? 'কোনো বাকি নেই' : 'No pending dues'}</div>
            ) : (
              dueList.map((c) => (
                <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-2 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{c.name}</div>
                    <div className="text-xs text-slate-500 tabular-nums">{c.phone}{c.dueDate ? ` · ${c.dueDate}` : ''}</div>
                  </div>
                  <div className="text-sm font-bold text-red-600 tabular-nums shrink-0">{formatMoney(c.due)}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
