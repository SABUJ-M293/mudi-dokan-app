import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface Props {
  imageUrl?: string;
  name: string;
  category: string;
  company?: string;
  packBadge?: string;
  accentBg?: string;
  isCustomImage?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

interface BrandVisualStyle {
  brandLabel: string;
  headerBg: string;
  bodyBg: string;
  textColor: string;
}

function detectBrandVisual(name: string, company = '', category = ''): BrandVisualStyle {
  const hay = `${name} ${company}`.toLowerCase();

  if (hay.includes('রাঁধুনি') || hay.includes('radhuni')) {
    if (hay.includes('হলুদ') || hay.includes('turmeric')) {
      return { brandLabel: 'রাঁধুনি', headerBg: 'bg-red-700', bodyBg: 'bg-amber-400', textColor: 'text-red-950' };
    }
    if (hay.includes('মরিচ') || hay.includes('chilli')) {
      return { brandLabel: 'রাঁধুনি', headerBg: 'bg-red-900', bodyBg: 'bg-red-500', textColor: 'text-white' };
    }
    if (hay.includes('ধনিয়া') || hay.includes('coriander')) {
      return { brandLabel: 'রাঁধুনি', headerBg: 'bg-emerald-800', bodyBg: 'bg-emerald-400', textColor: 'text-emerald-950' };
    }
    return { brandLabel: 'রাঁধুনি', headerBg: 'bg-red-700', bodyBg: 'bg-orange-200', textColor: 'text-red-950' };
  }
  if (hay.includes('রূপচাঁদা') || hay.includes('rupchanda')) {
    return { brandLabel: 'রূপচাঁদা', headerBg: 'bg-red-700', bodyBg: 'bg-yellow-300', textColor: 'text-amber-950' };
  }
  if (hay.includes('এসিআই') || hay.includes('aci')) {
    return { brandLabel: 'ACI', headerBg: 'bg-blue-800', bodyBg: 'bg-sky-200', textColor: 'text-blue-950' };
  }
  if (hay.includes('তীর') || hay.includes('teer')) {
    return { brandLabel: 'তীর', headerBg: 'bg-blue-700', bodyBg: 'bg-amber-200', textColor: 'text-blue-950' };
  }
  if (hay.includes('ফ্রেশ') || hay.includes('fresh')) {
    return { brandLabel: 'ফ্রেশ', headerBg: 'bg-sky-800', bodyBg: 'bg-cyan-100', textColor: 'text-sky-950' };
  }
  if (hay.includes('প্রাণ') || hay.includes('pran')) {
    return { brandLabel: 'PRAN', headerBg: 'bg-red-600', bodyBg: 'bg-emerald-100', textColor: 'text-red-950' };
  }
  if (hay.includes('পুষ্টি') || hay.includes('pusti')) {
    return { brandLabel: 'পুষ্টি', headerBg: 'bg-amber-700', bodyBg: 'bg-yellow-200', textColor: 'text-amber-950' };
  }
  if (hay.includes('বসুন্ধরা') || hay.includes('bashundhara')) {
    return { brandLabel: 'বসুন্ধরা', headerBg: 'bg-indigo-800', bodyBg: 'bg-indigo-100', textColor: 'text-indigo-950' };
  }
  if (hay.includes('প্যারাসুট') || hay.includes('parachute')) {
    return { brandLabel: 'Parachute', headerBg: 'bg-blue-700', bodyBg: 'bg-blue-500', textColor: 'text-white' };
  }
  if (hay.includes('জুঁই') || hay.includes('jui')) {
    return { brandLabel: 'জুঁই', headerBg: 'bg-teal-700', bodyBg: 'bg-teal-200', textColor: 'text-teal-950' };
  }
  if (hay.includes('হাসনাহেনা') || hay.includes('hasnahena')) {
    return { brandLabel: 'হাসনাহেনা', headerBg: 'bg-purple-800', bodyBg: 'bg-purple-200', textColor: 'text-purple-950' };
  }
  if (hay.includes('কুমারিকা') || hay.includes('kumarika') || hay.includes('আমলা') || hay.includes('amla')) {
    return { brandLabel: 'Herbal', headerBg: 'bg-green-800', bodyBg: 'bg-emerald-200', textColor: 'text-green-950' };
  }
  if (hay.includes('লাক্স') || hay.includes('lux')) {
    return { brandLabel: 'LUX', headerBg: 'bg-rose-700', bodyBg: 'bg-pink-200', textColor: 'text-rose-950' };
  }
  if (hay.includes('লাইফবয়') || hay.includes('lifebuoy')) {
    return { brandLabel: 'Lifebuoy', headerBg: 'bg-red-700', bodyBg: 'bg-red-200', textColor: 'text-red-950' };
  }
  if (hay.includes('ডেটল') || hay.includes('dettol')) {
    return { brandLabel: 'Dettol', headerBg: 'bg-emerald-800', bodyBg: 'bg-emerald-200', textColor: 'text-emerald-950' };
  }
  if (hay.includes('স্যাভলন') || hay.includes('savlon')) {
    return { brandLabel: 'Savlon', headerBg: 'bg-orange-600', bodyBg: 'bg-amber-100', textColor: 'text-orange-950' };
  }
  if (hay.includes('সার্ফ') || hay.includes('surf')) {
    return { brandLabel: 'Surf', headerBg: 'bg-blue-800', bodyBg: 'bg-sky-300', textColor: 'text-blue-950' };
  }
  if (hay.includes('রিন') || hay.includes('rin')) {
    return { brandLabel: 'Rin', headerBg: 'bg-cyan-700', bodyBg: 'bg-cyan-200', textColor: 'text-cyan-950' };
  }
  if (hay.includes('হুইল') || hay.includes('wheel')) {
    return { brandLabel: 'Wheel', headerBg: 'bg-green-700', bodyBg: 'bg-lime-200', textColor: 'text-green-950' };
  }
  if (hay.includes('সানসিল্ক') || hay.includes('sunsilk')) {
    return { brandLabel: 'Sunsilk', headerBg: 'bg-pink-700', bodyBg: 'bg-fuchsia-200', textColor: 'text-pink-950' };
  }
  if (hay.includes('কোক') || hay.includes('coca') || hay.includes('মোজো') || hay.includes('mojo')) {
    return { brandLabel: 'COLA', headerBg: 'bg-red-800', bodyBg: 'bg-red-600', textColor: 'text-white' };
  }
  if (hay.includes('স্প্রাইট') || hay.includes('sprite') || hay.includes('সেভেন') || hay.includes('7up')) {
    return { brandLabel: 'Lime', headerBg: 'bg-emerald-700', bodyBg: 'bg-green-400', textColor: 'text-emerald-950' };
  }
  if (hay.includes('ইস্পাহানি') || hay.includes('ispahani')) {
    return { brandLabel: 'ইস্পাহানি', headerBg: 'bg-emerald-900', bodyBg: 'bg-emerald-200', textColor: 'text-emerald-950' };
  }
  if (hay.includes('অলিম্পিক') || hay.includes('olympic')) {
    return { brandLabel: 'Olympic', headerBg: 'bg-orange-700', bodyBg: 'bg-amber-200', textColor: 'text-orange-950' };
  }
  if (hay.includes('ম্যাগি') || hay.includes('maggi')) {
    return { brandLabel: 'Maggi', headerBg: 'bg-red-700', bodyBg: 'bg-yellow-300', textColor: 'text-red-950' };
  }
  if (hay.includes('হরলিক্স') || hay.includes('horlicks')) {
    return { brandLabel: 'Horlicks', headerBg: 'bg-blue-900', bodyBg: 'bg-amber-200', textColor: 'text-blue-950' };
  }
  if (hay.includes('হারপিক') || hay.includes('harpic')) {
    return { brandLabel: 'Harpic', headerBg: 'bg-blue-900', bodyBg: 'bg-blue-400', textColor: 'text-white' };
  }
  if (hay.includes('ভিম') || hay.includes('vim')) {
    return { brandLabel: 'Vim', headerBg: 'bg-green-700', bodyBg: 'bg-yellow-300', textColor: 'text-green-950' };
  }
  if (hay.includes('মোল্লা') || hay.includes('molla') || hay.includes('কনফিডেন্স') || hay.includes('confidence')) {
    return { brandLabel: 'লবণ', headerBg: 'bg-cyan-800', bodyBg: 'bg-sky-200', textColor: 'text-cyan-950' };
  }
  if (hay.includes('খোলা') || hay.includes('ড্রাম') || hay.includes('দেশি')) {
    return { brandLabel: 'খোলা', headerBg: 'bg-stone-700', bodyBg: 'bg-amber-100', textColor: 'text-stone-900' };
  }

  switch (category) {
    case 'rice':
    case 'lentils':
    case 'flour':
      return { brandLabel: 'পণ্য', headerBg: 'bg-amber-700', bodyBg: 'bg-amber-100', textColor: 'text-amber-950' };
    case 'oil':
    case 'spices':
      return { brandLabel: 'তেল/মসলা', headerBg: 'bg-orange-700', bodyBg: 'bg-yellow-200', textColor: 'text-orange-950' };
    case 'hair_oil':
    case 'soap':
    case 'shampoo':
    case 'toothpaste':
      return { brandLabel: 'কেয়ার', headerBg: 'bg-purple-700', bodyBg: 'bg-purple-100', textColor: 'text-purple-950' };
    default:
      return { brandLabel: 'মুদি', headerBg: 'bg-[#184453]', bodyBg: 'bg-slate-100', textColor: 'text-slate-900' };
  }
}

export const ProductThumb: React.FC<Props> = ({
  imageUrl,
  name,
  category,
  company,
  packBadge,
  isCustomImage = false,
  size = 'md',
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [imageUrl]);

  const customSrc = isCustomImage && !imgError && imageUrl && imageUrl.trim() ? imageUrl.trim() : '';
  const visual = detectBrandVisual(name, company, category);
  const shortProductText = name.replace(/\([^)]*\)/g, '').trim().slice(0, 12) || 'পণ্য';

  const sizeClasses =
    size === 'sm'
      ? 'w-10 h-10 rounded-lg'
      : size === 'lg'
      ? 'w-14 h-14 rounded-xl'
      : 'w-12 h-12 rounded-xl';

  if (customSrc) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center ${sizeClasses}`}
      >
        <img
          src={customSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-slate-300/80 ${visual.bodyBg} flex flex-col justify-between shadow-xs ${sizeClasses}`}
    >
      <div
        className={`${visual.headerBg} text-white text-[8px] font-extrabold text-center leading-tight py-0.5 px-0.5 truncate`}
      >
        {visual.brandLabel}
      </div>
      <div
        className={`flex-1 flex items-center justify-center px-0.5 text-center leading-none ${visual.textColor}`}
      >
        {size === 'sm' ? (
          <Package className="w-3.5 h-3.5 opacity-80" />
        ) : (
          <span className="text-[8.5px] font-extrabold line-clamp-2 break-words">{shortProductText}</span>
        )}
      </div>
      {packBadge && size !== 'sm' && (
        <span className="text-[8.5px] font-bold text-center leading-tight py-0.5 px-0.5 truncate bg-white/95 text-slate-900 border-t border-slate-200/80">
          {packBadge}
        </span>
      )}
    </div>
  );
};
