import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldAlert, X } from 'lucide-react';
import { Language } from '../types';
import { bnToEnDigits } from '../utils/numberInput';

interface Props {
  open: boolean;
  title?: string;
  description?: string;
  expectedPin: string;
  lang: Language;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const PinConfirmModal: React.FC<Props> = ({
  open,
  title,
  description,
  expectedPin,
  lang,
  onConfirm,
  onCancel,
}) => {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setPin('');
      setError('');
      setShowPin(false);
      setSubmitting(false);
    }
  }, [open]);

  if (!open) return null;

  const targetPin = bnToEnDigits((expectedPin || '').trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!targetPin) {
      setError(
        lang === 'bn'
          ? 'দোকান সেটিংস ও পিন থেকে আগে মালিকের ৪-সংখ্যার পিন সেট করুন।'
          : 'Please set Owner PIN first in Store Settings & PIN.'
      );
      return;
    }
    if (bnToEnDigits(pin.trim()) !== targetPin) {
      setError(
        lang === 'bn'
          ? 'ভুল সিকিউরিটি পিন! মালিকের পুঁজি ও লাভের গোপন পিন দিন।'
          : 'Incorrect Owner PIN! Enter the private Owner PIN.'
      );
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onCancel}
    >
      <div
        className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border-2 border-rose-200 overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-gradient-to-r from-rose-700 to-red-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <h3 className="text-sm font-bold">
              {title || (lang === 'bn' ? 'ডিলিট সিকিউরিটি যাচাই' : 'Security PIN Required')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            {description ||
              (lang === 'bn'
                ? 'এই তথ্যটি স্থায়ীভাবে ডিলিট করতে মালিকের পুঁজি ও লাভ-ক্ষতি সিকিউরিটি পিন কোড দিন।'
                : 'Enter the Owner Capital & P&L Security PIN to permanently delete this record.')}
          </p>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-rose-600" />
              <span>{lang === 'bn' ? 'মালিকের পুঁজি ও লাভ পিন কোড *' : 'Owner Security PIN *'}</span>
            </label>
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoFocus
                required
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError('');
                }}
                placeholder="••••"
                className="w-full min-h-[44px] pl-3 pr-10 rounded-xl border-2 border-slate-200 focus:border-rose-500 focus:outline-none text-center tracking-widest text-base font-bold"
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                aria-label="Toggle PIN visibility"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {error && <p className="mt-1.5 text-xs font-bold text-red-600">{error}</p>}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-400 text-white text-xs font-bold"
            >
              {submitting
                ? '...'
                : lang === 'bn'
                ? 'যাচাই করে ডিলিট করুন'
                : 'Verify & Delete'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
