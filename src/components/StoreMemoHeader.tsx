import React from 'react';
import { Language, StoreConfig } from '../types';
import { formatMemoPhones, STORE_BRAND } from '../constants/storeBranding';

interface Props {
  store: Pick<StoreConfig, 'name' | 'nameEn' | 'phone' | 'address'>;
  lang: Language;
  memoLabel: string;
  accentTone?: 'emerald' | 'red' | 'slate';
  compact?: boolean;
}

export const StoreMemoHeader: React.FC<Props> = ({
  store,
  lang,
  memoLabel,
  accentTone = 'emerald',
  compact = false,
}) => {
  const rawTitle = lang === 'bn' ? store.name : store.nameEn || store.name;
  const branchSuffixMatch = rawTitle.match(/—\s*(.+)$/);
  const branchSuffix = branchSuffixMatch ? branchSuffixMatch[1].trim() : '';
  const mainTitle = lang === 'bn' ? STORE_BRAND.nameBn : STORE_BRAND.nameEn;

  const badgeBg =
    accentTone === 'red'
      ? 'bg-rose-900 text-white'
      : accentTone === 'slate'
      ? 'bg-slate-900 text-white'
      : 'bg-emerald-800 text-white';

  return (
    <div className="text-center border-b border-dashed border-slate-300 pb-3 space-y-1.5">
      <div className="text-[10px] font-semibold text-slate-600">
        {lang === 'bn' ? STORE_BRAND.bismillahBn : STORE_BRAND.bismillahEn}
      </div>

      <div className="flex justify-center">
        <span className={`inline-block px-3 py-0.5 rounded-full text-[11px] font-extrabold tracking-wide ${badgeBg}`}>
          {memoLabel}
        </span>
      </div>

      <div className="flex items-center justify-center gap-2.5 pt-0.5">
        <img
          src={STORE_BRAND.logoUrl}
          alt={mainTitle}
          className={`${compact ? 'w-10 h-10' : 'w-12 h-12'} rounded-xl object-contain bg-white border border-slate-200 p-0.5 shrink-0`}
        />
        <div className="text-left min-w-0">
          <div className={`${compact ? 'text-sm' : 'text-base sm:text-lg'} font-extrabold text-slate-900 leading-tight`}>
            {rawTitle.includes(STORE_BRAND.nameBn) || rawTitle.includes(STORE_BRAND.nameEn) ? mainTitle : rawTitle}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
            <span className="inline-block px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
              {lang === 'bn' ? STORE_BRAND.proprietorBn : STORE_BRAND.proprietorEn}
            </span>
            {branchSuffix && (
              <span className="text-[10px] font-bold text-emerald-800">· {branchSuffix}</span>
            )}
          </div>
        </div>
      </div>

      <p className="text-[10px] text-slate-600 leading-snug max-w-md mx-auto">
        {lang === 'bn' ? STORE_BRAND.taglineBn : STORE_BRAND.taglineEn}
      </p>

      <div className="text-[11px] font-semibold text-slate-700 leading-snug">
        {store.address || (lang === 'bn' ? STORE_BRAND.addressBn : STORE_BRAND.addressEn)}
      </div>

      <div className="text-[11px] font-bold text-slate-900 tabular-nums">
        {formatMemoPhones(store.phone, lang)}
      </div>
    </div>
  );
};
