import React, { useState } from 'react';
import { Store, ShieldCheck, Users, ArrowRight } from 'lucide-react';
import { Language } from '../types';
import { PWAInstallButton } from './PWAInstallBanner';

interface Props {
  lang: Language;
  onSetLang: (lang: Language) => void;
  onGoogleLogin: () => Promise<void>;
  onOpenCustomerPortal: (shopId: string) => void;
  loading: boolean;
  errorMsg: string | null;
}

export const AuthScreen: React.FC<Props> = ({
  lang,
  onSetLang,
  onGoogleLogin,
  onOpenCustomerPortal,
  loading,
  errorMsg,
}) => {
  const [shopIdInput, setShopIdInput] = useState('');

  const handlePortalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = shopIdInput.trim();
    if (cleaned) {
      onOpenCustomerPortal(cleaned);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-indigo-50 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Language Bar */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <Store className="w-5 h-5" />
          </div>
          <span className="text-base font-bold text-slate-900">
            {lang === 'bn' ? 'মোস্তফা মুদি স্টোর' : 'Mostofa Mudi Store'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton lang={lang} compact />
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
            <button
              onClick={() => onSetLang('bn')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                lang === 'bn' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              বাংলা
            </button>
            <button
              onClick={() => onSetLang('en')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-4xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Owner Login Card */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6 shadow-xs">
          <div className="space-y-3">
            <div className="text-xs font-bold text-emerald-700 tracking-tight">
              {lang === 'bn' ? 'টালিখাতা স্টাইল মুদি দোকান সিস্টেম' : 'TallyKhata-Style Grocery System'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
              {lang === 'bn'
                ? 'আপনার মুদি দোকানের বাকি, স্টক, ক্যাশ বক্স ও লাভ-ক্ষতি এক জায়গায়'
                : 'Manage Your Grocery Khata, Stock, Cash Box & Profit in One Place'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {lang === 'bn'
                ? 'যেকোনো মোবাইল বা কম্পিউটার থেকে একসাথে হিসাব দেখুন ও এন্ট্রি করুন। প্রতিটি তারিখের আলাদা ভাউচার, WhatsApp ছবি শেয়ার, মালিকের প্রাইভেট পুঁজি হিসাব এবং Excel ডাউনলোড সুবিধা।'
                : 'Real-time cloud sync across devices. Date-wise vouchers, WhatsApp image receipts, PIN-locked owner capital & P&L, and instant Excel exports.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-emerald-900 font-medium">
              ✓ {lang === 'bn' ? '২-৩টি দোকানের আলাদা হিসাব' : '2-3 Branch Ledgers in One App'}
            </div>
            <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-900 font-medium">
              ✓ {lang === 'bn' ? 'মালিক, ম্যানেজার ও সেলসম্যান লগইন' : 'Owner, Manager & Salesman RBAC'}
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-900 font-medium">
              ✓ {lang === 'bn' ? 'মালিকের পুঁজি ও লাভ-ক্ষতি লক' : 'Owner Capital & P&L Lock'}
            </div>
            <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-teal-900 font-medium">
              ✓ {lang === 'bn' ? 'লাইভ ওয়েব অ্যাপ (PWA) ইনস্টল' : 'Live Web App (PWA Installable)'}
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          <button
            onClick={onGoogleLogin}
            disabled={loading}
            className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-sm font-bold flex items-center justify-center gap-2.5 transition-colors shadow-sm"
          >
            <ShieldCheck className="w-5 h-5" />
            <span>
              {loading
                ? lang === 'bn'
                  ? 'লগইন হচ্ছে...'
                  : 'Signing in...'
                : lang === 'bn'
                ? 'Google দিয়ে দোকান খুলুন / লগইন করুন'
                : 'Sign in with Google (Multi-Device Sync)'}
            </span>
          </button>
        </div>

        {/* Right: Customer Portal Access */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {lang === 'bn' ? 'কাস্টমার পোর্টাল (বাকি দেখুন)' : 'Customer Portal (View Khata)'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'bn'
                ? 'দোকানদারের দেওয়া Shop ID বা QR লিংক ব্যবহার করে যেকোনো ডিভাইস থেকে কাস্টমাররা নিজেদের বাকি হিসাব ও তারিখ-ভিত্তিক বাজারের ভাউচার দেখতে পারবেন।'
                : 'Enter a Shop ID or scan the store QR code from any phone to view customer due balances and date-wise purchase vouchers.'}
            </p>
          </div>

          <form onSubmit={handlePortalSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'দোকান আইডি (Shop ID)' : 'Shop ID'}
              </label>
              <input
                type="text"
                value={shopIdInput}
                onChange={(e) => setShopIdInput(e.target.value)}
                placeholder={lang === 'bn' ? 'দোকানের আইডি লিখুন...' : 'Paste Shop ID...'}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <span>{lang === 'bn' ? 'কাস্টমার হিসাব দেখুন' : 'Open Customer Portal'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-500 leading-relaxed">
            {lang === 'bn'
              ? 'নিরাপত্তা: কাস্টমার পোর্টালে মালিকের গোপন পুঁজি, লাভ-ক্ষতি বা কাস্টমারের ব্যক্তিগত পূর্ণ ফোন নম্বর দেখানো হয় না।'
              : 'Privacy: Owner capital, profit/loss, and full customer phone numbers are strictly hidden in the public portal.'}
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-slate-500 py-2">
        App Developed by <span className="font-semibold text-slate-700">SABUJ MAHMUD</span>
      </footer>
    </div>
  );
};
