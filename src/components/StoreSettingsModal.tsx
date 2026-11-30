import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Language, StoreConfig } from '../types';

interface Props {
  store: StoreConfig;
  lang: Language;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const StoreSettingsModal: React.FC<Props> = ({ store, lang, onClose, onToast }) => {
  const [name, setName] = useState(store.name);
  const [nameEn, setNameEn] = useState(store.nameEn || '');
  const [phone, setPhone] = useState(store.phone);
  const [address, setAddress] = useState(store.address);
  const [ownerPin, setOwnerPin] = useState(store.ownerPin || '1234');
  const [bkash, setBkash] = useState(store.bkashNumber || '');
  const [nagad, setNagad] = useState(store.nagadNumber || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ownerPin.trim().length < 4 || saving) return;
    setSaving(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id), {
      name: name.trim(),
      nameEn: nameEn.trim(),
      phone: phone.trim(),
      address: address.trim(),
      ownerPin: ownerPin.trim(),
      bkashNumber: bkash.trim(),
      nagadNumber: nagad.trim(),
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicProfile', 'info'), {
      name: name.trim(),
      nameEn: nameEn.trim(),
      area: address.trim(),
      bkashNumber: bkash.trim(),
      nagadNumber: nagad.trim(),
      updatedAt: ts,
    });

    try {
      await batch.commit();
      onClose();
      onToast(lang === 'bn' ? 'দোকানের তথ্য হালনাগাদ হয়েছে' : 'Store settings updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-lg max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">{lang === 'bn' ? 'দোকানের তথ্য ও মালিকের পিন' : 'Store Settings & Owner PIN'}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'দোকানের নাম (বাংলা) *' : 'Store Name (Bangla) *'}</label>
            <input type="text" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'দোকানের নাম (English)' : 'Store Name (English)'}</label>
            <input type="text" maxLength={120} value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'দোকানের মোবাইল *' : 'Phone *'}</label>
              <input type="tel" required maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মালিকের পিন (৪+ সংখ্যা) *' : 'Owner PIN *'}</label>
              <input type="text" required minLength={4} maxLength={12} value={ownerPin} onChange={(e) => setOwnerPin(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'দোকানের ঠিকানা *' : 'Address *'}</label>
            <input type="text" required maxLength={240} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">bKash Number (QR)</label>
              <input type="tel" maxLength={30} value={bkash} onChange={(e) => setBkash(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nagad Number (QR)</label>
              <input type="tel" maxLength={30} value={nagad} onChange={(e) => setNagad(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
            <button type="submit" disabled={saving} className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">{lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Changes'}</button>
          </div>
        </form>
      </div>
    </div>
  );
};
