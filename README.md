# মোস্তফা মুদি স্টোর — Multi-Branch TallyKhata (Live Web App & PWA)

**মোস্তফা মুদি স্টোর**—বাংলাদেশি মুদি দোকানের জন্য মাল্টি-শাখা (২-৩টি বিক্রয় কেন্দ্র, ২ জন ম্যানেজার, ১৫ জন সেলসম্যান) পস (POS), বাকি খাতা, ক্রয়-সাপ্লায়ার, ক্যাশবক্স, স্টক ও মালিকের প্রাইভেট পুঁজি/লাভ-ক্ষতি ম্যানেজমেন্ট ওয়েব অ্যাপ।

App Developed by **SABUJ MAHMUD**

---

## ১. `youthful-snow-0bpf3.web.app` বদলে `mostofa-mudi-store.web.app` করার উপায়

ডোমেইন URL-এ ইংরেজি অক্ষর ও হাইফেন (`mostofa-mudi-store.web.app`) ব্যবহার করতে হয় (বাংলা অক্ষর ডোমেইনে সাপোর্ট করে না, তবে অ্যাপের ভেতরে ও PWA টাইটেলে **“মোস্তফা মুদি স্টোর”** দেখাবে):

1. [Firebase Console](https://console.firebase.google.com)-এ আপনার **`youthful-snow-0bpf3`** প্রজেক্ট খুলুন।
2. **Build → Hosting** থেকে **Add another site** ক্লিক করে নতুন সাইট আইডি দিন (যেমন: `mostofa-mudi-store` বা খালি যে নামটি পাওয়া যায়)।
3. **Authentication → Settings → Authorized domains**-এ নতুন `<আপনার-সাইট-আইডি>.web.app` যোগ করুন।
4. নিচের GitHub Actions বা CLI কমান্ড দিয়ে ডিপ্লয় করলেই নতুন `.web.app` লিংকে লাইভ হয়ে যাবে।

---

## ২. GitHub রিপোজিটরি থেকে `.web.app`-এ অটো-লাইভ (সবচেয়ে সহজ)

আপনার GitHub রিপোজিটরিতে ইতিমধ্যেই `.github/workflows/firebase-hosting.yml` যুক্ত আছে।

### অপশন ক: Firebase CLI দিয়ে ১ কমান্ডে GitHub অটো-ডিপ্লয় সেটআপ (প্রস্তাবিত)
কম্পিউটারের টার্মিনালে রিপোজিটরি ফোল্ডারে চালান:
```bash
npm install
npx firebase login
npx firebase init hosting:github
```
এটি নিজেই আপনার GitHub অ্যাকাউন্টের সাথে কানেক্ট করে সিক্রেট যোগ করে দেবে। এরপর `main` ব্রাঞ্চে কোড পুশ করলেই সাইট লাইভ হবে।

### অপশন খ: সরাসরি কম্পিউটার থেকে লাইভ ডিপ্লয়
```bash
npm install
npm run build
npx firebase login
npx firebase hosting:sites:list
npx firebase deploy --only hosting
```
*(যদি নতুন সাইট আইডি যেমন `mostofa-mudi-store` তৈরি করে থাকেন, তবে `firebase.json`-এর `"hosting"` অংশে `"site": "mostofa-mudi-store"` যোগ করে ডিপ্লয় করবেন।)*
