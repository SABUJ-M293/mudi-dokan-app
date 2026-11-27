import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Calendar, Camera, Download, Edit2, MapPin, MessageSquare, Plus, Receipt, Search, Wallet } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Customer, CustomerPayment, Language, Sale, StoreConfig } from '../types';
import { formatMoney, formatPhoneForWA, generateDocId, getTodayISO, maskPhone } from '../i18n';
import { exportCustomerExcel } from '../utils/exportUtils';
import { resolveCustomerIdentity, saveCustomerMetaOverride, suggestNextSerialNo } from '../utils/customerMeta';
import { CustomerPhotoModal } from './CustomerPhotoModal';

interface Props {
  store: StoreConfig;
  customers: Customer[];
  sales: Sale[];
  payments: CustomerPayment[];
  lang: Language;
  onOpenVoucher: (sale: Sale) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const CustomersView: React.FC<Props> = ({
  store,
  customers,
  sales,
  payments,
  lang,
  onOpenVoucher,
  onToast,
}) => {
  const today = getTodayISO(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'credit' | 'cash' | 'overdue'>('all');
  const [activeCustomer, setActiveCustomer] = useState<Customer | null>(null);
  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);
  const [reminderCustomer, setReminderCustomer] = useState<Customer | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [photoModalMode, setPhotoModalMode] = useState<'form' | { customer: Customer } | null>(null);
  const [, setMetaVersion] = useState(0);

  // Add / Edit customer state
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddr, setCAddr] = useState('');
  const [cSerial, setCSerial] = useState('');
  const [cPhoto, setCPhoto] = useState('');
  const [cType, setCType] = useState<'cash' | 'credit'>('credit');
  const [cDueDate, setCDueDate] = useState(getTodayISO(7));

  // Payment collection state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNote, setPayNote] = useState('');

  // Reminder text state
  const [reminderText, setReminderText] = useState('');

  const totalDue = customers.reduce((acc, c) => acc + c.due, 0);
  const totalPelam = customers.reduce((acc, c) => acc + c.totalPaid, 0);

  const openAddCustomerModal = () => {
    setEditingCustomer(null);
    setCType('credit');
    setCSerial(suggestNextSerialNo(store.id, 'credit', customers));
    setCName('');
    setCPhone('');
    setCAddr('');
    setCPhoto('');
    setCDueDate(getTodayISO(7));
    setShowAddModal(true);
  };

  const openEditCustomerModal = (c: Customer) => {
    const ident = resolveCustomerIdentity(store.id, c, customers);
    setEditingCustomer(c);
    setCType(c.customerType);
    setCSerial(ident.serialNo);
    setCName(c.name);
    setCPhone(c.phone);
    setCAddr(c.address || '');
    setCPhoto(ident.photoUrl);
    setCDueDate(c.dueDate || getTodayISO(7));
    setShowAddModal(true);
  };

