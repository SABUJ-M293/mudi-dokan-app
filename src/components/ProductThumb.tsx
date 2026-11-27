import React, { useState } from 'react';
import { Package } from 'lucide-react';
import { CATEGORY_IMAGES, getImageGroupForCategory } from '../data/bdGroceryCatalog';

interface Props {
  imageUrl?: string;
  name: string;
  category: string;
  packBadge?: string;
  accentBg?: string;
  isCustomImage?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const ProductThumb: React.FC<Props> = ({
  imageUrl,
  name,
  category,
  packBadge,
  accentBg = 'bg-emerald-100 text-emerald-900',
  isCustomImage = false,
  size = 'md',
}) => {
  const [imgError, setImgError] = useState(false);
  const fallbackImg = CATEGORY_IMAGES[getImageGroupForCategory(category)];
  const src = imgError ? fallbackImg : imageUrl || fallbackImg;

  const sizeClasses =
    size === 'sm'
      ? 'w-10 h-10 rounded-lg'
      : size === 'lg'
      ? 'w-14 h-14 rounded-xl'
      : 'w-12 h-12 rounded-xl';

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center ${sizeClasses}`}
    >
      {src ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Package className="w-5 h-5 text-slate-400" />
      )}
      {!isCustomImage && packBadge && size !== 'sm' && (
        <span
          className={`absolute bottom-0 inset-x-0 text-[9px] font-bold text-center leading-tight py-0.5 px-0.5 truncate bg-white/90 text-slate-900 border-t border-slate-200/80 ${
            accentBg.includes('bg-slate-800') ? '' : ''
          }`}
        >
          {packBadge}
        </span>
      )}
    </div>
  );
};
