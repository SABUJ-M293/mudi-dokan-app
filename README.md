# মোস্তফা মুদি স্টোর — Multi-Branch TallyKhata (Live Web App & PWA)

**মোস্তফা মুদি স্টোর**—বাংলাদেশি মুদি দোকানের জন্য মাল্টি-শাখা (২-৩টি বিক্রয় কেন্দ্র, ২ জন ম্যানেজার, ১৫ জন সেলসম্যান) পস (POS), বাকি খাতা, ক্রয়-সাপ্লায়ার, ক্যাশবক্স, স্টক ও মালিকের প্রাইভেট পুঁজি/লাভ-ক্ষতি ম্যানেজমেন্ট ওয়েব অ্যাপ।

App Developed by **SABUJ MAHMUD**

---

## Live Firebase Project
- **Project ID:** `mostofa-mudi-dokan-app`
- **Live URL:** `https://mostofa-mudi-dokan-app.web.app`

---

## ১. প্রথমবার Firebase Console সেটআপ (`mostofa-mudi-dokan-app`)

1. [Firebase Console](https://console.firebase.google.com)-এ আপনার **`mostofa-mudi-dokan-app`** প্রজেক্ট খুলুন।
2. **Authentication চালু করা**:
   - **Build → Authentication → Get started → Sign-in method** থেকে **Google** এনাবল (Enable) করুন।
   - **Settings → Authorized domains**-এ `mostofa-mudi-dokan-app.web.app` আছে কিনা দেখুন (এবং AI Studio প্রিভিউতে ব্যবহার করতে চাইলে প্রিভিউ ডোমেইনও যোগ করুন)।
3. **Firestore Database তৈরি করা**:
   - **Build → Firestore Database → Create database** দিয়ে ডিফল্ট `(default)` ডাটাবেজ চালু করুন (Production mode)।
   - এরপর নিচের ডিপ্লয় কমান্ড চালালে `firestore.rules` স্বয়ংক্রিয়ভাবে পাবলিশ হয়ে যাবে (অথবা Console-এর **Rules** ট্যাবে `firestore.rules` ফাইলের লেখা পেস্ট করে **Publish** করুন)।

---

## ২. `https://mostofa-mudi-dokan-app.web.app`-এ লাইভ ডিপ্লয়

### উপায় ক: কম্পিউটার / GitHub রিপোজিটরি ফোল্ডার থেকে ১ কমান্ডে লাইভ
```bash
npm install
npx firebase login
npm run deploy
```
*(এটি `npm run build` করে `dist` এবং `firestore.rules` একসাথে `https://mostofa-mudi-dokan-app.web.app`-এ পাবলিশ করে দেবে।)*

### উপায় খ: GitHub Push করলেই অটো-লাইভ (GitHub Actions)
এই প্রজেক্টে `.github/workflows/firebase-hosting.yml` যুক্ত আছে:
1. টার্মিনালে `npx firebase init hosting:github` চালান, অথবা Firebase Console → **Project settings → Service accounts → Generate new private key** থেকে JSON নিয়ে GitHub Repo → **Settings → Secrets and variables → Actions**-এ `FIREBASE_SERVICE_ACCOUNT_MOSTOFA_MUDI_DOKAN_APP` নামে সেভ করুন।
2. `main` ব্রাঞ্চে কোড পুশ করলেই স্বয়ংক্রিয়ভাবে **`https://mostofa-mudi-dokan-app.web.app`** আপডেট হয়ে যাবে।
