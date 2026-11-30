export const STORE_BRAND = {
  logoUrl: '/assets/aistudio/image_0fb7add2.png',
  bismillahBn: 'বিসমিল্লাহির রাহমানির রাহিম',
  bismillahEn: 'Bismillahir Rahmanir Rahim',
  nameBn: 'মা-বাবার দোয়া জেনারেল স্টোর',
  nameEn: 'Ma-Babar Doya General Store',
  proprietorBn: 'প্রোঃ মোঃ মোস্তফা কামাল',
  proprietorEn: 'Prop: Md. Mostofa Kamal',
  taglineBn:
    'এখানে চাউল, ডাল, আটা, ময়দা, সুজি, ভোজ্য তৈল সহ যাবতীয় মুদি ও মনোহারী এবং স্টেশনারী মালামাল পাইকারী ও খুচরা বিক্রয় করা হয়।',
  taglineEn:
    'Wholesale & retail supplier of rice, lentils, flour, semolina, edible oil, groceries, cosmetics & stationery.',
  addressBn: '১নং তোফায়েল মার্কেট, মোজার মিল, ২নং ওয়ার্ড, কাশিমপুর, গাজীপুর সিটি।',
  addressEn: '1 No. Tofayel Market, Mojar Mill, Ward 2, Kashimpur, Gazipur City.',
  phonesDisplayBn: 'মোস্তফা : 01932-817434, মুনছুর : 01921-141539',
  phonesDisplayEn: 'Mostofa: 01932-817434, Monsur: 01921-141539',
  phonesShort: '01932-817434, 01921-141539',
  primaryPhone: '01932-817434',
  secondaryPhone: '01921-141539',
} as const;

export function formatMemoPhones(storePhone: string | undefined, lang: 'bn' | 'en'): string {
  const clean = (storePhone || '').trim();
  if (!clean || clean === STORE_BRAND.phonesShort || clean.includes('01932-817434')) {
    return lang === 'bn' ? STORE_BRAND.phonesDisplayBn : STORE_BRAND.phonesDisplayEn;
  }
  return `${lang === 'bn' ? 'মোবাইল' : 'Phone'}: ${clean}`;
}