  const filtered = customers.filter((c) => {
    const ident = resolveCustomerIdentity(store.id, c, customers);
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      (c.address || '').toLowerCase().includes(q) ||
      ident.serialNo.toLowerCase().includes(q);
    if (!matchQ) return false;
    if (filter === 'credit') return c.customerType === 'credit';
    if (filter === 'cash') return c.customerType === 'cash';
    if (filter === 'overdue') return c.due > 0 && Boolean(c.dueDate && c.dueDate < today);
    return true;
  });

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];

    if (editingCustomer) {
      const custId = editingCustomer.id;
      batch.update(doc(db, 'stores', store.id, 'customers', custId), {
        name: cName.trim(),
        phone: cPhone.trim(),
        address: cAddr.trim(),
        customerType: cType,
        isTemporary: cType === 'cash',
        dueDate: cType === 'credit' ? cDueDate : '',
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', custId), {
        name: cName.trim(),
        maskedPhone: maskPhone(cPhone.trim()),
        customerType: cType,
        dueDate: cType === 'credit' ? cDueDate : '',
        updatedAt: ts,
      });
      try {
        await batch.commit();
        saveCustomerMetaOverride(store.id, custId, {
          serialNo: cSerial.trim() || resolveCustomerIdentity(store.id, editingCustomer, customers).serialNo,
          photoUrl: cPhoto,
        });
        setMetaVersion((v) => v + 1);
        setShowAddModal(false);
        setEditingCustomer(null);
        onToast(lang === 'bn' ? 'কাস্টমারের তথ্য ও ছবি আপডেট হয়েছে' : 'Customer updated');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/customers/${custId}`);
      }
      return;
    }

    const custId = generateDocId('cust');
    batch.set(doc(db, 'stores', store.id, 'customers', custId), {
      ownerUid: store.ownerUid,
      name: cName.trim(),
      phone: cPhone.trim(),
      address: cAddr.trim(),
      customerType: cType,
      isTemporary: cType === 'cash',
      dueDate: cType === 'credit' ? cDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', store.id, 'publicCustomers', custId), {
      ownerUid: store.ownerUid,
      name: cName.trim(),
      maskedPhone: maskPhone(cPhone.trim()),
      customerType: cType,
      dueDate: cType === 'credit' ? cDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      portalPublic: Boolean(store.publicPortalEnabled),
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    try {
      await batch.commit();
      saveCustomerMetaOverride(store.id, custId, {
        serialNo: cSerial.trim() || suggestNextSerialNo(store.id, cType, customers),
        photoUrl: cPhoto,
      });
      setMetaVersion((v) => v + 1);
      setShowAddModal(false);
      setCName('');
      setCPhone('');
      setCAddr('');
      setCSerial('');
      setCPhoto('');
      onToast(lang === 'bn' ? 'কাস্টমার ট্র্যাকিং নং ও ছবিসহ যুক্ত হয়েছে' : 'Customer added with tracking serial');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${custId}`);
    }
  };

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingCustomer) return;
    const amt = Math.min(payingCustomer.due, Math.max(0, parseFloat(payAmount) || 0));
    if (amt <= 0) return;

    const paymentId = generateDocId('cp');
    const ts = serverTimestamp();
    const nextPaid = Number((payingCustomer.totalPaid + amt).toFixed(2));
    const nextDue = Math.max(0, Number((payingCustomer.due - amt).toFixed(2)));
    const pType = amt >= payingCustomer.due ? 'lump' : 'partial';

    const batch = writeBatch(db);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];
    batch.set(doc(db, 'stores', store.id, 'customerPayments', paymentId), {
      ownerUid: store.ownerUid,
      customerId: payingCustomer.id,
      customerName: payingCustomer.name,
      date: today,
      amount: amt,
      paymentType: pType,
      method: payMethod,
      note: payNote.trim(),
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'customers', payingCustomer.id), {
      totalPaid: nextPaid,
      due: nextDue,
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicCustomers', payingCustomer.id), {
      totalPaid: nextPaid,
      due: nextDue,
      updatedAt: ts,
    });

    try {
      await batch.commit();
      setPayingCustomer(null);
      setPayAmount('');
      setPayNote('');
      onToast(lang === 'bn' ? 'বাকি আদায় (পেলাম) সম্পন্ন হয়েছে' : 'Payment collected!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customerPayments/${paymentId}`);
    }
  };

  const openReminder = (c: Customer) => {
    const storeName = lang === 'bn' ? store.name : store.nameEn || store.name;
    const dDate = c.dueDate || today;
    const msg =
      lang === 'bn'
        ? `আসসালামু আলাইকুম ${c.name}, "${storeName}" থেকে টালি মেসেজ। আপনার বর্তমান বাকি ${formatMoney(c.due)} টাকা (পরিশোধের তারিখ: ${dDate})। অনুগ্রহ করে সুবিধামতো সময়ে পরিশোধ করবেন। ধন্যবাদ!`
        : `Hello ${c.name}, Tally message from ${storeName}. Your due balance is ${formatMoney(c.due)} (Due Date: ${dDate}). Please clear at your convenience. Thank you!`;
    setReminderText(msg);
    setReminderCustomer(c);
  };

  // Date-wise sales for the selected customer
  const customerSalesByDate = activeCustomer
    ? sales
        .filter((s) => s.customerId === activeCustomer.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];

  const customerPaymentsList = activeCustomer
    ? payments.filter((p) => p.customerId === activeCustomer.id).sort((a, b) => b.date.localeCompare(a.date))
    : [];

  return (
    <div className="space-y-5">
      {/* TallyKhata Pelam / Dilam Header */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-emerald-600 text-white rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-semibold opacity-90">{lang === 'bn' ? 'পেলাম (মোট আদায়)' : 'Received (Pelam)'}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{formatMoney(totalPelam)}</div>
          <div className="mt-1 text-[11px] opacity-85">{lang === 'bn' ? 'নগদ ও বাকি আদায়সহ' : 'Total collected'}</div>
        </div>
        <div className="bg-red-600 text-white rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-semibold opacity-90">{lang === 'bn' ? 'দিলাম (মোট বাকি পাওনা)' : 'Due Balance (Dilam)'}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{formatMoney(totalDue)}</div>
          <div className="mt-1 text-[11px] opacity-85">
            {customers.filter((c) => c.due > 0).length} {lang === 'bn' ? 'জন কাস্টমারের কাছে পাওনা' : 'customers owe'}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'সিরিয়াল (BK-001), নাম, মোবাইল বা ঠিকানা দিয়ে খুঁজুন...'
                  : 'Search serial (BK-001), name, phone or address...'
              }
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 overflow-x-auto">
            {(
              [
                { id: 'all', bn: 'সকল', en: 'All' },
                { id: 'credit', bn: 'বাকি খাতা', en: 'Credit' },
                { id: 'cash', bn: 'নগদ কাস্টমার', en: 'Cash' },
                { id: 'overdue', bn: 'মেয়াদ উত্তীর্ণ', en: 'Overdue' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap ${
                  filter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {lang === 'bn' ? tab.bn : tab.en}
              </button>
            ))}
          </div>
        </div>
        <button
          onClick={openAddCustomerModal}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'bn' ? 'নতুন কাস্টমার' : 'Add Customer'}</span>
        </button>
      </div>

      {/* Customer List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'কোনো কাস্টমার পাওয়া যায়নি' : 'No customers found'}
          </div>
        ) : (
          filtered.map((c) => {
            const isOverdue = c.due > 0 && Boolean(c.dueDate && c.dueDate < today);
            const ident = resolveCustomerIdentity(store.id, c, customers);
            return (
              <div
                key={c.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPhotoModalMode({ customer: c })}
                    title={lang === 'bn' ? 'ছবি তুলুন / দেখুন' : 'Take / Update Photo'}
                    className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 border-2 flex items-center justify-center transition-transform hover:scale-105 ${
                      c.customerType === 'credit'
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                  >
                    {ident.photoUrl ? (
                      <img src={ident.photoUrl} alt={c.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-extrabold">{ident.initials}</span>
                    )}
                    <span className="absolute bottom-0 right-0 w-4 h-4 rounded-tl-md bg-slate-900/75 text-white flex items-center justify-center">
                      <Camera className="w-2.5 h-2.5" />
                    </span>
                  </button>

                  <div className="min-w-0">
                    <button
                      onClick={() => setActiveCustomer(c)}
                      className="text-sm font-bold text-slate-900 hover:text-emerald-700 text-left flex items-center gap-2 flex-wrap"
                    >
                      <span
                        className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold ${
                          c.customerType === 'credit'
                            ? 'bg-red-600 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {ident.serialNo}
                      </span>
                      <span>{c.name}</span>
                      <span className="text-[11px] font-medium text-slate-500">
                        · {c.customerType === 'credit' ? (lang === 'bn' ? 'বাকি খাতা' : 'Credit') : (lang === 'bn' ? 'নগদ' : 'Cash')}
                      </span>
                      {isOverdue && (
                        <span className="text-[11px] font-bold text-red-600">
                          · {lang === 'bn' ? 'মেয়াদ শেষ' : 'Overdue'}
                        </span>
                      )}
                    </button>
                    <div className="text-xs text-slate-500 tabular-nums mt-0.5 flex items-center gap-1 flex-wrap">
                      <span>{c.phone}</span>
                      {c.address && (
                        <span className="inline-flex items-center gap-0.5 text-slate-600">
                          · <MapPin className="w-3 h-3 text-slate-400" /> {c.address}
                        </span>
                      )}
                      {c.due > 0 && c.dueDate ? ` · ${lang === 'bn' ? 'তারিখ' : 'Due'}: ${c.dueDate}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
                  <div className="text-left sm:text-right mr-2">
                    <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'বাকি' : 'Due'}</div>
                    <div className={`text-sm font-bold tabular-nums ${c.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {formatMoney(c.due)}
                    </div>
                  </div>
                  {c.due > 0 && (
                    <>
                      <button
                        onClick={() => {
                          setPayingCustomer(c);
                          setPayAmount(String(c.due));
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'পেলাম' : 'Collect'}</span>
                      </button>
                      <button
                        onClick={() => openReminder(c)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'টালি মেসেজ' : 'Tally SMS'}</span>
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setPhotoModalMode({ customer: c })}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-xs font-semibold text-indigo-800 flex items-center gap-1"
                    title={lang === 'bn' ? 'ছবি তুলুন' : 'Take Photo'}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{lang === 'bn' ? 'ছবি' : 'Photo'}</span>
                  </button>
                  <button
                    onClick={() => openEditCustomerModal(c)}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1"
                    title={lang === 'bn' ? 'তথ্য ও ঠিকানা এডিট' : 'Edit'}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                  </button>
                  <button
                    onClick={() => setActiveCustomer(c)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                  >
                    {lang === 'bn' ? 'তারিখ-ভিত্তিক খাতা' : 'Date Khata'}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Customer Date-wise Market History & Per-Customer Excel Modal */}
      {activeCustomer && (() => {
        const activeIdent = resolveCustomerIdentity(store.id, activeCustomer, customers);
        return (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveCustomer(null)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setPhotoModalMode({ customer: activeCustomer })}
                  className="relative w-14 h-14 rounded-xl overflow-hidden bg-slate-100 border-2 border-emerald-200 shrink-0 flex items-center justify-center"
                >
                  {activeIdent.photoUrl ? (
                    <img src={activeIdent.photoUrl} alt={activeCustomer.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-sm font-extrabold text-slate-600">{activeIdent.initials}</span>
                  )}
                  <span className="absolute bottom-0 right-0 w-5 h-5 rounded-tl-lg bg-slate-900/80 text-white flex items-center justify-center">
                    <Camera className="w-3 h-3" />
                  </span>
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-[11px] font-bold">
                      {activeIdent.serialNo}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 truncate">{activeCustomer.name}</h3>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {activeCustomer.phone} {activeCustomer.address ? `· ${activeCustomer.address}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const target = activeCustomer;
                    setActiveCustomer(null);
                    openEditCustomerModal(target);
                  }}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                </button>
                <button
                  onClick={() =>
                    exportCustomerExcel(
                      activeCustomer,
                      sales,
                      payments,
                      lang === 'bn' ? store.name : store.nameEn || store.name,
                      lang,
                      activeIdent.serialNo
                    )
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'কাস্টমার Excel' : 'Excel'}</span>
                </button>
                <button onClick={() => setActiveCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500">{lang === 'bn' ? 'মোট বাজার' : 'Purchased'}</div>
                  <div className="text-sm font-bold tabular-nums">{formatMoney(activeCustomer.totalPurchased)}</div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] text-emerald-700">{lang === 'bn' ? 'মোট পেলাম' : 'Paid'}</div>
                  <div className="text-sm font-bold text-emerald-700 tabular-nums">{formatMoney(activeCustomer.totalPaid)}</div>
                </div>
                <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                  <div className="text-[11px] text-red-700">{lang === 'bn' ? 'বর্তমান বাকি' : 'Due'}</div>
                  <div className="text-sm font-bold text-red-600 tabular-nums">{formatMoney(activeCustomer.due)}</div>
                </div>
              </div>

              {/* Date-wise Market List & Separate Vouchers */}
              <div>
                <div className="text-xs font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-emerald-600" />
                  <span>
                    {lang === 'bn'
                      ? `তারিখ-ভিত্তিক বাজার ও আলাদা ভাউচার (${customerSalesByDate.length} দিন)`
                      : `Date-wise Market History & Vouchers (${customerSalesByDate.length})`}
                  </span>
                </div>
                <div className="space-y-3">
                  {customerSalesByDate.length === 0 ? (
                    <div className="p-4 rounded-xl border border-slate-200 text-xs text-slate-500 text-center">
                      {lang === 'bn' ? 'এখনো কোনো বাজারের এন্ট্রি নেই' : 'No purchase dates yet'}
                    </div>
                  ) : (
                    customerSalesByDate.map((s) => (
                      <div key={s.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-bold text-slate-900 tabular-nums">{s.date}</span>
                            <span className="text-xs text-slate-500 font-mono ml-2">· {s.invoiceNo}</span>
                          </div>
                          <button
                            onClick={() => onOpenVoucher(s)}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-indigo-700 flex items-center gap-1"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'ভাউচার দেখুন' : 'View Voucher'}</span>
                          </button>
                        </div>
                        <ul className="text-xs text-slate-700 space-y-1 border-t border-slate-200/70 pt-2">
                          {s.items.map((item, idx) => (
                            <li key={idx} className="flex justify-between tabular-nums">
                              <span>
                                • {item.name} ({item.qty} {item.unit} × {formatMoney(item.price)})
                              </span>
                              <span className="font-semibold">{formatMoney(item.total)}</span>
                            </li>
                          ))}
                        </ul>
                        <div className="flex justify-between text-xs pt-1.5 border-t border-slate-200/70 tabular-nums">
                          <span>{lang === 'bn' ? 'বিল' : 'Total'}: <strong>{formatMoney(s.total)}</strong></span>
                          <span className="text-emerald-700">{lang === 'bn' ? 'জমা' : 'Paid'}: {formatMoney(s.paid)}</span>
                          {s.due > 0 && <span className="text-red-600 font-bold">{lang === 'bn' ? 'বাকি' : 'Due'}: {formatMoney(s.due)}</span>}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Payment History */}
              <div>
                <div className="text-xs font-bold text-slate-900 mb-2">
                  {lang === 'bn' ? 'বাকি জমা / পেলাম ইতিহাস' : 'Payment Collection Records'} ({customerPaymentsList.length})
                </div>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {customerPaymentsList.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500 text-center">
                      {lang === 'bn' ? 'কোনো জমা রেকর্ড নেই' : 'No payment records'}
                    </div>
                  ) : (
                    customerPaymentsList.map((p) => (
                      <div key={p.id} className="px-3.5 py-2.5 flex justify-between text-xs">
                        <div>
                          <div className="font-semibold text-slate-800">{p.method} · {p.date}</div>
                          {p.note && <div className="text-[11px] text-slate-500">{p.note}</div>}
                        </div>
                        <div className="font-bold text-emerald-700 tabular-nums">+{formatMoney(p.amount)}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Collect Payment Modal */}
      {payingCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPayingCustomer(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'বাকি আদায় (পেলাম)' : 'Collect Due'} — {payingCustomer.name}
              </h3>
              <button onClick={() => setPayingCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleCollectPayment} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex justify-between text-sm">
                <span className="text-red-800 font-medium">{lang === 'bn' ? 'মোট বাকি' : 'Total Due'}</span>
                <span className="font-bold text-red-600 tabular-nums">{formatMoney(payingCustomer.due)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayAmount(String(payingCustomer.due))}
                  className="min-h-[38px] rounded-xl border border-slate-200 hover:bg-emerald-50 text-xs font-semibold"
                >
                  {lang === 'bn' ? 'এককালীন পূর্ণ পরিশোধ' : 'Full Lump-sum'}
                </button>
                <button
                  type="button"
                  onClick={() => setPayAmount('')}
                  className="min-h-[38px] rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold"
                >
                  {lang === 'bn' ? 'আংশিক পরিশোধ' : 'Partial Pay'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'জমা টাকা (৳) *' : 'Amount (৳) *'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={payingCustomer.due}
                    step="any"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'মাধ্যম' : 'Method'}
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="bKash">bKash</option>
                    <option value="Nagad">Nagad</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Note'}
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPayingCustomer(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'জমা সংরক্ষণ করুন' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tally Message / Tagada Modal */}
      {reminderCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setReminderCustomer(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'টালি তাগাদা মেসেজ' : 'Tally Due Reminder'}
              </h3>
              <button onClick={() => setReminderCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <div className="p-5 space-y-4">
              <textarea
                rows={5}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-800"
              />
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(reminderText);
                    onToast(lang === 'bn' ? 'মেসেজ কপি হয়েছে' : 'Copied!');
                  }}
                  className="min-h-[42px] px-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'কপি' : 'Copy'}
                </button>
                <a
                  href={`https://wa.me/${formatPhoneForWA(reminderCustomer.phone)}?text=${encodeURIComponent(reminderText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center"
                >
                  WhatsApp
                </a>
                <a
                  href={`sms:${encodeURIComponent(reminderCustomer.phone)}?body=${encodeURIComponent(reminderText)}`}
                  className="min-h-[42px] px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center"
                >
                  SMS
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setShowAddModal(false);
            setEditingCustomer(null);
          }}
        >
          <div
            className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {editingCustomer
                  ? lang === 'bn'
                    ? 'কাস্টমারের তথ্য ও ছবি আপডেট'
                    : 'Update Customer Details'
                  : lang === 'bn'
                  ? 'নতুন কাস্টমার যোগ করুন'
                  : 'Add Customer'}
              </h3>
              <button
                onClick={() => {
                  setShowAddModal(false);
                  setEditingCustomer(null);
                }}
                className="w-8 h-8 rounded-lg hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-3.5 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCType('cash');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'cash', customers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-xs font-bold ${cType === 'cash' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'নগদ কাস্টমার' : 'Cash Customer'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCType('credit');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'credit', customers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-xs font-bold ${cType === 'credit' ? 'bg-red-600 border-red-600 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'বাকি কাস্টমার (স্থায়ী)' : 'Credit Customer'}
                </button>
              </div>

              {/* Photo Capture + Tracking Serial */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-white border border-slate-300 shrink-0 flex items-center justify-center">
                  {cPhoto ? (
                    <img src={cPhoto} alt="Customer" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setPhotoModalMode('form')}
                      className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{cPhoto ? (lang === 'bn' ? 'ছবি বদলান' : 'Retake Photo') : lang === 'bn' ? 'ছবি তুলুন' : 'Take Photo'}</span>
                    </button>
                    {cPhoto && (
                      <button
                        type="button"
                        onClick={() => setCPhoto('')}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        {lang === 'bn' ? 'মুছুন' : 'Remove'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                      {lang === 'bn' ? 'ট্র্যাকিং সিরিয়াল নং:' : 'Tracking Serial:'}
                    </span>
                    <input
                      type="text"
                      value={cSerial}
                      onChange={(e) => setCSerial(e.target.value.toUpperCase())}
                      placeholder="BK-001"
                      className="w-28 min-h-[30px] px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'নাম *' : 'Name *'}</label>
                <input type="text" required value={cName} onChange={(e) => setCName(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মোবাইল *' : 'Phone *'}</label>
                <input type="tel" required value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="017XXXXXXXX" className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ঠিকানা (ভাউচারে দেখাবে)' : 'Address (Shown on Voucher)'}</label>
                <input type="text" value={cAddr} onChange={(e) => setCAddr(e.target.value)} placeholder={lang === 'bn' ? 'গ্রাম / মহল্লা / রোড...' : 'Village / Area / Road...'} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              {cType === 'credit' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'পরিশোধের তারিখ' : 'Due Date'}</label>
                  <input type="date" value={cDueDate} onChange={(e) => setCDueDate(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingCustomer(null);
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                  {editingCustomer ? (lang === 'bn' ? 'আপডেট করুন' : 'Update') : lang === 'bn' ? 'সংরক্ষণ' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Capture Modal (from form or directly from customer row/detail) */}
      {photoModalMode && (
        <CustomerPhotoModal
          lang={lang}
          customerName={
            photoModalMode === 'form'
              ? cName.trim() || (lang === 'bn' ? 'নতুন কাস্টমার' : 'Customer')
              : photoModalMode.customer.name
          }
          initialPhoto={
            photoModalMode === 'form'
              ? cPhoto
              : resolveCustomerIdentity(store.id, photoModalMode.customer, customers).photoUrl
          }
          onSave={(photo) => {
            if (photoModalMode === 'form') {
              setCPhoto(photo);
            } else {
              saveCustomerMetaOverride(store.id, photoModalMode.customer.id, { photoUrl: photo });
              setMetaVersion((v) => v + 1);
              onToast(
                lang === 'bn'
                  ? `${photoModalMode.customer.name}-এর ছবি সেভ হয়েছে`
                  : `Photo saved for ${photoModalMode.customer.name}`
              );
            }
            setPhotoModalMode(null);
          }}
          onClose={() => setPhotoModalMode(null)}
        />
      )}
    </div>
  );
};
