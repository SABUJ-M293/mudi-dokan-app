import type { MasterGroceryItem } from './bdGroceryCatalog';
import { getImageGroupForCategory } from './bdGroceryCatalog';

interface BrandDef {
  bn: string;
  en: string;
  company: string;
}

interface PackDef {
  labelBn: string;
  labelEn: string;
  unit: string;
  buy: number;
  sell: number;
  badge: string;
  minStock?: number;
}

interface MatrixGroup {
  category: string;
  accentBg: string;
  productType?: 'brand' | 'local';
  brands: BrandDef[];
  variants: Array<{ bn: string; en: string; packs: PackDef[] }>;
}

const MATRIX_GROUPS: MatrixGroup[] = [
  // =========================================================================
  // 1. চাল (RICE) — Brand (~85 items) + Local (~9 items)
  // =========================================================================
  {
    category: 'rice',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'রূপচাঁদা', en: 'Rupchanda', company: 'রূপচাঁদা (BEOL)' },
      { bn: 'রাঁধুনি', en: 'Radhuni', company: 'স্কয়ার ফুড (রাঁধুনি)' },
      { bn: 'চাষী', en: 'Chashi', company: 'স্কয়ার ফুড (চাষী)' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'অভিজাত', en: 'Ovijat', company: 'অভিজাত ফুড অ্যান্ড বেভারেজ' },
      { bn: 'আড়ং', en: 'Aarong', company: 'ব্র্যাক / আড়ং' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
      { bn: 'ইফাদ', en: 'Ifad', company: 'ইফাদ মাল্টি প্রোডাক্টস' },
    ],
    variants: [
      {
        bn: 'মিনিকেট প্রিমিয়াম চাল',
        en: 'Miniket Premium Rice',
        packs: [
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 76, sell: 85, badge: '১ কেজি' },
          { labelBn: '৫ কেজি ব্যাগ', labelEn: '5kg Bag', unit: 'ব্যাগ', buy: 370, sell: 405, badge: '৫ কেজি' },
          { labelBn: '২৫ কেজি বস্তা', labelEn: '25kg Sack', unit: 'বস্তা', buy: 1750, sell: 1890, badge: '২৫ কেজি', minStock: 4 },
        ],
      },
      {
        bn: 'নাজিরশাইল চাল',
        en: 'Nazirshail Rice',
        packs: [
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 80, sell: 90, badge: '১ কেজি' },
          { labelBn: '৫ কেজি ব্যাগ', labelEn: '5kg Bag', unit: 'ব্যাগ', buy: 390, sell: 425, badge: '৫ কেজি' },
        ],
      },
      {
        bn: 'সুগন্ধি চিনিগুঁড়া পোলাও চাল',
        en: 'Chinigura Aromatic Rice',
        packs: [
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 72, sell: 82, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 140, sell: 158, badge: '১ কেজি' },
          { labelBn: '২ কেজি প্যাক', labelEn: '2kg Pack', unit: 'প্যাক', buy: 276, sell: 310, badge: '২ কেজি' },
        ],
      },
    ],
  },
  {
    category: 'rice',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'brand',
    brands: [
      { bn: 'রশিদ', en: 'Rashid', company: 'রশিদ অ্যাগ্রো ফুডস' },
      { bn: 'এরফান', en: 'Erfan', company: 'এরফান গ্রুপ' },
      { bn: 'মোজাম্মেল', en: 'Mozammel', company: 'মোজাম্মেল অটো রাইস মিলস' },
      { bn: 'স্বদেশ', en: 'Swadesh', company: 'স্বদেশ অটো রাইস মিলস' },
    ],
    variants: [
      {
        bn: 'মিনিকেট চাল',
        en: 'Miniket Rice',
        packs: [
          { labelBn: '৫ কেজি ব্যাগ', labelEn: '5kg Bag', unit: 'ব্যাগ', buy: 350, sell: 380, badge: '৫ কেজি' },
          { labelBn: '২৫ কেজি বস্তা', labelEn: '25kg Sack', unit: 'বস্তা', buy: 1690, sell: 1810, badge: '২৫ কেজি', minStock: 4 },
          { labelBn: '৫০ কেজি বস্তা', labelEn: '50kg Sack', unit: 'বস্তা', buy: 3350, sell: 3580, badge: '৫০ কেজি', minStock: 2 },
        ],
      },
      {
        bn: 'আটাশ / বিআর-২৮ চাল',
        en: 'BR-28 Rice',
        packs: [
          { labelBn: '৫ কেজি ব্যাগ', labelEn: '5kg Bag', unit: 'ব্যাগ', buy: 315, sell: 345, badge: '৫ কেজি' },
          { labelBn: '২৫ কেজি বস্তা', labelEn: '25kg Sack', unit: 'বস্তা', buy: 1520, sell: 1640, badge: '২৫ কেজি', minStock: 4 },
        ],
      },
    ],
  },
  {
    category: 'rice',
    accentBg: 'bg-stone-100 text-stone-900',
    productType: 'local',
    brands: [{ bn: 'খোলা', en: 'Loose', company: 'খোলা / দেশীয় চালকল' }],
    variants: [
      {
        bn: 'মিনিকেট সাধারণ চাল',
        en: 'Loose Miniket Regular Rice',
        packs: [
          { labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 64, sell: 72, badge: '১ কেজি' },
          { labelBn: '৫ কেজি', labelEn: '5kg', unit: 'কেজি', buy: 315, sell: 355, badge: '৫ কেজি' },
        ],
      },
      {
        bn: 'স্বর্ণা মোটা চাল',
        en: 'Loose Swarna Coarse Rice',
        packs: [
          { labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 50, sell: 58, badge: '১ কেজি' },
          { labelBn: '৫ কেজি', labelEn: '5kg', unit: 'কেজি', buy: 245, sell: 280, badge: '৫ কেজি' },
        ],
      },
      {
        bn: 'পাইজাম চাল',
        en: 'Loose Paijam Rice',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 56, sell: 64, badge: '১ কেজি' }],
      },
      {
        bn: 'কাটারিভোগ চাল',
        en: 'Loose Kataribhog Rice',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 74, sell: 84, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা চিনিগুঁড়া পোলাও চাল',
        en: 'Loose Chinigura Rice',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 118, sell: 135, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা সাদা আতপ চাল',
        en: 'Loose White Atop Rice',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 62, sell: 72, badge: '১ কেজি' }],
      },
    ],
  },

  // =========================================================================
  // 2. ডাল ও ছোলা (LENTILS & CHICKPEAS) — Brand (~64 items) + Local (~8 items)
  // =========================================================================
  {
    category: 'lentils',
    accentBg: 'bg-orange-100 text-orange-900',
    productType: 'brand',
    brands: [
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'আড়ং', en: 'Aarong', company: 'ব্র্যাক / আড়ং' },
      { bn: 'চাষী', en: 'Chashi', company: 'স্কয়ার ফুড (চাষী)' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
    ],
    variants: [
      {
        bn: 'দেশি মসুর ডাল',
        en: 'Deshi Masoor Dal',
        packs: [
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 72, sell: 82, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 140, sell: 158, badge: '১ কেজি' },
        ],
      },
      {
        bn: 'সোনা মুগ ডাল',
        en: 'Sona Mug Dal',
        packs: [
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 86, sell: 98, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 168, sell: 190, badge: '১ কেজি' },
        ],
      },
      {
        bn: 'বুটের ডাল',
        en: 'Boot / Chana Dal',
        packs: [{ labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 64, sell: 75, badge: '৫০০ গ্রাম' }],
      },
      {
        bn: 'খেসারি ডাল',
        en: 'Khesari Dal',
        packs: [{ labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 55, sell: 65, badge: '৫০০ গ্রাম' }],
      },
      {
        bn: 'মাষকলাই ডাল',
        en: 'Mashkalai Dal',
        packs: [{ labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 88, sell: 102, badge: '৫০০ গ্রাম' }],
      },
      {
        bn: 'ছোলা বুট',
        en: 'Whole Chickpeas',
        packs: [{ labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 62, sell: 74, badge: '৫০০ গ্রাম' }],
      },
    ],
  },
  {
    category: 'lentils',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'local',
    brands: [{ bn: 'খোলা', en: 'Loose', company: 'খোলা / দেশীয় বাজার' }],
    variants: [
      {
        bn: 'ভারতীয় বড় দানা মসুর ডাল',
        en: 'Loose Large Masoor Dal',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 104, sell: 118, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা সোনা মুগ ডাল',
        en: 'Loose Mug Dal',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 150, sell: 170, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা খেসারি ডাল',
        en: 'Loose Khesari Dal',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 92, sell: 108, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা মাষকলাই ডাল',
        en: 'Loose Mashkalai Dal',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 158, sell: 180, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা অড়হর ডাল',
        en: 'Loose Arhar / Toor Dal',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 145, sell: 168, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা দেশি ছোলা',
        en: 'Loose Deshi Chola',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 105, sell: 120, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা কাবুলি সাদা ছোলা',
        en: 'Loose Kabuli Chola',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 175, sell: 205, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা ডাবলি বুট',
        en: 'Loose Dabli Boot',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 68, sell: 80, badge: '১ কেজি' }],
      },
    ],
  },

  // =========================================================================
  // 3. ভোজ্য তেল ও ঘি (EDIBLE OIL & GHEE) — Brand (~96 items) + Local (~5 items)
  // =========================================================================
  {
    category: 'oil',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'brand',
    brands: [
      { bn: 'রূপচাঁদা', en: 'Rupchanda', company: 'রূপচাঁদা (BEOL)' },
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'সেনা', en: 'Sena', company: 'সেনা এডিবল অয়েল' },
      { bn: 'মুসকান', en: 'Muskan', company: 'এস.এ গ্রুপ (মুসকান)' },
    ],
    variants: [
      {
        bn: 'ফর্টিফাইড সয়াবিন তেল',
        en: 'Fortified Soybean Oil',
        packs: [
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 86, sell: 92, badge: '৫০০ মিলি' },
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 168, sell: 176, badge: '১ লিটার' },
          { labelBn: '২ লিটার বোতল', labelEn: '2L Bottle', unit: 'বোতল', buy: 332, sell: 348, badge: '২ লিটার' },
          { labelBn: '৫ লিটার জার', labelEn: '5L Jar', unit: 'বোতল', buy: 820, sell: 860, badge: '৫ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'oil',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'রাঁধুনি', en: 'Radhuni', company: 'স্কয়ার ফুড (রাঁধুনি)' },
      { bn: 'সুরেশ', en: 'Suresh', company: 'সুরেশ সরিষা মিল' },
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'ঘানি', en: 'Ghani', company: 'রূপচাঁদা / ঘানি' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
    ],
    variants: [
      {
        bn: 'খাঁটি সরিষার তেল',
        en: 'Pure Mustard Oil',
        packs: [
          { labelBn: '১০০ মিলি বোতল', labelEn: '100ml Bottle', unit: 'বোতল', buy: 36, sell: 42, badge: '১০০ মিলি' },
          { labelBn: '২৫০ মিলি বোতল', labelEn: '250ml Bottle', unit: 'বোতল', buy: 82, sell: 94, badge: '২৫০ মিলি' },
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 156, sell: 175, badge: '৫০০ মিলি' },
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 305, sell: 340, badge: '১ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'oil',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'brand',
    brands: [
      { bn: 'ফরচুন', en: 'Fortune', company: 'রূপচাঁদা (BEOL)' },
      { bn: 'রূপচাঁদা', en: 'Rupchanda', company: 'রূপচাঁদা (BEOL)' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'কিংস', en: "King's", company: 'টি.কে গ্রুপ (কিংস)' },
    ],
    variants: [
      {
        bn: 'রাইস ব্র্যান ও সানফ্লাওয়ার অয়েল',
        en: 'Rice Bran & Sunflower Oil',
        packs: [
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 215, sell: 240, badge: '১ লিটার' },
          { labelBn: '২ লিটার বোতল', labelEn: '2L Bottle', unit: 'বোতল', buy: 420, sell: 465, badge: '২ লিটার' },
          { labelBn: '৫ লিটার জার', labelEn: '5L Jar', unit: 'বোতল', buy: 1020, sell: 1120, badge: '৫ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'oil',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'আড়ং', en: 'Aarong', company: 'ব্র্যাক / আড়ং' },
      { bn: 'বাঘাবাড়ী', en: 'Baghabari', company: 'মিল্ক ভিটা / বাঘাবাড়ী' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ ডেইরি (PRAN)' },
      { bn: 'মিল্ক ভিটা', en: 'Milk Vita', company: 'মিল্ক ভিটা' },
      { bn: 'ড্যানিশ', en: 'Danish', company: 'পারটেক্স স্টার (ড্যানিশ)' },
    ],
    variants: [
      {
        bn: 'খাঁটি গাওয়া ঘি',
        en: 'Pure Cow Ghee',
        packs: [
          { labelBn: '১০০ গ্রাম জার', labelEn: '100g Jar', unit: 'জার', buy: 145, sell: 168, badge: '১০০ গ্রাম' },
          { labelBn: '২০০ গ্রাম জার', labelEn: '200g Jar', unit: 'জার', buy: 275, sell: 315, badge: '২০০ গ্রাম' },
          { labelBn: '৪০০ গ্রাম জার', labelEn: '400g Jar', unit: 'জার', buy: 535, sell: 600, badge: '৪০০ গ্রাম' },
          { labelBn: '৯০০ গ্রাম টিন', labelEn: '900g Tin', unit: 'টিন', buy: 1180, sell: 1320, badge: '৯০০ গ্রাম' },
        ],
      },
    ],
  },
  {
    category: 'oil',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'local',
    brands: [{ bn: 'ড্রাম / খোলা', en: 'Drum / Loose', company: 'ড্রামের / খোলা বাজার' }],
    variants: [
      {
        bn: 'খোলা সয়াবিন তেল',
        en: 'Loose Drum Soybean Oil',
        packs: [{ labelBn: '১ লিটার', labelEn: '1L', unit: 'লিটার', buy: 152, sell: 165, badge: '১ লিটার' }],
      },
      {
        bn: 'খোলা সুপার পাম অয়েল',
        en: 'Loose Super Palm Oil',
        packs: [{ labelBn: '১ লিটার', labelEn: '1L', unit: 'লিটার', buy: 138, sell: 152, badge: '১ লিটার' }],
      },
      {
        bn: 'ঘানি ভাঙা খাঁটি সরিষার তেল',
        en: 'Cold-Pressed Loose Mustard Oil',
        packs: [{ labelBn: '১ লিটার', labelEn: '1L', unit: 'লিটার', buy: 250, sell: 290, badge: '১ লিটার' }],
      },
      {
        bn: 'খোলা ডালডা / বনস্পতি',
        en: 'Loose Dalda / Vanaspati',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 165, sell: 185, badge: '১ কেজি' }],
      },
    ],
  },

  // =========================================================================
  // 4. ব্যবহারিক ও চুলের তেল (HAIR & BODY OIL) — Brand (~64 items)
  // =========================================================================
  {
    category: 'hair_oil',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'প্যারাসুট', en: 'Parachute', company: 'ম্যারিকো বাংলাদেশ (প্যারাসুট)' },
      { bn: 'জুঁই', en: 'Jui', company: 'স্কয়ার টয়লেট্রিজ (জুঁই)' },
      { bn: 'কেয়া', en: 'Keya', company: 'কেয়া কসমেটিক্স লিমিটেড' },
      { bn: 'তিব্বত', en: 'Tibet', company: 'কোহিনূর কেমিক্যাল (তিব্বত)' },
      { bn: 'মেরিল', en: 'Meril', company: 'স্কয়ার টয়লেট্রিজ (মেরিল)' },
    ],
    variants: [
      {
        bn: 'খাঁটি নারিকেল তেল',
        en: 'Pure Coconut Oil',
        packs: [
          { labelBn: '৫০ মিলি বোতল', labelEn: '50ml Bottle', unit: 'বোতল', buy: 42, sell: 50, badge: '৫০ মিলি' },
          { labelBn: '১০০ মিলি বোতল', labelEn: '100ml Bottle', unit: 'বোতল', buy: 76, sell: 88, badge: '১০০ মিলি' },
          { labelBn: '২০০ মিলি বোতল', labelEn: '200ml Bottle', unit: 'বোতল', buy: 140, sell: 162, badge: '২০০ মিলি' },
          { labelBn: '৩০০ মিলি বোতল', labelEn: '300ml Bottle', unit: 'বোতল', buy: 205, sell: 235, badge: '৩০০ মিলি' },
          { labelBn: '৫০০ মিলি জার', labelEn: '500ml Jar', unit: 'বোতল', buy: 325, sell: 365, badge: '৫০০ মিলি' },
        ],
      },
    ],
  },
  {
    category: 'hair_oil',
    accentBg: 'bg-purple-100 text-purple-900',
    productType: 'brand',
    brands: [
      { bn: 'প্যারাসুট অ্যাডভান্সড বেলিফুল', en: 'Parachute Advansed Beliphool', company: 'ম্যারিকো বাংলাদেশ (প্যারাসুট)' },
      { bn: 'প্যারাসুট অ্যাডভান্সড অ্যালোভেরা', en: 'Parachute Advansed Aloe Vera', company: 'ম্যারিকো বাংলাদেশ (প্যারাসুট)' },
      { bn: 'প্যারাসুট অনিয়ন হেয়ার অয়েল', en: 'Parachute Onion Hair Oil', company: 'ম্যারিকো বাংলাদেশ (প্যারাসুট)' },
      { bn: 'প্যারাসুট কুলিং অয়েল', en: 'Parachute Cooling Oil', company: 'ম্যারিকো বাংলাদেশ (প্যারাসুট)' },
      { bn: 'কুমারিকা হারবাল', en: 'Kumarika Herbal', company: 'হেমাস কনজ্যুমার (কুমারিকা)' },
      { bn: 'ডাবর আমলা', en: 'Dabur Amla', company: 'ডাবর বাংলাদেশ (Dabur)' },
      { bn: 'ডাবর ভাটিকা', en: 'Dabur Vatika', company: 'ডাবর বাংলাদেশ (Dabur)' },
      { bn: 'নিহার শান্তি আমলা', en: 'Nihar Shanti Amla', company: 'ম্যারিকো বাংলাদেশ (নিহার)' },
      { bn: 'হাসনাহেনা', en: 'Hasnahena', company: 'হাসনাহেনা হারবাল কসমেটিক্স' },
      { bn: 'গন্ধরাজ', en: 'Gandharaj', company: 'স্কয়ার / গন্ধরাজ' },
      { bn: 'নবরত্ন কুল', en: 'Navratna Cool', company: 'ইমামি (নবরত্ন)' },
      { bn: 'বাজাজ আমন্ড ড্রপস', en: 'Bajaj Almond Drops', company: 'বাজাজ কনজ্যুমার' },
      { bn: 'তিব্বত কদু', en: 'Tibet Kodu', company: 'কোহিনূর কেমিক্যাল (তিব্বত)' },
      { bn: 'কেওকার্পিন', en: 'Keo Karpin', company: 'দে অ্যান্ড কোম্পানি' },
    ],
    variants: [
      {
        bn: 'হেয়ার অয়েল',
        en: 'Hair Oil',
        packs: [
          { labelBn: '১০০ মিলি বোতল', labelEn: '100ml Bottle', unit: 'বোতল', buy: 82, sell: 98, badge: '১০০ মিলি' },
          { labelBn: '২০০ মিলি বোতল', labelEn: '200ml Bottle', unit: 'বোতল', buy: 152, sell: 178, badge: '২০০ মিলি' },
          { labelBn: '৩০০ মিলি বোতল', labelEn: '300ml Bottle', unit: 'বোতল', buy: 220, sell: 255, badge: '৩০০ মিলি' },
        ],
      },
    ],
  },
  {
    category: 'hair_oil',
    accentBg: 'bg-lime-100 text-lime-900',
    productType: 'brand',
    brands: [
      { bn: 'মেরিল বেবি', en: 'Meril Baby', company: 'স্কয়ার টয়লেট্রিজ (মেরিল)' },
      { bn: "জনসন'স বেবি", en: "Johnson's Baby", company: 'জনসন অ্যান্ড জনসন' },
      { bn: 'প্যারাসুট বেবি', en: 'Parachute Baby', company: 'ম্যারিকো বাংলাদেশ (প্যারাসুট)' },
      { bn: 'স্প্যানিশ', en: 'Spanish', company: 'আর.এস.এম / ইমপোর্টেড' },
    ],
    variants: [
      {
        bn: 'অলিভ ও বেবি বডি অয়েল',
        en: 'Olive & Baby Body Oil',
        packs: [
          { labelBn: '১০০ মিলি বোতল', labelEn: '100ml Bottle', unit: 'বোতল', buy: 165, sell: 195, badge: '১০০ মিলি' },
          { labelBn: '২০০ মিলি বোতল', labelEn: '200ml Bottle', unit: 'বোতল', buy: 295, sell: 345, badge: '২০০ মিলি' },
        ],
      },
    ],
  },

  // =========================================================================
  // 5. আটা, ময়দা ও সুজি (FLOUR & SEMOLINA) — Brand (~62 items) + Local (~4 items)
  // =========================================================================
  {
    category: 'flour',
    accentBg: 'bg-stone-100 text-stone-900',
    productType: 'brand',
    brands: [
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
      { bn: 'ইফাদ', en: 'Ifad', company: 'ইফাদ মাল্টি প্রোডাক্টস' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'রাঁধুনি', en: 'Radhuni', company: 'স্কয়ার ফুড (রাঁধুনি)' },
    ],
    variants: [
      {
        bn: 'সাদা আটা',
        en: 'White Atta',
        packs: [
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 54, sell: 62, badge: '১ কেজি' },
          { labelBn: '২ কেজি প্যাক', labelEn: '2kg Pack', unit: 'প্যাক', buy: 106, sell: 120, badge: '২ কেজি' },
        ],
      },
      {
        bn: 'লাল আটা (হোল হুইট)',
        en: 'Brown / Whole Wheat Atta',
        packs: [
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 60, sell: 68, badge: '১ কেজি' },
          { labelBn: '২ কেজি প্যাক', labelEn: '2kg Pack', unit: 'প্যাক', buy: 118, sell: 132, badge: '২ কেজি' },
        ],
      },
      {
        bn: 'সুপার ময়দা',
        en: 'Super Maida Flour',
        packs: [
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 34, sell: 40, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 65, sell: 75, badge: '১ কেজি' },
          { labelBn: '২ কেজি প্যাক', labelEn: '2kg Pack', unit: 'প্যাক', buy: 128, sell: 145, badge: '২ কেজি' },
        ],
      },
      {
        bn: 'সুজি',
        en: 'Semolina / Suji',
        packs: [
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 19, sell: 24, badge: '২০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 44, sell: 52, badge: '৫০০ গ্রাম' },
        ],
      },
    ],
  },
  {
    category: 'flour',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'local',
    brands: [{ bn: 'খোলা', en: 'Loose', company: 'খোলা / ফ্লাওয়ার মিল' }],
    variants: [
      {
        bn: 'খোলা সাদা আটা',
        en: 'Loose White Atta',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 46, sell: 54, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা লাল আটা',
        en: 'Loose Lal Atta',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 52, sell: 60, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা ময়দা',
        en: 'Loose Maida',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 58, sell: 68, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা বুটের বেসন',
        en: 'Loose Pure Besan',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 115, sell: 135, badge: '১ কেজি' }],
      },
    ],
  },

  // =========================================================================
  // 6. লবণ (SALT) — Brand (~30 items) + Local (~2 items)
  // =========================================================================
  {
    category: 'salt',
    accentBg: 'bg-sky-100 text-sky-900',
    productType: 'brand',
    brands: [
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই সল্ট লিমিটেড' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'মোল্লা সুপার', en: 'Molla Super', company: 'মোল্লা সল্ট ইন্ডাস্ট্রিজ' },
      { bn: 'কনফিডেন্স', en: 'Confidence', company: 'কনফিডেন্স সল্ট লিমিটেড' },
      { bn: 'মধুমতি', en: 'Modhumoti', company: 'মধুমতি সল্ট' },
      { bn: 'মুসকান', en: 'Muskan', company: 'মুসকান সল্ট' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'ইফাদ', en: 'Ifad', company: 'ইফাদ মাল্টি প্রোডাক্টস' },
    ],
    variants: [
      {
        bn: 'আয়োডিনযুক্ত ভ্যাকুয়াম লবণ',
        en: 'Iodized Vacuum Salt',
        packs: [
          { labelBn: '২৫০ গ্রাম প্যাক', labelEn: '250g Pack', unit: 'প্যাক', buy: 10, sell: 12, badge: '২৫০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 18, sell: 22, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 35, sell: 42, badge: '১ কেজি' },
        ],
      },
    ],
  },

  // =========================================================================
  // 7. চিনি ও গুড় (SUGAR & JAGGERY) — Brand (~22 items) + Local (~5 items)
  // =========================================================================
  {
    category: 'sugar',
    accentBg: 'bg-sky-100 text-sky-900',
    productType: 'brand',
    brands: [
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'তীর', en: 'Teer', company: 'সিটি গ্রুপ (তীর)' },
      { bn: 'ইগলু', en: 'Igloo', company: 'আবদুল মোনেম (ইগলু)' },
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'আড়ং', en: 'Aarong', company: 'ব্র্যাক / আড়ং' },
    ],
    variants: [
      {
        bn: 'রিফাইন্ড সাদা চিনি',
        en: 'Refined White Sugar',
        packs: [
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 64, sell: 72, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 126, sell: 138, badge: '১ কেজি' },
        ],
      },
      {
        bn: 'দেশি লাল চিনি',
        en: 'Brown Deshi Sugar',
        packs: [{ labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 145, sell: 162, badge: '১ কেজি' }],
      },
    ],
  },
  {
    category: 'sugar',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'local',
    brands: [{ bn: 'খোলা', en: 'Loose', company: 'খোলা / দেশীয় গুড়' }],
    variants: [
      {
        bn: 'খোলা সাদা চিনি',
        en: 'Loose White Sugar',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 120, sell: 132, badge: '১ কেজি' }],
      },
      {
        bn: 'যশোরের খেজুরের পাটালি গুড়',
        en: 'Date Palm Patali Jaggery',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 220, sell: 260, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা আখের গুড় / ঝোলা গুড়',
        en: 'Sugarcane Jaggery',
        packs: [{ labelBn: '১ কেজি', labelEn: '1kg', unit: 'কেজি', buy: 145, sell: 175, badge: '১ কেজি' }],
      },
      {
        bn: 'খোলা তাল মিছরি',
        en: 'Palm Sugar / Tal Mishri',
        packs: [{ labelBn: '৫০০ গ্রাম', labelEn: '500g', unit: 'প্যাক', buy: 90, sell: 115, badge: '৫০০ গ্রাম' }],
      },
    ],
  },

  // =========================================================================
  // 8. মসলা (SPICES — ~180 Branded items + 12 Local items)
  // =========================================================================
  {
    category: 'spices',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'brand',
    brands: [
      { bn: 'রাঁধুনি', en: 'Radhuni', company: 'স্কয়ার ফুড (রাঁধুনি)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'এসিআই পিওর', en: 'ACI Pure', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'বিডি ফুডস', en: 'BD Foods', company: 'বিডি ফুডস লিমিটেড' },
      { bn: 'আহমেদ', en: 'Ahmed', company: 'আহমেদ ফুড প্রোডাক্টস' },
    ],
    variants: [
      {
        bn: 'হলুদ গুঁড়া',
        en: 'Turmeric Powder',
        packs: [
          { labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 23, sell: 28, badge: '৫০ গ্রাম' },
          { labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 45, sell: 52, badge: '১০০ গ্রাম' },
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 86, sell: 100, badge: '২০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 205, sell: 235, badge: '৫০০ গ্রাম' },
        ],
      },
      {
        bn: 'মরিচ গুঁড়া',
        en: 'Chilli Powder',
        packs: [
          { labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 29, sell: 35, badge: '৫০ গ্রাম' },
          { labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 56, sell: 65, badge: '১০০ গ্রাম' },
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 108, sell: 126, badge: '২০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 260, sell: 295, badge: '৫০০ গ্রাম' },
        ],
      },
      {
        bn: 'ধনিয়া গুঁড়া',
        en: 'Coriander Powder',
        packs: [
          { labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 20, sell: 25, badge: '৫০ গ্রাম' },
          { labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 38, sell: 45, badge: '১০০ গ্রাম' },
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 74, sell: 88, badge: '২০০ গ্রাম' },
        ],
      },
      {
        bn: 'জিরা গুঁড়া',
        en: 'Cumin Powder',
        packs: [
          { labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 64, sell: 75, badge: '৫০ গ্রাম' },
          { labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 124, sell: 145, badge: '১০০ গ্রাম' },
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 242, sell: 280, badge: '২০০ গ্রাম' },
        ],
      },
      {
        bn: 'গরম মসলা গুঁড়া',
        en: 'Garam Masala',
        packs: [
          { labelBn: '২০ গ্রাম প্যাক', labelEn: '20g Pack', unit: 'প্যাক', buy: 32, sell: 38, badge: '২০ গ্রাম' },
          { labelBn: '৪০ গ্রাম প্যাক', labelEn: '40g Pack', unit: 'প্যাক', buy: 60, sell: 70, badge: '৪০ গ্রাম' },
        ],
      },
      {
        bn: 'বিরিয়ানি মসলা',
        en: 'Biryani Masala',
        packs: [{ labelBn: '৪০ গ্রাম প্যাক', labelEn: '40g Pack', unit: 'প্যাক', buy: 52, sell: 62, badge: 'বিরিয়ানি' }],
      },
      {
        bn: 'কাচ্চি বিরিয়ানি মসলা',
        en: 'Kacchi Biryani Masala',
        packs: [{ labelBn: '৪৫ গ্রাম প্যাক', labelEn: '45g Pack', unit: 'প্যাক', buy: 55, sell: 65, badge: 'কাচ্চি' }],
      },
      {
        bn: 'তেহারি মসলা',
        en: 'Tehari Masala',
        packs: [{ labelBn: '৪০ গ্রাম প্যাক', labelEn: '40g Pack', unit: 'প্যাক', buy: 52, sell: 62, badge: 'তেহারি' }],
      },
      {
        bn: 'গরুর মাংস / কালাভুনা মসলা',
        en: 'Beef Curry Masala',
        packs: [
          { labelBn: '৪০ গ্রাম প্যাক', labelEn: '40g Pack', unit: 'প্যাক', buy: 36, sell: 42, badge: '৪০ গ্রাম' },
          { labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 80, sell: 94, badge: '১০০ গ্রাম' },
        ],
      },
      {
        bn: 'মুরগির মাংস মসলা',
        en: 'Chicken Curry Masala',
        packs: [{ labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 76, sell: 90, badge: '১০০ গ্রাম' }],
      },
      {
        bn: 'মাছের কারি মসলা',
        en: 'Fish Curry Masala',
        packs: [{ labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 70, sell: 84, badge: '১০০ গ্রাম' }],
      },
      {
        bn: 'রোস্ট মসলা',
        en: 'Roast Masala',
        packs: [{ labelBn: '৩৫ গ্রাম প্যাক', labelEn: '35g Pack', unit: 'প্যাক', buy: 52, sell: 62, badge: 'রোস্ট' }],
      },
      {
        bn: 'হালিম মিক্স',
        en: 'Haleem Mix',
        packs: [
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 52, sell: 62, badge: 'হালিম' },
          { labelBn: '৪০০ গ্রাম প্যাক', labelEn: '400g Pack', unit: 'প্যাক', buy: 98, sell: 115, badge: '৪০০ গ্রাম' },
        ],
      },
      {
        bn: 'ফিরনি মিক্স',
        en: 'Firni Mix',
        packs: [{ labelBn: '১৫০ গ্রাম প্যাক', labelEn: '150g Pack', unit: 'প্যাক', buy: 48, sell: 58, badge: 'ফিরনি' }],
      },
      {
        bn: 'ফালুদা মিক্স',
        en: 'Falooda Mix',
        packs: [{ labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 88, sell: 105, badge: 'ফালুদা' }],
      },
      {
        bn: 'চটপটি মসলা',
        en: 'Chotpoti Masala',
        packs: [{ labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 36, sell: 44, badge: 'চটপটি' }],
      },
      {
        bn: 'পাঁচফোড়ন',
        en: 'Panchforon Mix',
        packs: [{ labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 28, sell: 35, badge: 'পাঁচফোড়ন' }],
      },
    ],
  },

  // =========================================================================
  // 9. চা, কফি ও দুধ (TEA, COFFEE & DAIRY) — Brand (~80 items)
  // =========================================================================
  {
    category: 'dairy_tea',
    accentBg: 'bg-emerald-100 text-emerald-900',
    productType: 'brand',
    brands: [
      { bn: 'ইস্পাহানি মির্জাপুর', en: 'Ispahani Mirzapore', company: 'ইস্পাহানি টি লিমিটেড' },
      { bn: 'তাজা', en: 'Taaza', company: 'ইউনিলিভার (তাজা)' },
      { bn: 'সিলন গোল্ড', en: 'Seylon Gold', company: 'আবুল খায়ের (সিলন)' },
      { bn: 'ফিনলে', en: 'Finlay', company: 'ফিনলে টি বাংলাদেশ' },
      { bn: 'ফ্রেশ প্রিমিয়াম', en: 'Fresh Premium', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'পুষ্টি', en: 'Pusti', company: 'টি.কে গ্রুপ (পুষ্টি)' },
      { bn: 'টেটলি', en: 'Tetley', company: 'এসিআই / টেটলি' },
      { bn: 'কাজী অ্যান্ড কাজী', en: 'Kazi & Kazi', company: 'কাজী অ্যান্ড কাজী টি' },
    ],
    variants: [
      {
        bn: 'ব্ল্যাক টি / চা পাতা',
        en: 'Black Tea Leaf',
        packs: [
          { labelBn: '৫০ গ্রাম প্যাক', labelEn: '50g Pack', unit: 'প্যাক', buy: 26, sell: 32, badge: '৫০ গ্রাম' },
          { labelBn: '১০০ গ্রাম প্যাক', labelEn: '100g Pack', unit: 'প্যাক', buy: 52, sell: 62, badge: '১০০ গ্রাম' },
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 102, sell: 120, badge: '২০০ গ্রাম' },
          { labelBn: '৪০০ গ্রাম প্যাক', labelEn: '400g Pack', unit: 'প্যাক', buy: 198, sell: 230, badge: '৪০০ গ্রাম' },
        ],
      },
    ],
  },
  {
    category: 'dairy_tea',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'ডানো', en: 'Dano', company: 'আরলা ফুডস (ডানো)' },
      { bn: 'মার্কস', en: 'Marks', company: 'আবুল খায়ের (মার্কস)' },
      { bn: 'ডিপ্লোমা', en: 'Diploma', company: 'নিউজিল্যান্ড ডেইরি (ডিপ্লোমা)' },
      { bn: 'রেড কাউ', en: 'Red Cow', company: 'নিউজিল্যান্ড ডেইরি (রেড কাউ)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'আড়ং', en: 'Aarong', company: 'ব্র্যাক / আড়ং' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ ডেইরি (PRAN)' },
      { bn: 'গোয়ালিনী', en: 'Goalini', company: 'নিউজিল্যান্ড ডেইরি (গোয়ালিনী)' },
    ],
    variants: [
      {
        bn: 'ফুল ক্রিম গুঁড়া দুধ',
        en: 'Full Cream Milk Powder',
        packs: [
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 180, sell: 205, badge: '২০০ গ্রাম' },
          { labelBn: '৪০০ গ্রাম প্যাক', labelEn: '400g Pack', unit: 'প্যাক', buy: 355, sell: 395, badge: '৪০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 440, sell: 490, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 860, sell: 940, badge: '১ কেজি' },
        ],
      },
    ],
  },
  {
    category: 'dairy_tea',
    accentBg: 'bg-sky-100 text-sky-900',
    productType: 'brand',
    brands: [
      { bn: 'আড়ং', en: 'Aarong', company: 'ব্র্যাক / আড়ং' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ ডেইরি (PRAN)' },
      { bn: 'মিল্ক ভিটা', en: 'Milk Vita', company: 'মিল্ক ভিটা' },
      { bn: 'ফার্ম ফ্রেশ', en: 'Farm Fresh', company: 'আকিজ ফুড (ফার্ম ফ্রেশ)' },
    ],
    variants: [
      {
        bn: 'UHT লিকুইড দুধ',
        en: 'UHT Liquid Milk',
        packs: [
          { labelBn: '২০০ মিলি প্যাক', labelEn: '200ml Pack', unit: 'প্যাক', buy: 22, sell: 26, badge: '২০০ মিলি' },
          { labelBn: '৫০০ মিলি প্যাক', labelEn: '500ml Pack', unit: 'প্যাক', buy: 48, sell: 55, badge: '৫০০ মিলি' },
          { labelBn: '১ লিটার প্যাক', labelEn: '1L Pack', unit: 'প্যাক', buy: 90, sell: 102, badge: '১ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'dairy_tea',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'স্টারশিপ', en: 'Starship', company: 'আবুল খায়ের (স্টারশিপ)' },
      { bn: 'ড্যানিশ', en: 'Danish', company: 'পারটেক্স স্টার (ড্যানিশ)' },
      { bn: 'গোয়ালিনী', en: 'Goalini', company: 'নিউজিল্যান্ড ডেইরি (গোয়ালিনী)' },
      { bn: 'ডিপ্লোমা', en: 'Diploma', company: 'নিউজিল্যান্ড ডেইরি (ডিপ্লোমা)' },
    ],
    variants: [
      {
        bn: 'কনডেন্সড মিল্ক',
        en: 'Condensed Milk',
        packs: [{ labelBn: '৩৯৭ গ্রাম কৌটা', labelEn: '397g Tin', unit: 'কৌটা', buy: 82, sell: 95, badge: '৩৯৭ গ্রাম' }],
      },
    ],
  },
  {
    category: 'dairy_tea',
    accentBg: 'bg-stone-100 text-stone-900',
    productType: 'brand',
    brands: [
      { bn: 'নেসক্যাফে ক্লাসিক', en: 'Nescafe Classic', company: 'নেসলে বাংলাদেশ (নেসক্যাফে)' },
      { bn: 'নেসক্যাফে গোল্ড', en: 'Nescafe Gold', company: 'নেসলে বাংলাদেশ (নেসক্যাফে)' },
      { bn: 'ম্যাককফি', en: 'MacCoffee', company: 'ফিউচার / ম্যাককফি' },
    ],
    variants: [
      {
        bn: 'ইনস্ট্যান্ট কফি',
        en: 'Instant Coffee',
        packs: [
          { labelBn: '২৫ গ্রাম জার', labelEn: '25g Jar', unit: 'জার', buy: 120, sell: 140, badge: '২৫ গ্রাম' },
          { labelBn: '৫০ গ্রাম জার', labelEn: '50g Jar', unit: 'জার', buy: 230, sell: 265, badge: '৫০ গ্রাম' },
        ],
      },
    ],
  },

  // =========================================================================
  // 10. নুডলস, সেমাই ও পাস্তা (NOODLES, SEMAI & PASTA) — Brand (~48 items)
  // =========================================================================
  {
    category: 'noodles',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'brand',
    brands: [
      { bn: 'ম্যাগি', en: 'Maggi', company: 'নেসলে বাংলাদেশ (ম্যাগি)' },
      { bn: 'মিস্টার নুডলস', en: 'Mr. Noodles', company: 'প্রাণ-আরএফএল (মিস্টার নুডলস)' },
      { bn: 'কোকোলা', en: 'Cocola', company: 'কোকোলা ফুড প্রোডাক্টস' },
      { bn: 'ইফাদ এগি', en: 'Ifad Eggy', company: 'ইফাদ মাল্টি প্রোডাক্টস' },
      { bn: 'ডুডলস', en: 'Doodles', company: 'নিউজিল্যান্ড ডেইরি (ডুডলস)' },
      { bn: 'মামা', en: 'Mama', company: 'কুলসন / থাই ফুডস' },
    ],
    variants: [
      {
        bn: 'মাসালা ইনস্ট্যান্ট নুডলস',
        en: 'Masala Instant Noodles',
        packs: [
          { labelBn: '১ পিস মিনি প্যাক', labelEn: 'Single Pack', unit: 'পিস', buy: 17, sell: 20, badge: '১ পিস' },
          { labelBn: '৪ প্যাক', labelEn: '4-Pack', unit: 'প্যাক', buy: 68, sell: 80, badge: '৪ প্যাক' },
          { labelBn: '৮ প্যাক ফ্যামিলি', labelEn: '8-Pack Family', unit: 'প্যাক', buy: 135, sell: 155, badge: '৮ প্যাক' },
          { labelBn: '১২ প্যাক মেগা', labelEn: '12-Pack Mega', unit: 'প্যাক', buy: 200, sell: 230, badge: '১২ প্যাক' },
        ],
      },
    ],
  },
  {
    category: 'noodles',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'বনফুল', en: 'Banoful', company: 'বনফুল অ্যান্ড কোং' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'কুলসন', en: 'Kulson', company: 'কুলসন ফুডস' },
      { bn: 'বিডি ফুডস', en: 'BD Foods', company: 'বিডি ফুডস লিমিটেড' },
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'ওয়েল ফুড', en: 'Well Food', company: 'ওয়েল ফুড লিমিটেড' },
    ],
    variants: [
      {
        bn: 'ঘি লাচ্ছা সেমাই',
        en: 'Ghee Laccha Semai',
        packs: [
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 44, sell: 55, badge: '২০০ গ্রাম' },
          { labelBn: '৪০০ গ্রাম প্যাক', labelEn: '400g Pack', unit: 'প্যাক', buy: 86, sell: 105, badge: '৪০০ গ্রাম' },
        ],
      },
      {
        bn: 'লম্বা সেমাই',
        en: 'Stick Vermicelli Semai',
        packs: [{ labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 36, sell: 45, badge: '২০০ গ্রাম' }],
      },
    ],
  },
  {
    category: 'noodles',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'কলসন', en: 'Kolson', company: 'কুলসন ফুডস' },
      { bn: 'ডেক্কো', en: 'Dekko', company: 'ডেক্কো ফুডস' },
    ],
    variants: [
      {
        bn: 'পাস্তা / ম্যাকারনি',
        en: 'Pasta & Macaroni',
        packs: [
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 46, sell: 56, badge: '২০০ গ্রাম' },
          { labelBn: '৪০০ গ্রাম প্যাক', labelEn: '400g Pack', unit: 'প্যাক', buy: 88, sell: 105, badge: '৪০০ গ্রাম' },
        ],
      },
    ],
  },

  // =========================================================================
  // 11. বিস্কুট, চিপস ও নাস্তা (BISCUITS, CHIPS & SNACKS) — Brand (~110 items)
  // =========================================================================
  {
    category: 'snacks',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'অলিম্পিক', en: 'Olympic', company: 'অলিম্পিক ইন্ডাস্ট্রিজ' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'বিস্ক ক্লাব', en: 'Bisk Club', company: 'প্রাণ-আরএফএল (বিস্ক ক্লাব)' },
      { bn: 'ড্যানিশ', en: 'Danish', company: 'পারটেক্স স্টার (ড্যানিশ)' },
      { bn: 'হক', en: 'Haque', company: 'এ.টি. হক লিমিটেড' },
      { bn: 'নাবিস্কো', en: 'Nabisco', company: 'নাবিস্কো বিস্কুট অ্যান্ড ব্রেড' },
      { bn: 'ইফাদ', en: 'Ifad', company: 'ইফাদ মাল্টি প্রোডাক্টস' },
      { bn: 'রোমানা', en: 'Romana', company: 'রোমানা ফুডস' },
    ],
    variants: [
      {
        bn: 'এনার্জি / গ্লুকোজ বিস্কুট',
        en: 'Energy / Glucose Biscuit',
        packs: [
          { labelBn: '১০ টাকা প্যাক', labelEn: '10 Tk Pack', unit: 'পিস', buy: 8, sell: 10, badge: '১০ টাকা' },
          { labelBn: '২০ টাকা প্যাক', labelEn: '20 Tk Pack', unit: 'প্যাক', buy: 17, sell: 20, badge: '২০ টাকা' },
          { labelBn: 'ফ্যামিলি টিন/বক্স', labelEn: 'Family Box', unit: 'বক্স', buy: 125, sell: 150, badge: 'বক্স' },
        ],
      },
      {
        bn: 'সল্টেড / ভেজিটেবল ক্র্যাকার্স',
        en: 'Salted / Veg Crackers',
        packs: [
          { labelBn: '২৫ টাকা প্যাক', labelEn: '25 Tk Pack', unit: 'প্যাক', buy: 21, sell: 25, badge: '২৫ টাকা' },
          { labelBn: 'বড় ফ্যামিলি প্যাক', labelEn: 'Big Family Pack', unit: 'প্যাক', buy: 62, sell: 75, badge: 'বড় প্যাক' },
        ],
      },
      {
        bn: 'মিল্ক মেরি বিস্কুট',
        en: 'Milk Marie Biscuit',
        packs: [{ labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 38, sell: 45, badge: '২০০ গ্রাম' }],
      },
      {
        bn: 'ড্রাই কেক বিস্কুট',
        en: 'Dry Cake Biscuit',
        packs: [
          { labelBn: '১৫০ গ্রাম প্যাক', labelEn: '150g Pack', unit: 'প্যাক', buy: 46, sell: 55, badge: '১৫০ গ্রাম' },
          { labelBn: '২৫০ গ্রাম প্যাক', labelEn: '250g Pack', unit: 'প্যাক', buy: 68, sell: 80, badge: '২৫০ গ্রাম' },
        ],
      },
      {
        bn: 'বাটার টোস্ট বিস্কুট',
        en: 'Butter Toast Biscuit',
        packs: [{ labelBn: '২৫০ গ্রাম প্যাক', labelEn: '250g Pack', unit: 'প্যাক', buy: 58, sell: 70, badge: '২৫০ গ্রাম' }],
      },
      {
        bn: 'চকলেট / পাইনঅ্যাপল ক্রিম বিস্কুট',
        en: 'Cream Biscuit',
        packs: [{ labelBn: '২০ টাকা প্যাক', labelEn: '20 Tk Pack', unit: 'প্যাক', buy: 17, sell: 20, badge: '২০ টাকা' }],
      },
    ],
  },
  {
    category: 'snacks',
    accentBg: 'bg-orange-100 text-orange-900',
    productType: 'brand',
    brands: [
      { bn: 'বোম্বে সুইটস', en: 'Bombay Sweets', company: 'বোম্বে সুইটস অ্যান্ড কোং' },
      { bn: 'রুচি', en: 'Ruchi', company: 'স্কয়ার ফুড (রুচি)' },
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'ডেক্কো', en: 'Dekko', company: 'ডেক্কো ফুডস' },
    ],
    variants: [
      {
        bn: 'ঝাল / বারবিকিউ চানাচুর',
        en: 'Jhal / BBQ Chanachur',
        packs: [
          { labelBn: '১৫০ গ্রাম প্যাক', labelEn: '150g Pack', unit: 'প্যাক', buy: 38, sell: 45, badge: '১৫০ গ্রাম' },
          { labelBn: '৩০০ গ্রাম প্যাক', labelEn: '300g Pack', unit: 'প্যাক', buy: 76, sell: 90, badge: '৩০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 122, sell: 145, badge: '৫০০ গ্রাম' },
        ],
      },
      {
        bn: 'ফ্রাইড ডাল / মটর ভাজা',
        en: 'Fried Dal / Motor',
        packs: [{ labelBn: '১০ টাকা প্যাক', labelEn: '10 Tk Pack', unit: 'পিস', buy: 8, sell: 10, badge: '১০ টাকা' }],
      },
    ],
  },
  {
    category: 'snacks',
    accentBg: 'bg-red-100 text-red-900',
    productType: 'brand',
    brands: [
      { bn: 'বোম্বে সুইটস রিং/পটেটো', en: 'Bombay Sweets Chips', company: 'বোম্বে সুইটস অ্যান্ড কোং' },
      { bn: 'সান', en: 'Sun', company: 'কোয়ালিটি / সান চিপস' },
      { bn: 'মেরিডিয়ান', en: 'Meridian', company: 'মেরিডিয়ান ফুডস' },
      { bn: 'ইফাদ পিলো', en: 'Ifad Pillow', company: 'ইফাদ মাল্টি প্রোডাক্টস' },
    ],
    variants: [
      {
        bn: 'চিপস ও ক্র্যাকার্স',
        en: 'Chips & Crackers',
        packs: [
          { labelBn: '১০ টাকা প্যাক', labelEn: '10 Tk Pack', unit: 'পিস', buy: 8, sell: 10, badge: '১০ টাকা' },
          { labelBn: '১৫ টাকা প্যাক', labelEn: '15 Tk Pack', unit: 'পিস', buy: 12, sell: 15, badge: '১৫ টাকা' },
          { labelBn: '২০ টাকা প্যাক', labelEn: '20 Tk Pack', unit: 'পিস', buy: 17, sell: 20, badge: '২০ টাকা' },
        ],
      },
    ],
  },

  // =========================================================================
  // 12. পানীয় ও জুস (BEVERAGES, WATER & SALINE) — Brand (~80 items)
  // =========================================================================
  {
    category: 'beverage',
    accentBg: 'bg-red-100 text-red-900',
    productType: 'brand',
    brands: [
      { bn: 'কোকাকোলা', en: 'Coca-Cola', company: 'কোকাকোলা বাংলাদেশ' },
      { bn: 'স্প্রাইট', en: 'Sprite', company: 'কোকাকোলা বাংলাদেশ' },
      { bn: 'ফ্যান্টা', en: 'Fanta', company: 'কোকাকোলা বাংলাদেশ' },
      { bn: 'পেপসি', en: 'Pepsi', company: 'ট্রান্সকম বেভারেজ (পেপসিকো)' },
      { bn: 'সেভেন আপ', en: '7Up', company: 'ট্রান্সকম বেভারেজ (পেপসিকো)' },
      { bn: 'মাউন্টেন ডিউ', en: 'Mountain Dew', company: 'ট্রান্সকম বেভারেজ (পেপসিকো)' },
      { bn: 'মোজো', en: 'Mojo', company: 'আকিজ ফুড অ্যান্ড বেভারেজ' },
      { bn: 'ক্লেমন', en: 'Clemon', company: 'আকিজ ফুড অ্যান্ড বেভারেজ' },
      { bn: 'আরসি কোলা', en: 'RC Cola', company: 'পারটেক্স বেভারেজ' },
    ],
    variants: [
      {
        bn: 'কোল্ড ড্রিংকস',
        en: 'Soft Drink',
        packs: [
          { labelBn: '২৫০ মিলি বোতল', labelEn: '250ml Bottle', unit: 'বোতল', buy: 21, sell: 25, badge: '২৫০ মিলি' },
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 34, sell: 40, badge: '৫০০ মিলি' },
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 68, sell: 80, badge: '১ লিটার' },
          { labelBn: '১.২৫ লিটার বোতল', labelEn: '1.25L Bottle', unit: 'বোতল', buy: 82, sell: 95, badge: '১.২৫ লিটার' },
          { labelBn: '২ লিটার বোতল', labelEn: '2L Bottle', unit: 'বোতল', buy: 120, sell: 140, badge: '২ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'beverage',
    accentBg: 'bg-orange-100 text-orange-900',
    productType: 'brand',
    brands: [
      { bn: 'প্রাণ ফ্রুটো', en: 'PRAN Frooto', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'ফ্রুটিকা', en: 'Frutika', company: 'আকিজ ফুড অ্যান্ড বেভারেজ' },
      { bn: 'সেজান', en: 'Shezan', company: 'সজীব গ্রুপ (সেজান)' },
      { bn: 'প্রাণ লিচি', en: 'PRAN Litchi', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
    ],
    variants: [
      {
        bn: 'ম্যাংগো / লিচি জুস',
        en: 'Fruit Juice',
        packs: [
          { labelBn: '২৫০ মিলি বোতল', labelEn: '250ml Bottle', unit: 'বোতল', buy: 21, sell: 25, badge: '২৫০ মিলি' },
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 38, sell: 45, badge: '৫০০ মিলি' },
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 76, sell: 90, badge: '১ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'beverage',
    accentBg: 'bg-cyan-100 text-cyan-900',
    productType: 'brand',
    brands: [
      { bn: 'মাম', en: 'Mum', company: 'পারটেক্স বেভারেজ (মাম)' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'অ্যাকুয়াফিনা', en: 'Aquafina', company: 'ট্রান্সকম বেভারেজ (পেপসিকো)' },
      { bn: 'স্পা', en: 'Spa', company: 'আকিজ ফুড অ্যান্ড বেভারেজ' },
      { bn: 'কিনলে', en: 'Kinley', company: 'কোকাকোলা বাংলাদেশ' },
    ],
    variants: [
      {
        bn: 'ড্রিংকিং ওয়াটার',
        en: 'Drinking Water',
        packs: [
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 14, sell: 20, badge: '৫০০ মিলি' },
          { labelBn: '১.৫ লিটার বোতল', labelEn: '1.5L Bottle', unit: 'বোতল', buy: 24, sell: 30, badge: '১.৫ লিটার' },
          { labelBn: '২ লিটার বোতল', labelEn: '2L Bottle', unit: 'বোতল', buy: 28, sell: 35, badge: '২ লিটার' },
          { labelBn: '৫ লিটার জার', labelEn: '5L Jar', unit: 'বোতল', buy: 62, sell: 80, badge: '৫ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'beverage',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'ট্যাং অরেঞ্জ', en: 'Tang Orange', company: 'মন্ডেলেজ / ট্যাং' },
      { bn: 'ট্যাং ম্যাংগো', en: 'Tang Mango', company: 'মন্ডেলেজ / ট্যাং' },
      { bn: 'ফস্টার ক্লার্ক', en: 'Foster Clark', company: 'ফস্টার ক্লার্ক' },
    ],
    variants: [
      {
        bn: 'ইনস্ট্যান্ট ড্রিংক পাউডার',
        en: 'Instant Drink Powder',
        packs: [
          { labelBn: '১২৫ গ্রাম প্যাক', labelEn: '125g Pack', unit: 'প্যাক', buy: 95, sell: 115, badge: '১২৫ গ্রাম' },
          { labelBn: '৫০০ গ্রাম জার', labelEn: '500g Jar', unit: 'জার', buy: 360, sell: 410, badge: '৫০০ গ্রাম' },
        ],
      },
    ],
  },

  // =========================================================================
  // 13. সাবান ও ডিটারজেন্ট (SOAP & DETERGENT) — Brand (~80 items)
  // =========================================================================
  {
    category: 'soap',
    accentBg: 'bg-pink-100 text-pink-900',
    productType: 'brand',
    brands: [
      { bn: 'লাক্স', en: 'Lux', company: 'ইউনিলিভার বাংলাদেশ (লাক্স)' },
      { bn: 'লাইফবয়', en: 'Lifebuoy', company: 'ইউনিলিভার বাংলাদেশ (লাইফবয়)' },
      { bn: 'ডেটল', en: 'Dettol', company: 'রেকিট বেনকিজার (ডেটল)' },
      { bn: 'স্যাভলন', en: 'Savlon', company: 'এসিআই লিমিটেড (স্যাভলন)' },
      { bn: 'মেরিল', en: 'Meril', company: 'স্কয়ার টয়লেট্রিজ (মেরিল)' },
      { bn: 'ডাভ', en: 'Dove', company: 'ইউনিলিভার বাংলাদেশ (ডাভ)' },
      { bn: 'কেয়া', en: 'Keya', company: 'কেয়া কসমেটিক্স লিমিটেড' },
      { bn: 'স্যান্ডেলিনা', en: 'Sandalina', company: 'কোহিনূর কেমিক্যাল (স্যান্ডেলিনা)' },
      { bn: 'অ্যারোমেটিক', en: 'Aromatic', company: 'এসিআই লিমিটেড (অ্যারোমেটিক)' },
      { bn: 'তিব্বত', en: 'Tibet', company: 'কোহিনূর কেমিক্যাল (তিব্বত)' },
      { bn: 'কসকো গ্লিসারিন', en: 'Cosco Glycerin', company: 'কোহিনূর / কসকো' },
      { bn: 'পিয়ার্স', en: 'Pears', company: 'ইউনিলিভার বাংলাদেশ (পিয়ার্স)' },
    ],
    variants: [
      {
        bn: 'বিউটি / অ্যান্টিসেপটিক সাবান',
        en: 'Beauty / Antiseptic Soap',
        packs: [
          { labelBn: '৭৫ গ্রাম', labelEn: '75g', unit: 'পিস', buy: 40, sell: 48, badge: '৭৫ গ্রাম' },
          { labelBn: '১০০ গ্রাম', labelEn: '100g', unit: 'পিস', buy: 50, sell: 60, badge: '১০০ গ্রাম' },
          { labelBn: '১৫০ গ্রাম', labelEn: '150g', unit: 'পিস', buy: 70, sell: 82, badge: '১৫০ গ্রাম' },
          { labelBn: '৩-পিস ফ্যামিলি প্যাক', labelEn: '3-Pack Combo', unit: 'প্যাক', buy: 145, sell: 170, badge: '৩ পিস' },
        ],
      },
    ],
  },
  {
    category: 'soap',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'সার্ফ এক্সেল', en: 'Surf Excel', company: 'ইউনিলিভার বাংলাদেশ (সার্ফ এক্সেল)' },
      { bn: 'রিন পাওয়ার', en: 'Rin Power', company: 'ইউনিলিভার বাংলাদেশ (রিন)' },
      { bn: 'হুইল ২-ইন-১', en: 'Wheel 2-in-1', company: 'ইউনিলিভার বাংলাদেশ (হুইল)' },
      { bn: 'চাকা সুপার', en: 'Chaka Super', company: 'স্কয়ার টয়লেট্রিজ (চাকা)' },
      { bn: 'ফাস্ট ওয়াশ', en: 'Fast Wash', company: 'কোহিনূর কেমিক্যাল (ফাস্ট ওয়াশ)' },
      { bn: 'জেট', en: 'Jet', company: 'কল্লোল গ্রুপ (জেট)' },
      { bn: 'ঘড়ি', en: 'Ghari', company: 'ঘড়ি ডিটারজেন্ট' },
      { bn: 'অ্যারিয়েল', en: 'Ariel', company: 'প্রক্টর অ্যান্ড গ্যাম্বল (Ariel)' },
    ],
    variants: [
      {
        bn: 'ডিটারজেন্ট পাউডার',
        en: 'Detergent Powder',
        packs: [
          { labelBn: '২০০ গ্রাম প্যাক', labelEn: '200g Pack', unit: 'প্যাক', buy: 30, sell: 36, badge: '২০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম প্যাক', labelEn: '500g Pack', unit: 'প্যাক', buy: 72, sell: 85, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 138, sell: 160, badge: '১ কেজি' },
          { labelBn: '২ কেজি প্যাক', labelEn: '2kg Pack', unit: 'প্যাক', buy: 270, sell: 310, badge: '২ কেজি' },
        ],
      },
    ],
  },

  // =========================================================================
  // 14. শ্যাম্পু ও প্রসাধনী (SHAMPOO, LOTION, CREAM & PERSONAL CARE) — Brand (~88 items)
  // =========================================================================
  {
    category: 'shampoo',
    accentBg: 'bg-purple-100 text-purple-900',
    productType: 'brand',
    brands: [
      { bn: 'সানসিল্ক ব্ল্যাক', en: 'Sunsilk Black', company: 'ইউনিলিভার বাংলাদেশ (সানসিল্ক)' },
      { bn: 'সানসিল্ক থিক অ্যান্ড লং', en: 'Sunsilk Thick & Long', company: 'ইউনিলিভার বাংলাদেশ (সানসিল্ক)' },
      { bn: 'সানসিল্ক হিজাব রিফ্রেশ', en: 'Sunsilk Hijab Refresh', company: 'ইউনিলিভার বাংলাদেশ (সানসিল্ক)' },
      { bn: 'ক্লিয়ার অ্যান্টি-ড্যানড্রাফ', en: 'Clear Anti-Dandruff', company: 'ইউনিলিভার বাংলাদেশ (ক্লিয়ার)' },
      { bn: 'ডাভ ইন্টেন্স রিপেয়ার', en: 'Dove Intense Repair', company: 'ইউনিলিভার বাংলাদেশ (ডাভ)' },
      { bn: 'ট্রেসেমে কেরাটিন', en: 'TRESemme Keratin', company: 'ইউনিলিভার বাংলাদেশ (ট্রেসেমে)' },
      { bn: 'হেড অ্যান্ড শোল্ডার্স', en: 'Head & Shoulders', company: 'প্রক্টর অ্যান্ড গ্যাম্বল' },
      { bn: 'প্যান্টিন', en: 'Pantene', company: 'প্রক্টর অ্যান্ড গ্যাম্বল' },
      { bn: 'ক্লিনিক প্লাস', en: 'Clinic Plus', company: 'ইউনিলিভার বাংলাদেশ' },
      { bn: 'সিলেক্ট প্লাস', en: 'Select Plus', company: 'স্কয়ার টয়লেট্রিজ (সিলেক্ট)' },
    ],
    variants: [
      {
        bn: 'শ্যাম্পু',
        en: 'Shampoo',
        packs: [
          { labelBn: '৯০ মিলি বোতল', labelEn: '90ml Bottle', unit: 'বোতল', buy: 95, sell: 110, badge: '৯০ মিলি' },
          { labelBn: '১৮০ মিলি বোতল', labelEn: '180ml Bottle', unit: 'বোতল', buy: 185, sell: 215, badge: '১৮০ মিলি' },
          { labelBn: '৩৪০ মিলি বোতল', labelEn: '340ml Bottle', unit: 'বোতল', buy: 335, sell: 385, badge: '৩৪০ মিলি' },
        ],
      },
    ],
  },
  {
    category: 'shampoo',
    accentBg: 'bg-pink-100 text-pink-900',
    productType: 'brand',
    brands: [
      { bn: 'ভ্যাসলিন', en: 'Vaseline', company: 'ইউনিলিভার বাংলাদেশ (ভ্যাসলিন)' },
      { bn: 'মেরিল', en: 'Meril', company: 'স্কয়ার টয়লেট্রিজ (মেরিল)' },
      { bn: 'কেয়া', en: 'Keya', company: 'কেয়া কসমেটিক্স লিমিটেড' },
      { bn: 'নিভিয়া', en: 'Nivea', company: 'নিভিয়া বাংলাদেশ' },
      { bn: 'জনসনস বেবি', en: "Johnson's Baby", company: 'জনসন অ্যান্ড জনসন' },
    ],
    variants: [
      {
        bn: 'বডি লোশন',
        en: 'Body Lotion',
        packs: [
          { labelBn: '১০০ মিলি বোতল', labelEn: '100ml Bottle', unit: 'বোতল', buy: 125, sell: 145, badge: '১০০ মিলি' },
          { labelBn: '২০০ মিলি বোতল', labelEn: '200ml Bottle', unit: 'বোতল', buy: 235, sell: 270, badge: '২০০ মিলি' },
          { labelBn: '৪০০ মিলি বোতল', labelEn: '400ml Bottle', unit: 'বোতল', buy: 420, sell: 480, badge: '৪০০ মিলি' },
        ],
      },
      {
        bn: 'পেট্রোলিয়াম জেলি',
        en: 'Petroleum Jelly',
        packs: [
          { labelBn: '১৫ মিলি কৌটা', labelEn: '15ml Jar', unit: 'জার', buy: 24, sell: 30, badge: '১৫ মিলি' },
          { labelBn: '৫০ মিলি কৌটা', labelEn: '50ml Jar', unit: 'জার', buy: 75, sell: 90, badge: '৫০ মিলি' },
          { labelBn: '১০০ মিলি কৌটা', labelEn: '100ml Jar', unit: 'জার', buy: 135, sell: 160, badge: '১০০ মিলি' },
        ],
      },
    ],
  },
  {
    category: 'shampoo',
    accentBg: 'bg-rose-100 text-rose-900',
    productType: 'brand',
    brands: [
      { bn: 'পন্ডস', en: "Pond's", company: 'ইউনিলিভার বাংলাদেশ (পন্ডস)' },
      { bn: 'গ্লো অ্যান্ড লাভলী', en: 'Glow & Lovely', company: 'ইউনিলিভার বাংলাদেশ' },
      { bn: 'ফেয়ার অ্যান্ড হ্যান্ডসাম', en: 'Fair & Handsome', company: 'ইমামি বাংলাদেশ' },
      { bn: 'হিমালয়া নিম', en: 'Himalaya Neem', company: 'হিমালয়া ওয়েলনেস' },
      { bn: 'গার্নিয়ার মেন', en: 'Garnier Men', company: 'গার্নিয়ার' },
    ],
    variants: [
      {
        bn: 'ফেসওয়াশ',
        en: 'Facewash',
        packs: [
          { labelBn: '৫০ গ্রাম টিউব', labelEn: '50g Tube', unit: 'টিউব', buy: 130, sell: 150, badge: '৫০ গ্রাম' },
          { labelBn: '১০০ গ্রাম টিউব', labelEn: '100g Tube', unit: 'টিউব', buy: 235, sell: 275, badge: '১০০ গ্রাম' },
        ],
      },
      {
        bn: 'ফর্সা হওয়ার ক্রিম',
        en: 'Beauty Cream',
        packs: [
          { labelBn: '২৫ গ্রাম টিউব', labelEn: '25g Tube', unit: 'টিউব', buy: 62, sell: 75, badge: '২৫ গ্রাম' },
          { labelBn: '৫০ গ্রাম টিউব', labelEn: '50g Tube', unit: 'টিউব', buy: 112, sell: 130, badge: '৫০ গ্রাম' },
        ],
      },
    ],
  },
  {
    category: 'shampoo',
    accentBg: 'bg-emerald-100 text-emerald-900',
    productType: 'brand',
    brands: [
      { bn: 'লাইফবয়', en: 'Lifebuoy', company: 'ইউনিলিভার বাংলাদেশ (লাইফবয়)' },
      { bn: 'ডেটল', en: 'Dettol', company: 'রেকিট বেনকিজার (ডেটল)' },
      { bn: 'স্যাভলন', en: 'Savlon', company: 'এসিআই লিমিটেড (স্যাভলন)' },
      { bn: 'সেপনীল', en: 'Sepnil', company: 'স্কয়ার টয়লেট্রিজ (সেপনীল)' },
    ],
    variants: [
      {
        bn: 'লিকুইড হ্যান্ডওয়াশ',
        en: 'Liquid Handwash',
        packs: [
          { labelBn: '১৭০ মিলি রিফিল', labelEn: '170ml Refill', unit: 'প্যাক', buy: 58, sell: 70, badge: 'রিফিল' },
          { labelBn: '২০০ মিলি পাম্প', labelEn: '200ml Pump', unit: 'বোতল', buy: 105, sell: 125, badge: '২০০ মিলি' },
        ],
      },
    ],
  },

  // =========================================================================
  // 15. টুথপেস্ট ও ব্রাশ (ORAL CARE) — Brand (~42 items)
  // =========================================================================
  {
    category: 'toothpaste',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'পেপসোডেন্ট জার্মিচেক', en: 'Pepsodent Germicheck', company: 'ইউনিলিভার বাংলাদেশ (পেপসোডেন্ট)' },
      { bn: 'পেপসোডেন্ট সেন্সিটিভ', en: 'Pepsodent Sensitive', company: 'ইউনিলিভার বাংলাদেশ (পেপসোডেন্ট)' },
      { bn: 'ক্লোজআপ রেড হট', en: 'Closeup Red Hot', company: 'ইউনিলিভার বাংলাদেশ (ক্লোজআপ)' },
      { bn: 'ক্লোজআপ এভার ফ্রেশ', en: 'Closeup Ever Fresh', company: 'ইউনিলিভার বাংলাদেশ (ক্লোজআপ)' },
      { bn: 'মেডিপ্লাস ডিএস', en: 'Mediplus DS', company: 'আনফোল্ড / মেডিপ্লাস' },
      { bn: 'হোয়াইট প্লাস', en: 'White Plus', company: 'স্কয়ার টয়লেট্রিজ (হোয়াইট প্লাস)' },
      { bn: 'কোলগেট স্ট্রং টিথ', en: 'Colgate Strong Teeth', company: 'কোলগেট-পামোলিভ' },
      { bn: 'কোলগেট অ্যাক্টিভ সল্ট', en: 'Colgate Active Salt', company: 'কোলগেট-পামোলিভ' },
      { bn: 'মেসওয়াক', en: 'Meswak', company: 'ডাবর বাংলাদেশ (মেসওয়াক)' },
      { bn: 'ডাবর রেড', en: 'Dabur Red', company: 'ডাবর বাংলাদেশ (Dabur)' },
      { bn: 'সেনসোডাইন', en: 'Sensodyne', company: 'হেলিওন / সেনসোডাইন' },
    ],
    variants: [
      {
        bn: 'টুথপেস্ট',
        en: 'Toothpaste',
        packs: [
          { labelBn: '৪৫ গ্রাম টিউব', labelEn: '45g Tube', unit: 'টিউব', buy: 34, sell: 42, badge: '৪৫ গ্রাম' },
          { labelBn: '১০০ গ্রাম টিউব', labelEn: '100g Tube', unit: 'টিউব', buy: 76, sell: 90, badge: '১০০ গ্রাম' },
          { labelBn: '১৪০ গ্রাম টিউব', labelEn: '140g Tube', unit: 'টিউব', buy: 105, sell: 125, badge: '১৪০ গ্রাম' },
          { labelBn: '২০০ গ্রাম টিউব', labelEn: '200g Tube', unit: 'টিউব', buy: 138, sell: 162, badge: '২০০ গ্রাম' },
        ],
      },
    ],
  },

  // =========================================================================
  // 16. গৃহস্থালি ও ক্লিনার (HOUSEHOLD & CLEANERS) — Brand (~68 items)
  // =========================================================================
  {
    category: 'household',
    accentBg: 'bg-yellow-100 text-yellow-900',
    productType: 'brand',
    brands: [
      { bn: 'ভিম', en: 'Vim', company: 'ইউনিলিভার বাংলাদেশ (ভিম)' },
      { bn: 'ট্রিক্স', en: 'Trix', company: 'রেকিট / আরএফএল' },
      { bn: 'হুইল ডিশওয়াশ', en: 'Wheel Dishwash', company: 'ইউনিলিভার বাংলাদেশ (হুইল)' },
      { bn: 'চাকা ডিশওয়াশ', en: 'Chaka Dishwash', company: 'স্কয়ার টয়লেট্রিজ (চাকা)' },
    ],
    variants: [
      {
        bn: 'ডিশওয়াশ বার',
        en: 'Dishwash Bar',
        packs: [
          { labelBn: '১৫০ গ্রাম', labelEn: '150g', unit: 'পিস', buy: 18, sell: 22, badge: '১৫০ গ্রাম' },
          { labelBn: '৩০০ গ্রাম', labelEn: '300g', unit: 'পিস', buy: 34, sell: 40, badge: '৩০০ গ্রাম' },
        ],
      },
      {
        bn: 'ডিশওয়াশ লিকুইড',
        en: 'Dishwash Liquid',
        packs: [
          { labelBn: '২৫০ মিলি বোতল', labelEn: '250ml Bottle', unit: 'বোতল', buy: 68, sell: 80, badge: '২৫০ মিলি' },
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 122, sell: 145, badge: '৫০০ মিলি' },
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 225, sell: 260, badge: '১ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'household',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'হারপিক পাওয়ার প্লাস', en: 'Harpic Power Plus', company: 'রেকিট বেনকিজার (হারপিক)' },
      { bn: 'হারপিক বাথরুম ক্লিনার', en: 'Harpic Bathroom Cleaner', company: 'রেকিট বেনকিজার (হারপিক)' },
      { bn: 'লাইজল ফ্লোর ক্লিনার', en: 'Lizol Floor Cleaner', company: 'রেকিট বেনকিজার (লাইজল)' },
      { bn: 'শক্তি টয়লেট ক্লিনার', en: 'Shakti Toilet Cleaner', company: 'এসিআই লিমিটেড (ACI)' },
    ],
    variants: [
      {
        bn: 'ক্লিনার লিকুইড',
        en: 'Liquid Cleaner',
        packs: [
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 112, sell: 132, badge: '৫০০ মিলি' },
          { labelBn: '৭৫০ মিলি বোতল', labelEn: '750ml Bottle', unit: 'বোতল', buy: 158, sell: 185, badge: '৭৫০ মিলি' },
          { labelBn: '১ লিটার বোতল', labelEn: '1L Bottle', unit: 'বোতল', buy: 205, sell: 240, badge: '১ লিটার' },
        ],
      },
    ],
  },
  {
    category: 'household',
    accentBg: 'bg-emerald-100 text-emerald-900',
    productType: 'brand',
    brands: [
      { bn: 'ডেটল', en: 'Dettol', company: 'রেকিট বেনকিজার (ডেটল)' },
      { bn: 'স্যাভলন', en: 'Savlon', company: 'এসিআই লিমিটেড (স্যাভলন)' },
    ],
    variants: [
      {
        bn: 'অ্যান্টিসেপটিক লিকুইড',
        en: 'Antiseptic Liquid',
        packs: [
          { labelBn: '২৫০ মিলি বোতল', labelEn: '250ml Bottle', unit: 'বোতল', buy: 115, sell: 135, badge: '২৫০ মিলি' },
          { labelBn: '৫০০ মিলি বোতল', labelEn: '500ml Bottle', unit: 'বোতল', buy: 215, sell: 250, badge: '৫০০ মিলি' },
        ],
      },
    ],
  },
  {
    category: 'household',
    accentBg: 'bg-red-100 text-red-900',
    productType: 'brand',
    brands: [
      { bn: 'এসিআই অ্যারোসল', en: 'ACI Aerosol', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'ফিনিস', en: 'Finis', company: 'ফিনিস বাংলাদেশ' },
      { bn: 'মর্টিন', en: 'Mortein', company: 'রেকিট বেনকিজার (মর্টিন)' },
    ],
    variants: [
      {
        bn: 'মশা ও পোকা মারার স্প্রে',
        en: 'Insect Killer Spray',
        packs: [
          { labelBn: '২৫০ মিলি ক্যান', labelEn: '250ml Can', unit: 'বোতল', buy: 165, sell: 195, badge: '২৫০ মিলি' },
          { labelBn: '৪৭৫ মিলি ক্যান', labelEn: '475ml Can', unit: 'বোতল', buy: 280, sell: 325, badge: '৪৭৫ মিলি' },
          { labelBn: '৮০০ মিলি জাম্বো', labelEn: '800ml Jumbo', unit: 'বোতল', buy: 425, sell: 485, badge: '৮০০ মিলি' },
        ],
      },
    ],
  },
  {
    category: 'household',
    accentBg: 'bg-slate-100 text-slate-900',
    productType: 'brand',
    brands: [
      { bn: 'এসিআই ব্ল্যাক ফাইটার', en: 'ACI Black Fighter', company: 'এসিআই লিমিটেড (ACI)' },
      { bn: 'ঈগল', en: 'Eagle', company: 'ঈগল কয়েল' },
      { bn: 'ফিনিস', en: 'Finis', company: 'ফিনিস বাংলাদেশ' },
      { bn: 'গুড নাইট', en: 'Good Knight', company: 'গোদরেজ (গুড নাইট)' },
    ],
    variants: [
      {
        bn: 'মশার কয়েল',
        en: 'Mosquito Coil',
        packs: [
          { labelBn: 'সিঙ্গেল বক্স (১০ পিস)', labelEn: 'Single Box', unit: 'বক্স', buy: 50, sell: 60, badge: '১০ পিস' },
          { labelBn: 'জাম্বো প্যাক', labelEn: 'Jumbo Pack', unit: 'বক্স', buy: 78, sell: 92, badge: 'জাম্বো' },
        ],
      },
    ],
  },
  {
    category: 'household',
    accentBg: 'bg-cyan-100 text-cyan-900',
    productType: 'brand',
    brands: [
      { bn: 'বসুন্ধরা', en: 'Bashundhara', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'ফ্রেশ', en: 'Fresh', company: 'মেঘনা গ্রুপ (ফ্রেশ)' },
      { bn: 'ফে', en: 'Fay', company: 'আবুল খায়ের / ফে টিস্যু' },
    ],
    variants: [
      {
        bn: 'ফেসিয়াল টিস্যু বক্স',
        en: 'Facial Tissue Box',
        packs: [{ labelBn: '১২০ পুল বক্স', labelEn: '120 Pulls Box', unit: 'বক্স', buy: 52, sell: 65, badge: 'টিস্যু বক্স' }],
      },
      {
        bn: 'পেপার ন্যাপকিন',
        en: 'Paper Napkin',
        packs: [{ labelBn: '১০০ শিট প্যাক', labelEn: '100 Sheets', unit: 'প্যাক', buy: 42, sell: 52, badge: 'ন্যাপকিন' }],
      },
      {
        bn: 'টয়লেট টিস্যু রোল',
        en: 'Toilet Tissue Roll',
        packs: [{ labelBn: '৪ রোল প্যাক', labelEn: '4-Roll Pack', unit: 'প্যাক', buy: 88, sell: 105, badge: '৪ রোল' }],
      },
    ],
  },

  // =========================================================================
  // 17. ডিম, বেবি, সস ও অন্যান্য (OTHERS) — Brand (~68 items) + Local (~4 items)
  // =========================================================================
  {
    category: 'others',
    accentBg: 'bg-blue-100 text-blue-900',
    productType: 'brand',
    brands: [
      { bn: 'হরলিক্স ক্লাসিক', en: 'Horlicks Classic', company: 'ইউনিলিভার কনজ্যুমার (হরলিক্স)' },
      { bn: 'জুনিয়র হরলিক্স', en: 'Junior Horlicks', company: 'ইউনিলিভার কনজ্যুমার (হরলিক্স)' },
      { bn: 'উইমেনস হরলিক্স', en: "Women's Horlicks", company: 'ইউনিলিভার কনজ্যুমার (হরলিক্স)' },
      { bn: 'চকলেট হরলিক্স', en: 'Chocolate Horlicks', company: 'ইউনিলিভার কনজ্যুমার (হরলিক্স)' },
      { bn: 'মাল্টোভা', en: 'Maltova', company: 'ইউনিলিভার কনজ্যুমার (মাল্টোভা)' },
      { bn: 'বুস্ট', en: 'Boost', company: 'ইউনিলিভার কনজ্যুমার (বুস্ট)' },
    ],
    variants: [
      {
        bn: 'ম্যাল্টেড হেলথ ড্রিংক',
        en: 'Malted Health Drink',
        packs: [
          { labelBn: '২০০ গ্রাম রিফিল', labelEn: '200g Refill', unit: 'প্যাক', buy: 175, sell: 205, badge: '২০০ গ্রাম' },
          { labelBn: '৫০০ গ্রাম জার', labelEn: '500g Jar', unit: 'জার', buy: 395, sell: 445, badge: '৫০০ গ্রাম' },
          { labelBn: '১ কেজি জার', labelEn: '1kg Jar', unit: 'জার', buy: 760, sell: 840, badge: '১ কেজি' },
        ],
      },
    ],
  },
  {
    category: 'others',
    accentBg: 'bg-pink-100 text-pink-900',
    productType: 'brand',
    brands: [
      { bn: 'বসুন্ধরা বেবি', en: 'Bashundhara Baby', company: 'বসুন্ধরা গ্রুপ' },
      { bn: 'টুইংকেল', en: 'Twinkle', company: 'ইনসেপ্টা / টুইংকেল' },
      { bn: 'নিওকেয়ার', en: 'NeoCare', company: 'স্কয়ার টয়লেট্রিজ (নিওকেয়ার)' },
      { bn: 'অ্যাভনি', en: 'Avonee', company: 'এসিআই লিমিটেড (অ্যাভনি)' },
    ],
    variants: [
      {
        bn: 'বেবি ডায়াপার প্যান্ট',
        en: 'Baby Diaper Pants',
        packs: [
          { labelBn: 'S সাইজ প্যাক', labelEn: 'Size S Pack', unit: 'প্যাক', buy: 295, sell: 340, badge: 'S সাইজ' },
          { labelBn: 'M সাইজ প্যাক', labelEn: 'Size M Pack', unit: 'প্যাক', buy: 335, sell: 385, badge: 'M সাইজ' },
          { labelBn: 'L সাইজ প্যাক', labelEn: 'Size L Pack', unit: 'প্যাক', buy: 365, sell: 420, badge: 'L সাইজ' },
          { labelBn: 'XL সাইজ প্যাক', labelEn: 'Size XL Pack', unit: 'প্যাক', buy: 395, sell: 455, badge: 'XL সাইজ' },
        ],
      },
    ],
  },
  {
    category: 'others',
    accentBg: 'bg-red-100 text-red-900',
    productType: 'brand',
    brands: [
      { bn: 'প্রাণ', en: 'PRAN', company: 'প্রাণ-আরএফএল গ্রুপ (প্রাণ)' },
      { bn: 'আহমেদ', en: 'Ahmed', company: 'আহমেদ ফুড প্রোডাক্টস' },
      { bn: 'রুচি', en: 'Ruchi', company: 'স্কয়ার ফুড (রুচি)' },
      { bn: 'রাঁধুনি', en: 'Radhuni', company: 'স্কয়ার ফুড (রাঁধুনি)' },
    ],
    variants: [
      {
        bn: 'টমেটো সস / কেচাপ',
        en: 'Tomato Sauce / Ketchup',
        packs: [
          { labelBn: '৩৪০ গ্রাম বোতল', labelEn: '340g Bottle', unit: 'বোতল', buy: 78, sell: 92, badge: '৩৪০ গ্রাম' },
          { labelBn: '১ কেজি প্যাক', labelEn: '1kg Pack', unit: 'প্যাক', buy: 195, sell: 230, badge: '১ কেজি' },
        ],
      },
      {
        bn: 'আমের / জলপাই আচার',
        en: 'Mango / Olive Pickle',
        packs: [{ labelBn: '৪০০ গ্রাম জার', labelEn: '400g Jar', unit: 'জার', buy: 118, sell: 140, badge: '৪০০ গ্রাম' }],
      },
      {
        bn: 'কাসুন্দি',
        en: 'Kasundi Mustard Sauce',
        packs: [{ labelBn: '২০০ গ্রাম বোতল', labelEn: '200g Bottle', unit: 'বোতল', buy: 52, sell: 65, badge: '২০০ গ্রাম' }],
      },
    ],
  },
  {
    category: 'others',
    accentBg: 'bg-rose-100 text-rose-900',
    productType: 'brand',
    brands: [
      { bn: 'সেনোরা', en: 'Senora', company: 'স্কয়ার টয়লেট্রিজ (সেনোরা)' },
      { bn: 'ফ্রিডম', en: 'Freedom', company: 'এসিআই লিমিটেড (ফ্রিডম)' },
      { bn: 'জয়া', en: 'Joya', company: 'এসএমসি এন্টারপ্রাইজ (জয়া)' },
      { bn: 'হুইসপার', en: 'Whisper', company: 'প্রক্টর অ্যান্ড গ্যাম্বল' },
    ],
    variants: [
      {
        bn: 'স্যানিটারি ন্যাপকিন',
        en: 'Sanitary Napkin',
        packs: [
          { labelBn: '৮ পিস রেগুলার প্যাক', labelEn: '8 Pads Pack', unit: 'প্যাক', buy: 78, sell: 95, badge: '৮ পিস' },
          { labelBn: '১৫ পিস জাম্বো প্যাক', labelEn: '15 Pads Pack', unit: 'প্যাক', buy: 148, sell: 175, badge: '১৫ পিস' },
        ],
      },
    ],
  },
  {
    category: 'others',
    accentBg: 'bg-amber-100 text-amber-900',
    productType: 'brand',
    brands: [
      { bn: 'সেরেলাক হুইট', en: 'Cerelac Wheat', company: 'নেসলে বাংলাদেশ (সেরেলাক)' },
      { bn: 'সেরেলাক রাইস', en: 'Cerelac Rice', company: 'নেসলে বাংলাদেশ (সেরেলাক)' },
      { bn: 'ল্যাকটোজেন ১', en: 'Lactogen 1', company: 'নেসলে বাংলাদেশ (ল্যাকটোজেন)' },
      { bn: 'ল্যাকটোজেন ২', en: 'Lactogen 2', company: 'নেসলে বাংলাদেশ (ল্যাকটোজেন)' },
      { bn: 'বায়োমিল', en: 'Biomil', company: 'ফ্যাস্কো / বায়োমিল' },
    ],
    variants: [
      {
        bn: 'বেবি ফুড / ফর্মুলা',
        en: 'Baby Food / Formula',
        packs: [{ labelBn: '৪০০ গ্রাম প্যাক/টিন', labelEn: '400g Pack/Tin', unit: 'প্যাক', buy: 440, sell: 495, badge: '৪০০ গ্রাম' }],
      },
    ],
  },
];

function buildMegaCatalog(): MasterGroceryItem[] {
  const items: MasterGroceryItem[] = [];
  let seq = 1;

  for (const grp of MATRIX_GROUPS) {
    const imgGroup = getImageGroupForCategory(grp.category);
    for (const brand of grp.brands) {
      for (const variant of grp.variants) {
        for (const pack of variant.packs) {
          const id = `bdm_${String(seq).padStart(4, '0')}`;
          const barcode = `894119${String(seq).padStart(7, '0')}`;
          items.push({
            id,
            name: `${brand.bn} ${variant.bn} (${pack.labelBn})`,
            nameEn: `${brand.en} ${variant.en} (${pack.labelEn})`,
            company: brand.company,
            barcode,
            category: grp.category,
            unit: pack.unit,
            purchasePrice: pack.buy,
            sellingPrice: pack.sell,
            minStock: pack.minStock ?? 8,
            imageGroup: imgGroup,
            packBadge: pack.badge,
            accentBg: grp.accentBg,
            productType: grp.productType || 'brand',
          });
          seq += 1;
        }
      }
    }
  }

  return items;
}

export const BD_GROCERY_MEGA_CATALOG: MasterGroceryItem[] = buildMegaCatalog();
