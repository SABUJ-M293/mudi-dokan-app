import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { Language, UserRole } from '../types';
import { AppFooter } from './AppFooter';
import { STORE_BRAND } from '../constants/storeBranding';
import { bnToEnDigits } from '../utils/numberInput';
import { PWAInstallButton } from './PWAInstallBanner';

export type AuthMode = 'login' | 'register' | 'approve_admin';
export type LoginBranchScope = 'ALL' | '1' | '2';

export interface RegisterPayload {
  name: string;
  phone: string;
  email: string;
  password: string;
  role: UserRole;
  branchNumber: 1 | 2;
  ownerEmail: string;
  ownerPin?: string;
}

interface Props {
  lang: Language;
  onSetLang: (lang: Language) => void;
  onPasswordLogin: (email: string, password: string, scope?: LoginBranchScope) => Promise<void>;
  onRegister: (payload: RegisterPayload) => Promise<void>;
  onApproveAdminLogin: (email: string, password: string, approvalCode: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onClearMessages?: () => void;
  loading: boolean;
  errorMsg: string | null;
  errorCode?: string | null;
  infoMsg: string | null;
}

export const AuthScreen: React.FC<Props> = ({
  lang,
  onSetLang,
  onPasswordLogin,
  onRegister,
  onApproveAdminLogin,
  onResetPassword,
  onClearMessages,
  loading,
  errorMsg,
  errorCode,
  infoMsg,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [showPass, setShowPass] = useState(false);

  // Login & Approve Admin shared fields (remember last Gmail & branch scope across logouts)
  const [email, setEmail] = useState(() => localStorage.getItem('mudi_last_email') || '');
  const [password, setPassword] = useState('');
  const [approvalCode, setApprovalCode] = useState('');
  const [loginScope, setLoginScope] = useState<LoginBranchScope>(() => {
    const saved = localStorage.getItem('mudi_last_login_scope');
    return saved === '1' || saved === '2' || saved === 'ALL' ? saved : 'ALL';
  });

  // Registration fields
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState<UserRole>('owner');
  const [regBranch, setRegBranch] = useState<1 | 2>(1);
  const [regOwnerEmail, setRegOwnerEmail] = useState('');
  const [regOwnerPin, setRegOwnerPin] = useState('');

  const switchMode = (nextMode: AuthMode) => {
    onClearMessages?.();
    if (nextMode === 'login' && !email.trim() && regEmail.trim()) {
      setEmail(regEmail.trim());
    }
    if (nextMode === 'register' && !regEmail.trim() && email.trim()) {
      setRegEmail(email.trim());
    }
    setMode(nextMode);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    await onPasswordLogin(email.trim(), password, loginScope);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regPhone.trim() || !regEmail.trim() || regPassword.length < 6) return;
    const cleanPin = bnToEnDigits(regOwnerPin.trim());
    if (regRole === 'owner' && (cleanPin.length < 4 || cleanPin.length > 12)) return;
    await onRegister({
      name: regName.trim(),
      phone: regPhone.trim(),
      email: regEmail.trim(),
      password: regPassword,
      role: regRole,
      branchNumber: regBranch,
      ownerEmail: regOwnerEmail.trim(),
      ownerPin: regRole === 'owner' ? cleanPin : undefined,
    });
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    await onApproveAdminLogin(email.trim(), password, approvalCode.trim());
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-white text-slate-900">
      {/* Full-Width Top Header (MB DGS Crest Theme: Deep Petrol-Teal & Crisp White) */}
      <header className="w-full px-5 sm:px-8 lg:px-12 py-3.5 flex items-center justify-between gap-2 border-b border-[#184453]/30 bg-gradient-to-r from-[#14323A] via-[#184453] to-[#1e5365] text-white shadow-md sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={STORE_BRAND.logoUrl}
            alt={STORE_BRAND.nameBn}
            className="w-10 h-10 rounded-xl bg-white p-0.5 object-contain border border-white/60 shadow-xs shrink-0"
          />
          <div className="min-w-0">
            <span className="block text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
              {lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn}
            </span>
            <span className="block text-[11px] font-semibold text-teal-100 truncate">
              {lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton lang={lang} compact />
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-900/35 border border-white/25 shadow-xs">
            <button
              type="button"
              onClick={() => onSetLang('bn')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                lang === 'bn' ? 'bg-white text-[#184453] shadow-xs' : 'text-white/85 hover:text-white'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onSetLang('en')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                lang === 'en' ? 'bg-white text-[#184453] shadow-xs' : 'text-white/85 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      {/* Full-Screen Split Workspace */}
      <main className="flex-1 w-full grid grid-cols-1 lg:grid-cols-12">
        {/* Left Showcase Panel (MB DGS Crest Theme Palette) */}
        <section className="lg:col-span-7 bg-gradient-to-br from-[#f0f6f8] via-white to-[#e6f0f3] px-6 sm:px-10 lg:px-14 xl:px-20 py-10 lg:py-16 flex flex-col justify-center border-b lg:border-b-0 lg:border-r border-[#184453]/15">
          <div className="max-w-2xl space-y-6">
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <img
                  src={STORE_BRAND.logoUrl}
                  alt={STORE_BRAND.nameBn}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white p-1 object-contain border-2 border-[#184453]/25 shadow-sm shrink-0"
                />
                <div className="space-y-1 min-w-0">
                  <p className="font-stylish-display text-2xl sm:text-3xl xl:text-[32px] font-extrabold text-[#184453] leading-snug tracking-tight">
                    {lang === 'bn'
                      ? `${STORE_BRAND.nameBn}-এ আপনাকে স্বাগতম`
                      : `Welcome to ${STORE_BRAND.nameEn}`}
                  </p>
                  <div className="text-xs sm:text-sm font-bold text-slate-800">
                    {lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn} ·{' '}
                    <span className="text-[#184453] tabular-nums">
                      {lang === 'bn' ? STORE_BRAND.phonesDisplayBn : STORE_BRAND.phonesDisplayEn}
                    </span>
                  </div>
                </div>
              </div>
              <div className="w-24 h-1 rounded-full bg-gradient-to-r from-[#14323A] via-[#184453] to-emerald-600" />
              <h1 className="text-2xl sm:text-3xl xl:text-[36px] font-bold text-slate-900 leading-[1.22] text-balance">
                {lang === 'bn'
                  ? 'আপনার মুদি, মনোহারী ও স্টেশনারী দোকানের বাকি, স্টক, ক্যাশ বক্স ও লাভ-ক্ষতি এক জায়গায়'
                  : 'Manage Your Grocery Khata, Stock, Cash Box & Profit in One Place'}
              </h1>
              <p className="text-sm sm:text-base text-slate-800 leading-relaxed max-w-xl">
                {lang === 'bn' ? STORE_BRAND.taglineBn : STORE_BRAND.taglineEn}
              </p>
              <div className="text-xs font-semibold text-slate-700">
                {lang === 'bn' ? STORE_BRAND.addressBn : STORE_BRAND.addressEn}
              </div>
            </div>

            {/* Strictly 2 Stores, Role Login, Owner Capital & P&L (NO PWA Install) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
              <div className="p-4 rounded-xl bg-white/90 border border-emerald-300/80 shadow-xs space-y-1">
                <div className="text-emerald-700 font-bold text-sm flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? '২টি দোকানের আলাদা হিসাব' : '2 Separate Stores'}</span>
                </div>
                <p className="text-xs text-slate-600">
                  {lang === 'bn' ? 'শাখা ১ ও শাখা ২-এর আলাদা ক্রয়-বিক্রয় হিসাব' : 'Isolated sales & purchases for Branch 1 & 2'}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-white/90 border border-indigo-200 shadow-xs space-y-1">
                <div className="text-indigo-700 font-bold text-sm flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'মালিক, ম্যানেজার ও সেলসম্যান' : 'Role-Based Login'}</span>
                </div>
                <p className="text-xs text-slate-600">
                  {lang === 'bn' ? 'অ্যাডমিন অ্যাপ্রুভাল কোড দিয়ে নিরাপদ স্টাফ প্রবেশ' : 'Admin-approved codes for Manager & Salesmen'}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-white/90 border border-amber-300/80 shadow-xs space-y-1">
                <div className="text-amber-800 font-bold text-sm flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'মালিকের পুঁজি ও লাভ-ক্ষতি' : 'Capital & Profit/Loss'}</span>
                </div>
                <p className="text-xs text-slate-600">
                  {lang === 'bn' ? 'পিন-লকড নিট লাভ, পুঁজি এবং সম্পদ হিসাব' : 'PIN-locked net profit & owner capital'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Auth Panel (User ID & Password + Register + Approve Admin) */}
        <section className="lg:col-span-5 bg-white px-6 sm:px-10 lg:px-12 py-8 lg:py-12 flex flex-col justify-center">
          <div className="w-full max-w-md mx-auto space-y-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {mode === 'login'
                  ? lang === 'bn'
                    ? 'ইউজার আইডি ও পাসওয়ার্ড লগইন'
                    : 'User ID & Password Login'
                  : mode === 'register'
                  ? lang === 'bn'
                    ? 'নতুন অ্যাকাউন্ট রেজিস্টার করুন'
                    : 'Create New Account'
                  : lang === 'bn'
                  ? 'অ্যাপ্রুভ অ্যাডমিন (কোড যাচাই ও লগইন)'
                  : 'Approve Admin (Code Verification)'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {mode === 'login'
                  ? lang === 'bn'
                    ? 'আপনার রেজিস্টার করা জিমেইল আইডি ও পাসওয়ার্ড দিয়ে প্রবেশ করুন'
                    : 'Sign in with your registered Gmail ID and password'
                  : mode === 'register'
                  ? lang === 'bn'
                    ? 'মালিক হলে সরাসরি গ্রুপ অ্যাডমিন হবেন; ম্যানেজার/সেলসম্যান হলে মালিকের কাছে অনুমোদনের নোটিফিকেশন যাবে'
                    : 'Owners become Group Admin immediately; Managers & Salesmen notify the Owner for approval'
                  : lang === 'bn'
                  ? 'মালিক আপনার আবেদন অ্যাপ্রুভ করলে যে কোডটি দেবেন তা বসিয়ে লগইন করুন'
                  : 'Enter the approval code issued by the Owner/Admin to unlock your branch'}
              </p>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-2">
                <div className="font-bold text-red-700">{errorMsg}</div>
                {errorCode === 'operation-not-allowed' && (
                  <div className="space-y-2 pt-1 border-t border-red-200/80 text-[11px] leading-relaxed">
                    <p>
                      {lang === 'bn'
                        ? 'সমাধান (মাত্র ১ মিনিট): আপনার Firebase প্রজেক্টে Email/Password সাইন-ইন মেথড বন্ধ আছে। নিচের বাটনে গিয়ে চালু করলেই আপনি (অ্যাডমিন) ও মালিক ঢুকতে পারবেন:'
                        : 'Fix: Enable Email/Password sign-in in your Firebase Console:'}
                    </p>
                    <ol className="list-decimal pl-4 space-y-0.5 text-slate-700">
                      <li>{lang === 'bn' ? 'নিচের লিংকে ক্লিক করে Authentication → Get Started / Sign-in method-এ যান' : 'Open Authentication → Sign-in method'}</li>
                      <li>{lang === 'bn' ? 'Email/Password ক্লিক করে Enable অন করে Save দিন' : 'Enable Email/Password and click Save'}</li>
                      <li>{lang === 'bn' ? 'অ্যাপে ফিরে প্রথমবার নিচের "রেজিস্টার" বাটনে ক্লিক করে একাউন্ট তৈরি করুন' : 'Come back and Register your Admin/Owner account once'}</li>
                    </ol>
                    <a
                      href="https://console.firebase.google.com/project/mostofa-mudi-dokan-app/authentication/providers"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold"
                    >
                      <span>{lang === 'bn' ? 'Firebase Console-এ চালু করুন' : 'Open Firebase Sign-in Method'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
                {errorCode === 'email-already-in-use' && mode === 'register' && (
                  <div className="space-y-2 pt-2 border-t border-red-200/80 text-[11px] leading-relaxed">
                    <p className="text-slate-700">
                      {lang === 'bn'
                        ? 'আপনি "নতুন অ্যাকাউন্ট রেজিস্টার" ফর্ম থেকে চেষ্টা করছেন, অথচ এই জিমেইল দিয়ে আগেই অ্যাকাউন্ট তৈরি করা আছে। নিচের বাটনে ক্লিক করে সরাসরি লগইন করুন অথবা নতুন পাসওয়ার্ড সেট করুন:'
                        : 'You tried Registering, but this Gmail already exists. Sign in directly or send a password reset link:'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={async () => {
                          const targetEmail = regEmail.trim();
                          const targetPass = regPassword;
                          setEmail(targetEmail);
                          setPassword(targetPass);
                          setMode('login');
                          if (targetEmail && targetPass) {
                            await onPasswordLogin(targetEmail, targetPass, loginScope);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs"
                      >
                        {lang === 'bn'
                          ? 'এই জিমেইল ও পাসওয়ার্ড দিয়ে এখনই লগইন করুন →'
                          : 'Sign In Now with This Gmail & Password →'}
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          const targetEmail = regEmail.trim();
                          setEmail(targetEmail);
                          setMode('login');
                          onResetPassword(targetEmail);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-red-300 hover:bg-red-100 text-red-800 font-bold"
                      >
                        {lang === 'bn'
                          ? 'পাসওয়ার্ড জানা না থাকলে রিসেট লিংক পাঠান'
                          : 'Send Password Reset Link'}
                      </button>
                    </div>
                  </div>
                )}
                {errorCode === 'invalid-credential' && mode === 'login' && (
                  <div className="pt-2 border-t border-red-200/80 space-y-2 text-[11px]">
                    <p className="text-slate-700">
                      {lang === 'bn'
                        ? 'পাসওয়ার্ড মনে না থাকলে (অথবা আগে Google দিয়ে ঢুকে থাকলে) নিচে ক্লিক করে ইমেইলে নতুন পাসওয়ার্ড সেটের লিংক পাঠাতে পারেন:'
                        : 'Forgot password or originally signed in with Google? Set a password via email link:'}
                    </p>
                    <div className="flex flex-col items-start gap-1.5">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onResetPassword(email.trim())}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                      >
                        {lang === 'bn'
                          ? 'নতুন পাসওয়ার্ড সেট / রিসেট লিংক পাঠান →'
                          : 'Send Password Reset / Setup Email →'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRegEmail(email);
                          setRegPassword(password);
                          switchMode('register');
                        }}
                        className="text-left font-bold text-emerald-800 hover:underline"
                      >
                        {lang === 'bn'
                          ? 'অথবা একদম নতুন ইউজার হলে এখান থেকে রেজিস্টার করুন →'
                          : 'Or if brand new, create your account via Register →'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {infoMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                {infoMsg}
              </div>
            )}

            {/* MODE 1: User ID & Password Login */}
            {mode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ইউজার আইডি (জিমেইল আইডি) *' : 'User ID (Gmail) *'}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      {lang === 'bn' ? 'পাসওয়ার্ড *' : 'Password *'}
                    </label>
                    <button
                      type="button"
                      onClick={() => onResetPassword(email.trim())}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline"
                    >
                      {lang === 'bn' ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot password?'}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[44px] pl-3.5 pr-10 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label="Toggle password"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {lang === 'bn' ? 'কোন দোকান / শাখায় লগইন করবেন?' : 'Login Store / Branch'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'ALL', bn: 'সকল দোকান', en: 'All Stores' },
                        { id: '1', bn: 'শাখা:১', en: 'Branch 1' },
                        { id: '2', bn: 'শাখা:২', en: 'Branch 2' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLoginScope(opt.id)}
                        className={`min-h-[38px] px-2 rounded-xl border text-xs font-extrabold transition-colors ${
                          loginScope === opt.id
                            ? opt.id === 'ALL'
                              ? 'bg-[#184453] border-[#184453] text-white'
                              : 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {lang === 'bn' ? opt.bn : opt.en}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                    {lang === 'bn'
                      ? 'মালিক সকল দোকান, শাখা:১ বা শাখা:২ নির্বাচন করতে পারবেন; ম্যানেজার ও সেলসম্যান কেবল নিজ শাখায় প্রবেশ করবেন।'
                      : 'Owners can enter All Stores, Branch 1, or Branch 2; Managers & Salesmen enter their assigned branch.'}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-xs"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? (lang === 'bn' ? 'যাচাই হচ্ছে...' : 'Signing in...') : lang === 'bn' ? 'লগইন করুন' : 'Login'}</span>
                </button>
              </form>
            )}

            {/* MODE 2: Registration Form */}
            {mode === 'register' && (
              <form onSubmit={handleRegisterSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'আপনার নাম *' : 'Full Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder={lang === 'bn' ? 'সম্পূর্ণ নাম লিখুন' : 'Full name'}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'মোবাইল নম্বর *' : 'Mobile Number *'}
                    </label>
                    <input
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'জিমেইল আইডি *' : 'Gmail ID *'}
                  </label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) *' : 'Password (min 6 chars) *'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[42px] pl-3 pr-10 rounded-xl border border-slate-200 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label="Toggle password"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {lang === 'bn' ? 'আপনার পদবি নির্বাচন করুন *' : 'Select Your Role *'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'owner', bn: 'প্রধান মালিক', en: 'Main Owner' },
                        { id: 'co_owner', bn: 'সহ-মালিক (পার্টনার)', en: 'Co-Owner' },
                        { id: 'manager', bn: 'ম্যানেজার', en: 'Manager' },
                        { id: 'salesman', bn: 'সেলসম্যান', en: 'Salesman' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setRegRole(item.id)}
                        className={`min-h-[40px] px-2 rounded-xl border text-xs font-bold transition-colors ${
                          regRole === item.id
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {lang === 'bn' ? item.bn : item.en}
                      </button>
                    ))}
                  </div>
                </div>

                {regRole === 'owner' && (
                  <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-1.5">
                    <label className="block text-xs font-bold text-rose-950 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-rose-600" />
                      <span>
                        {lang === 'bn'
                          ? 'মালিকের পুঁজি, লাভ-ক্ষতি ও ডিলিট পিন সেট করুন (৪+ সংখ্যা) *'
                          : 'Set Private Owner PIN (4+ digits) *'}
                      </span>
                    </label>
                    <input
                      type={showPass ? 'text' : 'password'}
                      inputMode="numeric"
                      required
                      minLength={4}
                      maxLength={12}
                      value={regOwnerPin}
                      onChange={(e) => setRegOwnerPin(e.target.value)}
                      placeholder="••••"
                      className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-sm font-mono font-bold tracking-widest"
                    />
                    <p className="text-[10px] text-slate-600 leading-relaxed">
                      {lang === 'bn'
                        ? 'নতুন অ্যাকাউন্ট খোলার সাথে সাথেই আপনার গোপন ৪-সংখ্যার পিন সেভ হবে। পরে দোকান সেটিংস থেকে পরিবর্তন করতে পারবেন।'
                        : 'Saved immediately for confidential profit/loss & delete security. Change anytime in Store Settings.'}
                    </p>
                    <p className="text-[10.5px] font-bold text-amber-900 bg-amber-100/90 border border-amber-300 rounded-lg px-2.5 py-1.5 leading-relaxed">
                      {lang === 'bn'
                        ? 'গুরুত্বপূর্ণ: আপনি যদি বিদ্যমান দোকানের ২য় মালিক বা পার্টনার হন, তবে "প্রধান মালিক" নয় বরং "সহ-মালিক (পার্টনার)" নির্বাচন করুন এবং প্রধান মালিকের Gmail দিন—তা না হলে আপনার আলাদা দোকান তৈরি হয়ে যাবে।'
                        : 'Important: If joining an existing shop as a 2nd Owner/Partner, choose "Co-Owner" and enter the Main Owner Gmail to share the live store.'}
                    </p>
                  </div>
                )}

                {regRole !== 'owner' && (
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5">
                    {regRole === 'co_owner' && (
                      <div className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        {lang === 'bn'
                          ? 'সহ-মালিক হিসেবে যুক্ত হলে প্রধান মালিকের একই দোকানের সব ক্রয়, বিক্রয়, স্টক ও বাকি হিসাব লাইভ দেখতে ও এন্ট্রি করতে পারবেন।'
                          : 'Co-Owners share full live purchase, sales, stock, and credit accounts with the Main Owner.'}
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'bn' ? 'কোন দোকানে কাজ করবেন? *' : 'Select Store Branch *'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setRegBranch(1)}
                          className={`min-h-[38px] rounded-xl border text-xs font-bold ${
                            regBranch === 1 ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          {lang === 'bn' ? 'শাখা ১' : 'Branch 1'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRegBranch(2)}
                          className={`min-h-[38px] rounded-xl border text-xs font-bold ${
                            regBranch === 2 ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          {lang === 'bn' ? 'শাখা ২' : 'Branch 2'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'bn' ? 'প্রধান মালিকের (অ্যাডমিন) জিমেইল আইডি *' : 'Main Owner / Admin Gmail *'}
                      </label>
                      <input
                        type="email"
                        required
                        value={regOwnerEmail}
                        onChange={(e) => setRegOwnerEmail(e.target.value)}
                        placeholder="owner@gmail.com"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-sm"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {loading
                      ? lang === 'bn'
                        ? 'রেজিস্টার হচ্ছে...'
                        : 'Registering...'
                      : regRole === 'owner'
                      ? lang === 'bn'
                        ? 'মালিক (গ্রুপ অ্যাডমিন) হিসেবে চালু করুন'
                        : 'Register as Owner (Admin)'
                      : regRole === 'co_owner'
                      ? lang === 'bn'
                        ? 'সহ-মালিক হিসেবে আবেদন পাঠান'
                        : 'Request Co-Owner Live Sync'
                      : lang === 'bn'
                      ? 'রেজিস্টার ও অ্যাডমিনের কাছে অনুমোদন পাঠান'
                      : 'Register & Request Admin Approval'}
                  </span>
                </button>
              </form>
            )}

            {/* MODE 3: Approve Admin / Approval Code Login */}
            {mode === 'approve_admin' && (
              <form onSubmit={handleApproveSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ইউজার আইডি (জিমেইল আইডি) *' : 'User ID (Gmail) *'}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'পাসওয়ার্ড *' : 'Password *'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[44px] pl-3.5 pr-10 rounded-xl border border-slate-200 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label="Toggle password"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'অ্যাডমিন অ্যাপ্রুভাল কোড (ম্যানেজার/সেলসম্যানের জন্য)' : 'Admin Approval Code (For Staff)'}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={approvalCode}
                      onChange={(e) => setApprovalCode(e.target.value.toUpperCase())}
                      placeholder="MS-4829"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm font-mono uppercase tracking-wider"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {lang === 'bn'
                      ? 'মালিক আপনার অনুরোধ অ্যাপ্রুভ করলে যে কোডটি দেবে তা লিখুন (মালিক হলে কোড খালি রাখুন)।'
                      : 'Enter the code approved by Owner (leave blank if signing in as Owner/Admin).'}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {loading
                      ? lang === 'bn'
                        ? 'যাচাই হচ্ছে...'
                        : 'Verifying...'
                      : lang === 'bn'
                      ? 'অ্যাপ্রুভাল যাচাই ও প্রবেশ করুন'
                      : 'Verify Code & Sign In'}
                  </span>
                </button>
              </form>
            )}

            {/* Action Stack Below Form: Login -> Register -> Approve Admin */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              {mode !== 'login' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Lock className="w-4 h-4 text-emerald-600" />
                  <span>{lang === 'bn' ? 'ইউজার আইডি ও পাসওয়ার্ড লগইন' : 'Back to User ID & Password Login'}</span>
                </button>
              )}

              {mode !== 'register' && (
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="w-full min-h-[44px] px-4 rounded-xl border border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900 text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'রেজিস্টার (নতুন একাউন্ট তৈরি করুন)' : 'Register (Create Account)'}</span>
                </button>
              )}

              {mode !== 'approve_admin' && (
                <button
                  type="button"
                  onClick={() => switchMode('approve_admin')}
                  className="w-full min-h-[44px] px-4 rounded-xl border border-indigo-300 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-900 text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'অ্যাপ্রুভ অ্যাডমিন (কোড দিয়ে প্রবেশ)' : 'Approve Admin (Code Login)'}</span>
                </button>
              )}

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed space-y-1">
                <div className="font-bold text-slate-800">
                  {lang === 'bn' ? 'প্রবেশ করার নিয়ম:' : 'How to Enter:'}
                </div>
                <div>
                  {lang === 'bn'
                    ? '১. অ্যাপ অ্যাডমিন ও মালিক: প্রথমবার "রেজিস্টার" থেকে "মালিক (অ্যাডমিন)" সিলেক্ট করে একাউন্ট খুললেই ২টি দোকান চালু হয়ে যাবে।'
                    : '1. Developer / Owner: First register once selecting "Owner (Admin)" to initialize both stores.'}
                </div>
                <div>
                  {lang === 'bn'
                    ? '২. ম্যানেজার ও সেলসম্যান: "রেজিস্টার" করলে মালিকের কাছে নোটিফিকেশন যাবে—মালিকের দেওয়া কোড দিয়ে "অ্যাপ্রুভ অ্যাডমিন" থেকে প্রবেশ করবেন।'
                    : '2. Manager / Salesman: Register to notify the Owner, then enter using the approval code.'}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <AppFooter />
    </div>
  );
};
