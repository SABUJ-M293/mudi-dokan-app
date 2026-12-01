import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Language, StoreConfig } from '../types';
import { bnToEnDigits } from '../utils/numberInput';

interface Props {
  store: StoreConfig;
  allStores?: StoreConfig[];
  lang: Language;
  onClose: () => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const StoreSettingsModal: React.FC<Props> = ({ store, allStores = [], lang, onClose, onToast }) => {
  const isDefaultSeedPin =
    (store.ownerPin || '') === '1234' &&
    localStorage.getItem(`mudi_pin_configured_${store.ownerUid}`) !== '1';

  const [name, setName] = useState(store.name);
  const [nameEn, setNameEn] = useState(store.nameEn || '');
  const [phone, setPhone] = useState(store.phone);
  const [address, setAddress] = useState(store.address);
  const [ownerPin, setOwnerPin] = useState(isDefaultSeedPin ? '' : store.ownerPin || '');
  const [showPin, setShowPin] = useState(false);
  const [syncAllBranchesPin, setSyncAllBranchesPin] = useState(true);
  const [bkash, setBkash] = useState(store.bkashNumber || '');
  const [nagad, setNagad] = useState(store.nagadNumber || '');
  const [saving, setSaving] = useState(false);

  const ownedBranches = allStores.filter((s) => s.ownerUid === store.ownerUid && s.id !== store.id);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = bnToEnDigits(ownerPin.trim());
    if (cleanPin.length < 4 || cleanPin.length > 12) {
      onToast(
        lang === 'bn' ? 'কমপক্ষে ৪ সংখ্যার মালিকের পিন দিন (সর্বোচ্চ ১২)' : 'Owner PIN must be 4–12 characters',
        'warning'
      );
      return;
    }
    if (saving) return;
    setSaving(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id), {
      name: name.trim(),
      nameEn: nameEn.trim(),
      phone: phone.trim(),
      address: address.trim(),
      ownerPin: cleanPin,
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

    if (syncAllBranchesPin && ownedBranches.length > 0) {
      ownedBranches.forEach((other) => {
        batch.update(doc(db, 'stores', other.id), {
          ownerPin: cleanPin,
          updatedAt: ts,
        });
      });
    }

    try {
      await batch.commit();
      localStorage.setItem(`mudi_pin_configured_${store.ownerUid}`, '1');
      onClose();
      onToast(lang === 'bn' ? 'দোকানের তথ্য ও মালিকের পিন সংরক্ষণ হয়েছে' : 'Store settings & Owner PIN saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {lang === 'bn' ? 'দোকান সেটিংস ও মালিকের পিন' : 'Store Settings & Owner PIN'}
          </h3>
          <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দোকানের নাম (বাংলা) *' : 'Store Name (Bangla) *'}
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দোকানের নাম (English)' : 'Store Name (English)'}
            </label>
            <input
              type="text"
              maxLength={120}
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'দোকানের মোবাইল *' : 'Phone *'}
              </label>
              <input
                type="tel"
                required
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-rose-600" />
                <span>{lang === 'bn' ? 'মালিকের প্রাইভেট পিন (৪+ সংখ্যা) *' : 'Owner Private PIN (4+ digits) *'}</span>
              </label>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={12}
                  value={ownerPin}
                  onChange={(e) => setOwnerPin(e.target.value)}
                  placeholder="••••"
                  className="w-full min-h-[42px] pl-3 pr-10 rounded-xl border border-rose-200 focus:border-rose-500 focus:outline-none text-sm font-mono tracking-widest font-bold"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                  aria-label="Toggle PIN visibility"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                {lang === 'bn'
                  ? 'মালিকের পুঁজি, লাভ-ক্ষতি ও যেকোনো ডিলিট যাচাইয়ের গোপন পিন'
                  : 'Private PIN for capital, P&L & delete verification'}
              </p>
            </div>
          </div>

          {ownedBranches.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={syncAllBranchesPin}
                onChange={(e) => setSyncAllBranchesPin(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>
                {lang === 'bn'
                  ? 'সব শাখায় (শাখা ১ ও ২) একই মালিকের পিন সেট করুন'
                  : 'Apply same Owner PIN across all owned branches'}
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দোকানের ঠিকানা *' : 'Address *'}
            </label>
            <input
              type="text"
              required
              maxLength={240}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">bKash Number (QR)</label>
              <input
                type="tel"
                maxLength={30}
                value={bkash}
                onChange={(e) => setBkash(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nagad Number (QR)</label>
              <input
                type="tel"
                maxLength={30}
                value={nagad}
                onChange={(e) => setNagad(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button type="submit" disabled={saving} className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
              {saving ? '...' : lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
