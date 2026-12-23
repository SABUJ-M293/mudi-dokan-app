import React, { useEffect, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, Calendar, Search, Receipt } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Language, PublicCustomer, PublicProfile, PublicVoucher } from '../types';
import { formatMoney } from '../i18n';
import { VoucherModal, PrintableVoucher } from './VoucherModal';
import { STORE_BRAND } from '../constants/storeBranding';

interface Props {
  shopId: string;
  lang: Language;
  onSetLang: (lang: Language) => void;
  onExitPortal: () => void;
}

export const CustomerPortalView: React.FC<Props> = ({ shopId, lang, onSetLang, onExitPortal }) => {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [customers, setCustomers] = useState<PublicCustomer[]>([]);
  const [vouchers, setVouchers] = useState<PublicVoucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<PublicCustomer | null>(null);
  const [activeVoucher, setActiveVoucher] = useState<PrintableVoucher | null>(null);

  useEffect(() => {
    let unsubCust = () => {};
    let unsubVouch = () => {};

    async function loadPortal() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const profRef = doc(db, 'stores', shopId, 'publicProfile', 'info');
        const profSnap = await getDoc(profRef);
        if (!profSnap.exists() || !profSnap.data()?.publicPortalEnabled) {
          setErrorMsg(
            lang === 'bn'
              ? 'এই দোকানের কাস্টমার পোর্টালটি বন্ধ আছে অথবা Shop ID সঠিক নয়।'
              : 'Customer portal is disabled for this store or Shop ID is invalid.'
          );
          setLoading(false);
          return;
        }
        setProfile(profSnap.data() as PublicProfile);

        const custQ = query(
          collection(db, 'stores', shopId, 'publicCustomers'),
          where('portalPublic', '==', true)
        );
        unsubCust = onSnapshot(
          custQ,
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicCustomer, 'id'>) }));
            setCustomers(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `stores/${shopId}/publicCustomers`)
        );

        const vouchQ = query(
          collection(db, 'stores', shopId, 'publicVouchers'),
          where('portalPublic', '==', true)
        );
        unsubVouch = onSnapshot(
          vouchQ,
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicVoucher, 'id'>) }));
            setVouchers(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `stores/${shopId}/publicVouchers`)
        );
      } catch (err) {
        setErrorMsg(
          lang === 'bn'
            ? 'তথ্য লোড করা যায়নি। অনুগ্রহ করে Shop ID পরীক্ষা করুন।'
            : 'Unable to load store portal. Please check the Shop ID.'
        );
      } finally {
        setLoading(false);
      }
    }

    loadPortal();
    return () => {
      unsubCust();
      unsubVouch();
    };
  }, [shopId, lang]);

  const filtered = customers.filter(
    (c) => !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.maskedPhone.includes(search)
  );

  const selectedVouchers = selectedCustomer
    ? vouchers
        .filter((v) => v.customerId === selectedCustomer.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onExitPortal}
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{lang === 'bn' ? 'ফিরে যান' : 'Back'}</span>
          </button>
          <img
            src={STORE_BRAND.logoUrl}
            alt="মা-বাবার দোয়া জেনারেল স্টোর"
            className="w-9 h-9 rounded-xl bg-white p-0.5 object-contain border border-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
              <span>{profile ? (lang === 'bn' ? profile.name : profile.nameEn || profile.name) : 'মা-বাবার দোয়া জেনারেল স্টোর'}</span>
            </div>
            {profile?.area && <div className="text-[11px] text-slate-500 truncate">{profile.area}</div>}
          </div>
        </div>
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 shrink-0">
          <button
            onClick={() => onSetLang('bn')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md ${lang === 'bn' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            বাংলা
          </button>
          <button
            onClick={() => onSetLang('en')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md ${lang === 'en' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            EN
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-5">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'দোকানের হিসাব লোড হচ্ছে...' : 'Loading store khata...'}
          </div>
        ) : errorMsg ? (
          <div className="bg-white border border-red-200 rounded-2xl p-8 text-center space-y-3">
            <div className="text-sm font-semibold text-red-600">{errorMsg}</div>
            <button onClick={onExitPortal} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
              {lang === 'bn' ? 'লগইন স্ক্রিনে ফিরুন' : 'Return to Login'}
            </button>
          </div>
        ) : (
          <>
            {/* Payment Info Banner */}
            {(profile?.bkashNumber || profile?.nagadNumber) && (
              <div className="bg-indigo-600 text-white rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold opacity-90">
                    {lang === 'bn' ? 'বাকি পরিশোধের পেমেন্ট নম্বর' : 'Payment Numbers'}
                  </div>
                  <div className="text-sm font-bold mt-0.5 tabular-nums">
                    {profile.bkashNumber ? `bKash: ${profile.bkashNumber}` : ''}{' '}
                    {profile.nagadNumber ? `· Nagad: ${profile.nagadNumber}` : ''}
                  </div>
                </div>
                <div className="text-xs opacity-90">
                  {lang === 'bn' ? 'আপনার নামের উপর ক্লিক করে তারিখ-ভিত্তিক বাজার দেখুন' : 'Tap your name to view date-wise bills'}
                </div>
              </div>
            )}

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'bn' ? 'আপনার নাম লিখে খুঁজুন...' : 'Search by customer name...'}
                className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-sm"
              />
            </div>

            {/* Customer Cards */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  {lang === 'bn' ? 'কোনো কাস্টমার পাওয়া যায়নি' : 'No customers found'}
                </div>
              ) : (
                filtered.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCustomer(c)}
                    className="w-full text-left p-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{c.name}</div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {c.maskedPhone} {c.dueDate && c.due > 0 ? `· ${lang === 'bn' ? 'পরিশোধের তারিখ' : 'Due Date'}: ${c.dueDate}` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'বর্তমান বাকি' : 'Due'}</div>
                      <div className={`text-sm font-bold tabular-nums ${c.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                        {formatMoney(c.due)}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </main>

      {/* Customer Date-Wise Bills Modal */}
      {selectedCustomer && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedCustomer(null)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[88vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">{selectedCustomer.name}</h3>
                <div className="text-xs text-slate-500 tabular-nums">{selectedCustomer.maskedPhone}</div>
              </div>
              <button onClick={() => setSelectedCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'মোট বাজার' : 'Purchased'}</div>
                  <div className="text-sm font-bold tabular-nums">{formatMoney(selectedCustomer.totalPurchased)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] text-emerald-700">{lang === 'bn' ? 'মোট জমা' : 'Paid'}</div>
                  <div className="text-sm font-bold text-emerald-700 tabular-nums">{formatMoney(selectedCustomer.totalPaid)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200">
                  <div className="text-[11px] text-red-700">{lang === 'bn' ? 'বাকি' : 'Due'}</div>
                  <div className="text-sm font-bold text-red-600 tabular-nums">{formatMoney(selectedCustomer.due)}</div>
                </div>
              </div>

              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-indigo-600" />
                <span>{lang === 'bn' ? 'তারিখ-ভিত্তিক বাজার ও ভাউচার' : 'Date-wise Purchases & Vouchers'}</span>
              </div>

              <div className="space-y-2.5">
                {selectedVouchers.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-6">
                    {lang === 'bn' ? 'কোনো ভাউচার পাওয়া যায়নি' : 'No vouchers available'}
                  </div>
                ) : (
                  selectedVouchers.map((v) => (
                    <div key={v.id} className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-bold text-slate-900 tabular-nums">{v.date} · <span className="font-mono">{v.invoiceNo}</span></div>
                          <div className="text-[11px] text-slate-500">
                            {v.items.map((i) => `${i.name} (${i.qty} ${i.unit})`).join(', ')}
                          </div>
                        </div>
                        <button
                          onClick={() => setActiveVoucher(v)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold flex items-center gap-1 shrink-0"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'ভাউচার' : 'Voucher'}</span>
                        </button>
                      </div>
                      <div className="flex justify-between text-xs pt-1 border-t border-slate-100 tabular-nums">
                        <span>{lang === 'bn' ? 'মোট' : 'Total'}: <strong>{formatMoney(v.total)}</strong></span>
                        <span className="text-emerald-700">{lang === 'bn' ? 'জমা' : 'Paid'}: {formatMoney(v.paid)}</span>
                        {v.due > 0 && <span className="text-red-600 font-bold">{lang === 'bn' ? 'বাকি' : 'Due'}: {formatMoney(v.due)}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeVoucher && profile && (
        <VoucherModal
          voucher={activeVoucher}
          store={{
            name: profile.name,
            nameEn: profile.nameEn,
            phone: profile.bkashNumber || '',
            address: profile.area || '',
          }}
          lang={lang}
          onClose={() => setActiveVoucher(null)}
          onToast={() => {}}
        />
      )}

      <footer className="text-center text-xs text-slate-500 py-4">
        App Developed by <span className="font-semibold text-slate-700">SABUJ MAHMUD</span>
      </footer>
    </div>
  );
};
