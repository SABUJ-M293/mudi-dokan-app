import { Language } from './types';

export const CATEGORIES = [
  { id: 'rice', bn: 'চাল', en: 'Rice' },
  { id: 'lentils', bn: 'ডাল', en: 'Lentils' },
  { id: 'oil', bn: 'তেল', en: 'Oil' },
  { id: 'soap', bn: 'সাবান', en: 'Soap' },
  { id: 'shampoo', bn: 'শ্যাম্পু', en: 'Shampoo' },
  { id: 'toothpaste', bn: 'টুথপেস্ট', en: 'Toothpaste' },
  { id: 'sugar', bn: 'চিনি', en: 'Sugar' },
  { id: 'salt', bn: 'লবণ', en: 'Salt' },
  { id: 'spices', bn: 'মসলা আইটেম', en: 'Spices' },
  { id: 'snacks', bn: 'বিস্কুট/নাস্তা', en: 'Biscuits/Snacks' },
  { id: 'others', bn: 'অন্যান্য', en: 'Others' },
];

export const UNITS = ['kg', 'gm', 'pcs', 'pkt', 'litre', 'bottle', 'হালি', 'বস্তা', 'ডজন'];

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
  const digits = String(phone || '').replace(/\D/g, '');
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
    navInventory: 'স্টক হিসাব',
    navPurchases: 'ক্রয় ও সাপ্লায়ার',
    navNotes: 'ব্যবসার নোট',
    navQr: 'কিউআর ও লাইভ অ্যাপ',
    navOwner: 'মালিকের পুঁজি ও লাভ',
    navStaff: 'শাখা ও স্টাফ (ম্যানেজার/সেলসম্যান)',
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
    navInventory: 'Stock',
    navPurchases: 'Purchases',
    navNotes: 'Business Notes',
    navQr: 'QR & Live App',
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
