import { Language } from './types';

export const CATEGORIES = [
  { id: 'rice', bn: 'চাল', en: 'Rice' },
  { id: 'lentils', bn: 'ডাল ও ছোলা', en: 'Lentils & Chickpeas' },
  { id: 'oil', bn: 'ভোজ্য তেল ও ঘি', en: 'Edible Oil & Ghee' },
  { id: 'hair_oil', bn: 'ব্যবহারিক ও চুলের তেল', en: 'Hair & Body Oil' },
  { id: 'flour', bn: 'আটা, ময়দা ও সুজি', en: 'Flour & Semolina' },
  { id: 'sugar', bn: 'চিনি ও গুড়', en: 'Sugar & Jaggery' },
  { id: 'salt', bn: 'লবণ', en: 'Salt' },
  { id: 'spices', bn: 'মসলা', en: 'Spices & Masala' },
  { id: 'dairy_tea', bn: 'চা, কফি ও দুধ', en: 'Tea, Coffee & Milk' },
  { id: 'noodles', bn: 'নুডলস, সেমাই ও পাস্তা', en: 'Noodles & Vermicelli' },
  { id: 'snacks', bn: 'বিস্কুট, চিপস ও নাস্তা', en: 'Biscuits & Snacks' },
  { id: 'beverage', bn: 'পানীয় ও জুস', en: 'Drinks & Juices' },
  { id: 'soap', bn: 'সাবান ও ডিটারজেন্ট', en: 'Soap & Detergent' },
  { id: 'shampoo', bn: 'শ্যাম্পু ও প্রসাধনী', en: 'Shampoo & Personal Care' },
  { id: 'toothpaste', bn: 'টুথপেস্ট ও ব্রাশ', en: 'Oral Care' },
  { id: 'cream_facewash', bn: 'ক্রিম ও ফেসওয়াশ', en: 'Cream & Facewash' },
  { id: 'baby', bn: 'বেবি আইটেম', en: 'Baby Items' },
  { id: 'cigarette', bn: 'সিগারেট', en: 'Cigarette' },
  { id: 'sauce_jelly', bn: 'সস, জেলি, চাটনি', en: 'Sauce, Jelly & Chutney' },
  { id: 'nuts_dates', bn: 'বাদাম ও খেজুর', en: 'Nuts & Dates' },
  { id: 'frozen_icecream', bn: 'ফ্রোজেন, পানি, আইসক্রিম', en: 'Frozen, Water & Ice Cream' },
  { id: 'household', bn: 'গৃহস্থালি ও ক্লিনার', en: 'Household & Cleaners' },
  { id: 'others', bn: 'ডিম, বেবি ও অন্যান্য', en: 'Eggs, Baby & Others' },
];

export const UNITS = [
  'পিস',
  'কেজি',
  'গ্রাম',
  'লিটার',
  'মিলি',
  'প্যাকেট',
  'বোতল',
  'ডজন',
  'হালি',
  'বস্তা',
  'কার্টুন',
  'জোড়া',
  'kg',
  'gm',
  'pcs',
  'pkt',
  'litre',
  'ml',
  'bottle',
  'jar',
  'tin',
];

export function getTodayISO(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatMoney(num: number | undefined | null): string {
  const n = Number(num) || 0;
  return '৳' + n.toLocaleString('en-US', {
    minimumFractionDigits: n % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

export function formatPhoneForWA(phone?: string): string {
  const normalized = String(phone || '').replace(/[০-৯]/g, (ch) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(ch))
  );
  const digits = normalized.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('01')) return '88' + digits;
  return digits;
}

export function maskPhone(phone?: string): string {
  const clean = String(phone || '').trim();
  if (clean.length < 7) return clean || '—';
  return `${clean.slice(0, 3)}••••${clean.slice(-3)}`;
}

export function getCategoryLabel(catId: string, lang: Language): string {
  const found = CATEGORIES.find((c) => c.id === catId);
  if (!found) return catId;
  return lang === 'bn' ? found.bn : found.en;
}

export function generateDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const TEXT = {
  bn: {
    appSub: 'মাল্টি-শাখা মুদি টালিখাতা',
    navDashboard: 'হোম',
    navPos: 'বিক্রি ও ভাউচার',
    navCustomers: 'বাকি খাতা',
    navCashbox: 'ক্যাশ বক্স',
    navInventory: 'স্টক প্রোডাক্ট',
    navPurchases: 'ক্রয় ও সাপ্লায়ার',
    navNotes: 'ব্যবসার নোট',
    navQr: 'কিউআর ও লাইভ অ্যাপ',
    navExpenses: 'দৈনিক ও মাসিক খরচ',
    navOwner: 'মালিকের পুঁজি ও লাভ',
    navStaff: 'শাখা ও স্টাফ',
    navReports: 'রিপোর্ট ও এক্সেল',
    newSale: 'নতুন বিক্রি',
    cashCustomer: 'নগদ কাস্টমার',
    creditCustomer: 'বাকি কাস্টমার',
    addNewCustomer: 'নতুন কাস্টমার যোগ',
    addProductToCart: '+ পণ্য যোগ করুন',
    pelam: 'পেলাম (জমা)',
    dilam: 'দিলাম (বাকি)',
    printPdf: 'প্রিন্ট / PDF',
    saveImage: 'ছবি ডাউনলোড (PNG)',
    shareWhatsapp: 'WhatsApp-এ ছবি/মেমো',
    downloadExcel: 'Excel ডাউনলোড',
  },
  en: {
    appSub: 'Multi-Branch Grocery TallyKhata',
    navDashboard: 'Home',
    navPos: 'POS & Vouchers',
    navCustomers: 'Due Khata',
    navCashbox: 'Cash Box',
    navInventory: 'Stock Products',
    navPurchases: 'Purchases',
    navNotes: 'Business Notes',
    navQr: 'QR & Live App',
    navExpenses: 'Daily & Monthly Expenses',
    navOwner: 'Owner Capital & P&L',
    navStaff: 'Branches & Staff',
    navReports: 'Reports & Excel',
    newSale: 'New Sale',
    cashCustomer: 'Cash Customer',
    creditCustomer: 'Credit Customer',
    addNewCustomer: 'Add Customer',
    addProductToCart: '+ Add Item',
    pelam: 'Received (Pelam)',
    dilam: 'Given Due (Dilam)',
    printPdf: 'Print / PDF',
    saveImage: 'Save Image (PNG)',
    shareWhatsapp: 'Share on WhatsApp',
    downloadExcel: 'Download Excel',
  },
} as const;
