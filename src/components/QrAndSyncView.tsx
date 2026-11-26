import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Copy, Download, QrCode, Smartphone } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Customer, Language, Sale, StoreConfig, UserRole } from '../types';

interface Props {
  store: StoreConfig;
  customers: Customer[];
  sales: Sale[];
  userRole?: UserRole;
  lang: Language;
  onToast: (msg: string) => void;
}

export const QrAndSyncView: React.FC<Props> = ({ store, customers, sales, userRole = 'owner', lang, onToast }) => {
  const [portalQrUrl, setPortalQrUrl] = useState('');
  const [paymentQrUrl, setPaymentQrUrl] = useState('');
  const [toggling, setToggling] = useState(false);

  const portalLink = `${window.location.origin}/?shop=${encodeURIComponent(store.id)}&mode=customer`;
  const paymentPayload = store.bkashNumber
    ? `bKash: ${store.bkashNumber}${store.nagadNumber ? ` | Nagad: ${store.nagadNumber}` : ''} (${store.name})`
    : `${store.name} - ${store.phone}`;

  useEffect(() => {
    QRCode.toDataURL(portalLink, { width: 260, margin: 2, color: { dark: '#0F172A', light: '#FFFFFF' } })
      .then(setPortalQrUrl)
      .catch(console.error);
    QRCode.toDataURL(paymentPayload, { width: 260, margin: 2, color: { dark: '#059669', light: '#FFFFFF' } })
      .then(setPaymentQrUrl)
      .catch(console.error);
  }, [portalLink, paymentPayload]);

  const handleTogglePortal = async () => {
    if (toggling) return;
    setToggling(true);
    const nextVal = !store.publicPortalEnabled;
    const batch = writeBatch(db);
    const ts = serverTimestamp();

    batch.update(doc(db, 'stores', store.id), {
      publicPortalEnabled: nextVal,
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicProfile', 'info'), {
      publicPortalEnabled: nextVal,
      updatedAt: ts,
    });
    customers.forEach((c) => {
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', c.id), {
        portalPublic: nextVal,
        updatedAt: ts,
      });
    });
    sales.forEach((s) => {
      batch.update(doc(db, 'stores', store.id, 'publicVouchers', s.id), {
        portalPublic: nextVal,
        updatedAt: ts,
      });
    });

    try {
      await batch.commit();
      onToast(
        nextVal
          ? lang === 'bn'
            ? 'কাস্টমার পোর্টাল চালু করা হয়েছে'
            : 'Customer portal enabled'
          : lang === 'bn'
          ? 'কাস্টমার পোর্টাল বন্ধ করা হয়েছে'
          : 'Customer portal disabled'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Multi-Device Sync Info */}
      <div className="bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-sm font-bold flex items-center gap-2">
            <Smartphone className="w-5 h-5" />
            <span>{lang === 'bn' ? 'একাধিক ডিভাইস সিঙ্ক ও কাস্টমার পোর্টাল' : 'Multi-Device Sync & Customer Portal'}</span>
          </div>
          <p className="text-xs opacity-90 leading-relaxed max-w-2xl">
            {lang === 'bn'
              ? 'অন্য মোবাইল বা কম্পিউটারে একই Google অ্যাকাউন্ট দিয়ে লগইন করলে আপনার সম্পূর্ণ দোকান রিয়েল-টাইমে সিঙ্ক হবে। আর নিচের QR কোড বা লিংক দিলে কাস্টমাররা যেকোনো ডিভাইস থেকে নিজেদের বাকি ও তারিখ-ভিত্তিক ভাউচার দেখতে পারবে।'
              : 'Sign in with the same Google account on any phone or PC for full real-time sync. Share the QR code or link below so customers can view their due ledger and date-wise vouchers from any device.'}
          </p>
        </div>
        {userRole === 'owner' && (
          <button
            onClick={handleTogglePortal}
            disabled={toggling}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              store.publicPortalEnabled
                ? 'bg-white text-indigo-700 hover:bg-indigo-50'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {store.publicPortalEnabled
              ? lang === 'bn'
                ? '✓ পোর্টাল চালু আছে (বন্ধ করুন)'
                : '✓ Portal Active (Disable)'
              : lang === 'bn'
              ? 'পোর্টাল চালু করুন'
              : 'Enable Portal'}
          </button>
        )}
      </div>

      {/* Two QR Code Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Customer Portal QR */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <QrCode className="w-5 h-5 text-indigo-600" />
            <span>{lang === 'bn' ? 'কাস্টমার বাকি ও ভাউচার পোর্টাল QR' : 'Customer Portal QR Code'}</span>
          </div>
          {portalQrUrl && (
            <img
              src={portalQrUrl}
              alt="Customer Portal QR"
              className="w-52 h-52 rounded-xl border border-slate-200 p-2 bg-white"
            />
          )}
          <div className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700 break-all">
            Shop ID: {store.id}
          </div>
          <div className="w-full grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                navigator.clipboard?.writeText(portalLink);
                onToast(lang === 'bn' ? 'পোর্টাল লিংক কপি হয়েছে' : 'Portal link copied');
              }}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'লিংক কপি' : 'Copy Link'}</span>
            </button>
            <a
              href={portalQrUrl}
              download={`store-portal-qr.png`}
              className="min-h-[40px] px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'QR ডাউনলোড' : 'Download QR'}</span>
            </a>
          </div>
        </div>

        {/* Store Bangla/Payment QR */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <QrCode className="w-5 h-5 text-emerald-600" />
            <span>{lang === 'bn' ? 'ডিজিটাল পেমেন্ট QR (bKash / Nagad)' : 'Store Payment QR'}</span>
          </div>
          {paymentQrUrl && (
            <img
              src={paymentQrUrl}
              alt="Payment QR"
              className="w-52 h-52 rounded-xl border border-slate-200 p-2 bg-white"
            />
          )}
          <div className="w-full p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 tabular-nums">
            {store.bkashNumber ? `bKash: ${store.bkashNumber}` : ''} {store.nagadNumber ? `· Nagad: ${store.nagadNumber}` : ''}
          </div>
          <a
            href={paymentQrUrl}
            download={`payment-qr.png`}
            className="w-full min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'পেমেন্ট QR ডাউনলোড' : 'Download Payment QR'}</span>
          </a>
        </div>
      </div>
    </div>
  );
};
