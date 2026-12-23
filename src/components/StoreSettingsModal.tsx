import React, { useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Bell, CheckCircle2, Eye, EyeOff, KeyRound, Mail, Phone, RefreshCw, ShieldCheck, Sparkles, Trash2, Users, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ApprovalRequest, BranchSnapshot, Language, StoreConfig, UserRole } from '../types';
import { bnToEnDigits } from '../utils/numberInput';
import {
  extractCoOwnerEmailsFromNotes,
  extractUserPresenceFromNotes,
} from '../utils/customerArchive';
import {
  isDummySeedStaffEmail,
  isDummySeedStaffId,
  manageBranchCoOwner,
  syncBranchAccessLists,
} from '../data/seedStore';
import { APP_VERSION } from '../version';
import { STORE_BRAND } from '../constants/storeBranding';
import { applyAppUpdateNow, checkRemoteAppVersion } from '../utils/appUpdater';

interface Props {
  store: StoreConfig;
  allStores?: StoreConfig[];
  branches?: BranchSnapshot[];
  approvalRequests?: ApprovalRequest[];
  userRole?: UserRole;
  pendingUpdateVersion?: number | null;
  lang: Language;
  onOpenStaffManage?: () => void;
  onClose: () => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

type AccessUserRole = 'owner' | 'co_owner' | 'manager' | 'salesman';

interface AccessUserSummary {
  email: string;
  name: string;
  phone: string;
  role: AccessUserRole;
  branches: number[];
  appVersion?: number;
  lastActiveAt?: number;
}

function formatRelativeActive(tsMs: number | undefined, lang: Language): string {
  if (!tsMs || tsMs <= 0) return '';
  const diffMin = Math.floor((Date.now() - tsMs) / 60000);
  if (diffMin < 2) return lang === 'bn' ? 'এইমাত্র সক্রিয়' : 'Active now';
  if (diffMin < 60) return lang === 'bn' ? `${diffMin} মি. আগে` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'bn' ? `${diffHr} ঘণ্টা আগে` : `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays <= 7) return lang === 'bn' ? `${diffDays} দিন আগে` : `${diffDays}d ago`;
  return new Date(tsMs).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US');
}

export const StoreSettingsModal: React.FC<Props> = ({
  store,
  allStores = [],
  branches = [],
  approvalRequests = [],
  userRole = 'owner',
  pendingUpdateVersion = null,
  lang,
  onOpenStaffManage,
  onClose,
  onToast,
}) => {
  const isOwner = userRole === 'owner';
  const isDefaultSeedPin =
    (store.ownerPin || '') === '1234' &&
    localStorage.getItem(`mudi_pin_configured_${store.ownerUid}`) !== '1';

  const [name, setName] = useState(store.name);
  const [nameEn, setNameEn] = useState(store.nameEn || '');
  const [phone, setPhone] = useState(store.phone);
  const [address, setAddress] = useState(store.address);
  const [ownerPin, setOwnerPin] = useState(isDefaultSeedPin ? '' : store.ownerPin || '');
  const [showPin, setShowPin] = useState(false);
  const [syncAllBranchesPin, setSyncAllBranchesPin] = useState(true);
  const [bkash, setBkash] = useState(store.bkashNumber || '');
  const [nagad, setNagad] = useState(store.nagadNumber || '');
  const [saving, setSaving] = useState(false);
  const [userFilterTab, setUserFilterTab] = useState<'all' | 'updated' | 'pending_update'>('all');
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);

  // Manual App Update state inside Settings (for users who skipped/missed an update notification)
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [detectedRemoteVersion, setDetectedRemoteVersion] = useState<number>(
    pendingUpdateVersion && pendingUpdateVersion > APP_VERSION ? pendingUpdateVersion : APP_VERSION
  );
  const [swUpdateWaiting, setSwUpdateWaiting] = useState<boolean>(Boolean(pendingUpdateVersion));
  const [lastCheckedMsg, setLastCheckedMsg] = useState<string>('');

  const handleCheckAppUpdate = async (silent = false) => {
    if (checkingUpdate || applyingUpdate) return;
    setCheckingUpdate(true);
    try {
      const result = await checkRemoteAppVersion();
      if (result.latestVersion > APP_VERSION) {
        setDetectedRemoteVersion(result.latestVersion);
      }
      setSwUpdateWaiting(result.swWaiting);
      if (result.hasUpdate) {
        const targetV = result.latestVersion > APP_VERSION ? result.latestVersion : APP_VERSION + 1;
        setLastCheckedMsg(
          lang === 'bn'
            ? `নতুন আপডেট (ভার্সন ${targetV}) পাওয়া গেছে! নিচের বাটনে ক্লিক করে আপডেট করুন।`
            : `New update (v${targetV}) available! Click below to update now.`
        );
        if (!silent) {
          onToast(
            lang === 'bn'
              ? `নতুন আপডেট (v${targetV}) পাওয়া গেছে!`
              : `New update (v${targetV}) found!`,
            'success'
          );
        }
      } else if (result.error) {
        setLastCheckedMsg(
          lang === 'bn'
            ? 'ইন্টারনেট সংযোগ পরীক্ষা করুন অথবা নিচের বাটন দিয়ে রিফ্রেশ করুন।'
            : 'Check internet connection or tap reload below.'
        );
      } else {
        setLastCheckedMsg(
          lang === 'bn'
            ? `আপনার অ্যাপটি সর্বশেষ ভার্সনে (v${APP_VERSION}) আছে।`
            : `Your app is up to date (v${APP_VERSION}).`
        );
        if (!silent) {
          onToast(
            lang === 'bn'
              ? `আপনার অ্যাপটি সর্বশেষ ভার্সনে (v${APP_VERSION}) আছে`
              : `App is already on the latest version (v${APP_VERSION})`
          );
        }
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    void handleCheckAppUpdate(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasAvailableUpdate =
    detectedRemoteVersion > APP_VERSION || swUpdateWaiting || Boolean(pendingUpdateVersion);
  const displayTargetVersion = Math.max(
    detectedRemoteVersion,
    pendingUpdateVersion || 0,
    swUpdateWaiting ? APP_VERSION + 1 : APP_VERSION
  );

  const handleManualUpdateNow = async () => {
    if (applyingUpdate) return;
    setApplyingUpdate(true);
    await applyAppUpdateNow(hasAvailableUpdate ? displayTargetVersion : undefined);
  };

  const ownedBranches = allStores.filter((s) => s.ownerUid === store.ownerUid && s.id !== store.id);

  const {
    accessUsers,
    ownerCount,
    managerCount,
    salesmanCount,
    updatedCount,
    pendingUpdateCount,
    pendingRequests,
    validBranchesList,
  } = useMemo(() => {
    const validBranches =
      branches.length > 0
        ? branches.filter(
            (b) => (b.store.branchNumber === 1 || b.store.branchNumber === 2) && !b.store.id.startsWith('branch_3_')
          )
        : [
            {
              store,
              staff: [],
              products: [],
              customers: [],
              payments: [],
              sales: [],
              suppliers: [],
              purchases: [],
              cashbox: [],
              notes: [],
              ownerFinance: null,
              capitalLogs: [],
            },
          ];

    const allNotes = validBranches.flatMap((b) => b.notes || []);
    const presenceMap = extractUserPresenceFromNotes(allNotes);

    const reqByEmail = new Map<string, ApprovalRequest>();
    approvalRequests.forEach((r) => {
      const em = (r.email || '').trim().toLowerCase();
      if (em && !isDummySeedStaffEmail(em) && (!reqByEmail.has(em) || r.status === 'approved')) {
        reqByEmail.set(em, r);
      }
    });

    const roleRank: Record<AccessUserRole, number> = {
      owner: 4,
      co_owner: 3,
      manager: 2,
      salesman: 1,
    };

    const map = new Map<string, AccessUserSummary>();

    const upsertUser = (rawEmail: string, role: AccessUserRole, branchNum: number, name?: string, phone?: string) => {
      const email = (rawEmail || '').trim().toLowerCase();
      if (!email || isDummySeedStaffEmail(email)) return;
      const fallbackReq = reqByEmail.get(email);
      const ping = presenceMap[email];
      const cleanName = (name || fallbackReq?.name || ping?.name || '').trim() || email.split('@')[0];
      const cleanPhone = (phone || fallbackReq?.phone || '').trim();
      const existing = map.get(email);
      if (!existing) {
        map.set(email, {
          email,
          name: cleanName,
          phone: cleanPhone,
          role,
          branches: [branchNum],
          appVersion: ping?.appVersion,
          lastActiveAt: ping?.lastActiveAt,
        });
        return;
      }
      if (roleRank[role] > roleRank[existing.role]) {
        existing.role = role;
      }
      if (!existing.branches.includes(branchNum)) {
        existing.branches = [...existing.branches, branchNum].sort((a, b) => a - b);
      }
      if (name && name.trim()) existing.name = name.trim();
      if (phone && phone.trim()) existing.phone = phone.trim();
      if (ping) {
        existing.appVersion = ping.appVersion;
        existing.lastActiveAt = ping.lastActiveAt;
      }
    };

    validBranches.forEach((b) => {
      const brNum = b.store.branchNumber || 1;
      const primaryEmail = (b.store.ownerEmail || '').trim().toLowerCase();
      if (primaryEmail) {
        upsertUser(
          primaryEmail,
          'owner',
          brNum,
          lang === 'bn' ? 'প্রধান মালিক' : 'Primary Owner',
          b.store.phone
        );
      }

      const coOwners = Array.from(
        new Set([
          ...(b.store.coOwnerEmails || []).map((e) => e.trim().toLowerCase()),
          ...extractCoOwnerEmailsFromNotes(b.notes || []),
        ])
      ).filter((e) => e && e !== primaryEmail && !isDummySeedStaffEmail(e));
      coOwners.forEach((em) => upsertUser(em, 'co_owner', brNum));

      const activeStaff = (b.staff || []).filter(
        (s) => s.active !== false && !isDummySeedStaffId(s.id) && !isDummySeedStaffEmail(s.email)
      );
      activeStaff.forEach((s) => {
        const em = (s.email || '').trim().toLowerCase();
        if (!em || em === primaryEmail) return;
        upsertUser(em, s.role === 'manager' ? 'manager' : 'salesman', brNum, s.name, s.phone);
      });

      (b.store.managerEmails || []).forEach((emRaw) => {
        const em = (emRaw || '').trim().toLowerCase();
        if (!em || em === primaryEmail || coOwners.includes(em) || isDummySeedStaffEmail(em)) return;
        upsertUser(em, 'manager', brNum);
      });
      (b.store.salesmanEmails || []).forEach((emRaw) => {
        const em = (emRaw || '').trim().toLowerCase();
        if (!em || em === primaryEmail || coOwners.includes(em) || isDummySeedStaffEmail(em)) return;
        upsertUser(em, 'salesman', brNum);
      });
    });

    const sortedUsers = Array.from(map.values()).sort(
      (a, b) => roleRank[b.role] - roleRank[a.role] || a.name.localeCompare(b.name, 'bn')
    );

    const updated = sortedUsers.filter((u) => (u.appVersion || 0) >= APP_VERSION).length;

    return {
      accessUsers: sortedUsers,
      ownerCount: sortedUsers.filter((u) => u.role === 'owner' || u.role === 'co_owner').length,
      managerCount: sortedUsers.filter((u) => u.role === 'manager').length,
      salesmanCount: sortedUsers.filter((u) => u.role === 'salesman').length,
      updatedCount: updated,
      pendingUpdateCount: sortedUsers.length - updated,
      pendingRequests: approvalRequests.filter((r) => r.status === 'pending' && !isDummySeedStaffEmail(r.email)),
      validBranchesList: validBranches,
    };
  }, [branches, store, approvalRequests, lang]);

  const filteredAccessUsers = useMemo(() => {
    if (userFilterTab === 'updated') {
      return accessUsers.filter((u) => (u.appVersion || 0) >= APP_VERSION);
    }
    if (userFilterTab === 'pending_update') {
      return accessUsers.filter((u) => (u.appVersion || 0) < APP_VERSION);
    }
    return accessUsers;
  }, [accessUsers, userFilterTab]);

  const handleRemoveUser = async (target: AccessUserSummary) => {
    if (target.role === 'owner' || removingEmail) return;
    setRemovingEmail(target.email);
    try {
      for (const b of validBranchesList) {
        const coOwners = Array.from(
          new Set([
            ...(b.store.coOwnerEmails || []).map((e) => e.trim().toLowerCase()),
            ...extractCoOwnerEmailsFromNotes(b.notes || []),
          ])
        ).filter((e) => e && e !== (b.store.ownerEmail || '').trim().toLowerCase() && !isDummySeedStaffEmail(e));
        const realStaff = (b.staff || []).filter(
          (s) => !isDummySeedStaffId(s.id) && !isDummySeedStaffEmail(s.email)
        );
        if (target.role === 'co_owner' && coOwners.includes(target.email)) {
          await manageBranchCoOwner({
            store: b.store,
            staffList: realStaff,
            currentCoOwners: coOwners,
            targetEmail: target.email,
            action: 'remove',
          });
        } else {
          const matchingDocs = (b.staff || []).filter(
            (s) => (s.email || '').trim().toLowerCase() === target.email
          );
          for (const md of matchingDocs) {
            await deleteDoc(doc(db, 'stores', b.store.id, 'staff', md.id));
          }
          const nextStaff = realStaff.filter(
            (s) => (s.email || '').trim().toLowerCase() !== target.email
          );
          const inBranchArrays =
            (b.store.managerEmails || []).some((e) => e.trim().toLowerCase() === target.email) ||
            (b.store.salesmanEmails || []).some((e) => e.trim().toLowerCase() === target.email) ||
            (b.store.authorizedEmails || []).some((e) => e.trim().toLowerCase() === target.email);
          if (matchingDocs.length > 0 || inBranchArrays) {
            await syncBranchAccessLists(
              b.store.id,
              b.store.ownerUid,
              b.store.ownerEmail || '',
              nextStaff,
              coOwners.filter((e) => e !== target.email)
            );
          }
        }
      }
      onToast(
        lang === 'bn'
          ? `${target.name} (${target.email}) এক্সেস তালিকা থেকে সরানো হয়েছে`
          : `Removed ${target.email} from authorized users`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/staff`);
    } finally {
      setRemovingEmail(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = bnToEnDigits(ownerPin.trim());
    if (cleanPin.length < 4 || cleanPin.length > 12) {
      onToast(
        lang === 'bn' ? 'কমপক্ষে ৪ সংখ্যার মালিকের পিন দিন (সর্বোচ্চ ১২)' : 'Owner PIN must be 4–12 characters',
        'warning'
      );
      return;
    }
    if (saving) return;
    setSaving(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    batch.update(doc(db, 'stores', store.id), {
      name: name.trim(),
      nameEn: nameEn.trim(),
      phone: phone.trim(),
      address: address.trim(),
      ownerPin: cleanPin,
      bkashNumber: bkash.trim(),
      nagadNumber: nagad.trim(),
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicProfile', 'info'), {
      name: name.trim(),
      nameEn: nameEn.trim(),
      area: address.trim(),
      bkashNumber: bkash.trim(),
      nagadNumber: nagad.trim(),
      updatedAt: ts,
    });

    if (syncAllBranchesPin && ownedBranches.length > 0) {
      ownedBranches.forEach((other) => {
        batch.update(doc(db, 'stores', other.id), {
          ownerPin: cleanPin,
          updatedAt: ts,
        });
      });
    }

    try {
      await batch.commit();
      localStorage.setItem(`mudi_pin_configured_${store.ownerUid}`, '1');
      onClose();
      onToast(lang === 'bn' ? 'দোকানের তথ্য ও মালিকের পিন সংরক্ষণ হয়েছে' : 'Store settings & Owner PIN saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {isOwner
              ? lang === 'bn'
                ? 'দোকান সেটিংস, পিন ও অ্যাপ আপডেট'
                : 'Store Settings, PIN & App Update'
              : lang === 'bn'
              ? 'অ্যাপ সেটিংস ও আপডেট'
              : 'App Settings & Update'}
          </h3>
          <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* App Update Card (Always accessible for every user who missed/skipped an update notification) */}
          <div
            className={`rounded-2xl border-2 p-4 space-y-3 ${
              hasAvailableUpdate
                ? 'bg-gradient-to-br from-emerald-50 via-teal-50/70 to-amber-50/70 border-emerald-400'
                : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={STORE_BRAND.logoUrl}
                  alt={STORE_BRAND.nameBn}
                  className="w-11 h-11 rounded-xl bg-white p-0.5 object-contain border border-emerald-200 shadow-xs shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h4 className="text-sm font-extrabold text-slate-900">
                      {lang === 'bn' ? 'অ্যাপ আপডেট' : 'App Update'}
                    </h4>
                    <span className="px-2 py-0.5 rounded-full bg-[#184453] text-white text-[10px] font-bold tabular-nums">
                      {lang === 'bn' ? `বর্তমান: v${APP_VERSION}` : `Current: v${APP_VERSION}`}
                    </span>
                    {hasAvailableUpdate && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold animate-pulse">
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>
                          {lang === 'bn' ? `নতুন v${displayTargetVersion} প্রস্তুত` : `v${displayTargetVersion} Ready`}
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                    {lastCheckedMsg ||
                      (lang === 'bn'
                        ? 'আপডেট নোটিফিকেশন যাওয়ার পরে আপডেট না করে থাকলে এখান থেকে যেকোনো সময় নতুন ভার্সন আপডেট করে নিতে পারবেন।'
                        : 'If you skipped an update notification earlier, check and install the latest version anytime here.')}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={() => void handleManualUpdateNow()}
                className={`flex-1 min-w-[160px] min-h-[40px] px-3.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition-colors ${
                  hasAvailableUpdate
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-[#184453] hover:bg-[#14323A] text-white'
                } disabled:opacity-60`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${applyingUpdate ? 'animate-spin' : ''}`} />
                <span>
                  {applyingUpdate
                    ? lang === 'bn'
                      ? 'আপডেট হচ্ছে...'
                      : 'Updating...'
                    : hasAvailableUpdate
                    ? lang === 'bn'
                      ? `এখনই আপডেট করুন (v${displayTargetVersion})`
                      : `Update Now (v${displayTargetVersion})`
                    : lang === 'bn'
                    ? 'নতুন ভার্সনে আপডেট / রিলোড করুন'
                    : 'Update / Reload Latest Version'}
                </span>
              </button>
              <button
                type="button"
                disabled={checkingUpdate || applyingUpdate}
                onClick={() => void handleCheckAppUpdate(false)}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>
                  {checkingUpdate
                    ? lang === 'bn'
                      ? 'চেক হচ্ছে...'
                      : 'Checking...'
                    : lang === 'bn'
                    ? 'আপডেট চেক করুন'
                    : 'Check Update'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-emerald-800 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'আপডেট করলে আপনার কোনো হিসাব, বাকি খাতা, স্টক বা লগইন ডাটা নষ্ট হবে না।'
                  : 'All store accounts, due khata, inventory, and login stay 100% safe.'}
              </span>
            </div>
          </div>

          {!isOwner ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="font-bold text-slate-900">
                  {lang === 'bn' ? store.name : store.nameEn || store.name}
                </div>
                {store.address && <div className="text-slate-600">{store.address}</div>}
                {store.phone && <div className="text-slate-600 tabular-nums">{store.phone}</div>}
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                </button>
              </div>
            </div>
          ) : (
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দোকানের নাম (বাংলা) *' : 'Store Name (Bangla) *'}
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দোকানের নাম (English)' : 'Store Name (English)'}
            </label>
            <input
              type="text"
              maxLength={120}
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'দোকানের মোবাইল *' : 'Phone *'}
              </label>
              <input
                type="tel"
                required
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-rose-600" />
                <span>{lang === 'bn' ? 'মালিকের প্রাইভেট পিন (৪+ সংখ্যা) *' : 'Owner Private PIN (4+ digits) *'}</span>
              </label>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={12}
                  value={ownerPin}
                  onChange={(e) => setOwnerPin(e.target.value)}
                  placeholder="••••"
                  className="w-full min-h-[42px] pl-3 pr-10 rounded-xl border border-rose-200 focus:border-rose-500 focus:outline-none text-sm font-mono tracking-widest font-bold"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                  aria-label="Toggle PIN visibility"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                {lang === 'bn'
                  ? 'মালিকের পুঁজি, লাভ-ক্ষতি ও যেকোনো ডিলিট যাচাইয়ের গোপন পিন'
                  : 'Private PIN for capital, P&L & delete verification'}
              </p>
            </div>
          </div>

          {ownedBranches.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={syncAllBranchesPin}
                onChange={(e) => setSyncAllBranchesPin(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>
                {lang === 'bn'
                  ? 'সব শাখায় (শাখা ১ ও ২) একই মালিকের পিন সেট করুন'
                  : 'Apply same Owner PIN across all owned branches'}
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'দোকানের ঠিকানা *' : 'Address *'}
            </label>
            <input
              type="text"
              required
              maxLength={240}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">bKash Number (QR)</label>
              <input
                type="tel"
                maxLength={30}
                value={bkash}
                onChange={(e) => setBkash(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nagad Number (QR)</label>
              <input
                type="tel"
                maxLength={30}
                value={nagad}
                onChange={(e) => setNagad(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Active App Users, Roles & Access Requests Directory */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
                    {lang === 'bn' ? 'অ্যাপ ব্যবহারকারী ও এক্সেস তালিকা' : 'App Users & Access Directory'}
                  </h4>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {lang === 'bn'
                      ? `মোট ${accessUsers.length} জন অ্যাকাউন্টে অ্যাপ চলছে`
                      : `${accessUsers.length} active authorized accounts`}
                  </p>
                </div>
              </div>
              {onOpenStaffManage && (
                <button
                  type="button"
                  onClick={onOpenStaffManage}
                  className="min-h-[32px] px-3 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? '+ এক্সেস ম্যানেজ করুন' : 'Manage Access'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-base font-extrabold text-slate-900 tabular-nums">{accessUsers.length}</div>
                <div className="text-[10px] font-semibold text-slate-600">{lang === 'bn' ? 'মোট ইউজার' : 'Total'}</div>
              </div>
              <div className="p-2 rounded-xl bg-rose-50 border border-rose-200">
                <div className="text-base font-extrabold text-rose-700 tabular-nums">{ownerCount}</div>
                <div className="text-[10px] font-semibold text-rose-700">{lang === 'bn' ? 'মালিক' : 'Owners'}</div>
              </div>
              <div className="p-2 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-base font-extrabold text-indigo-700 tabular-nums">{managerCount}</div>
                <div className="text-[10px] font-semibold text-indigo-700">{lang === 'bn' ? 'ম্যানেজার' : 'Managers'}</div>
              </div>
              <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-base font-extrabold text-emerald-700 tabular-nums">{salesmanCount}</div>
                <div className="text-[10px] font-semibold text-emerald-700">{lang === 'bn' ? 'সেলসম্যান' : 'Salesmen'}</div>
              </div>
            </div>

            {/* Live App Update List (আপডেট লিস্ট) */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-emerald-950">
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-700" />
                  <span>
                    {lang === 'bn'
                      ? `আপডেট লিস্ট (সর্বশেষ ভার্সন v${APP_VERSION})`
                      : `Update List (Latest v${APP_VERSION})`}
                  </span>
                </span>
                <span className="inline-flex items-center gap-2 font-bold tabular-nums">
                  <span className="text-emerald-700">
                    {lang === 'bn' ? `আপডেট করেছে: ${updatedCount}` : `Updated: ${updatedCount}`}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-amber-700">
                    {lang === 'bn' ? `বাকি: ${pendingUpdateCount}` : `Pending: ${pendingUpdateCount}`}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', bn: `সব অথেনটিক (${accessUsers.length})`, en: `All (${accessUsers.length})` },
                    { id: 'updated', bn: `আপডেট করেছে v${APP_VERSION} (${updatedCount})`, en: `Updated (${updatedCount})` },
                    { id: 'pending_update', bn: `আপডেট বাকি (${pendingUpdateCount})`, en: `Not Updated (${pendingUpdateCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setUserFilterTab(tab.id)}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold transition-colors ${
                      userFilterTab === tab.id
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'bn' ? tab.bn : tab.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/40">
              {filteredAccessUsers.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-slate-500 bg-white">
                  {lang === 'bn' ? 'এই তালিকায় কোনো অ্যাকাউন্ট নেই।' : 'No accounts in this filter.'}
                </div>
              ) : filteredAccessUsers.map((u) => {
                const roleLabel =
                  u.role === 'owner'
                    ? lang === 'bn'
                      ? 'প্রধান মালিক'
                      : 'Primary Owner'
                    : u.role === 'co_owner'
                    ? lang === 'bn'
                      ? 'সহ-মালিক (মালিক)'
                      : 'Co-Owner'
                    : u.role === 'manager'
                    ? lang === 'bn'
                      ? 'ম্যানেজার'
                      : 'Manager'
                    : lang === 'bn'
                    ? 'সেলসম্যান'
                    : 'Salesman';
                const roleBadgeClass =
                  u.role === 'owner'
                    ? 'bg-rose-600 text-white'
                    : u.role === 'co_owner'
                    ? 'bg-amber-600 text-white'
                    : u.role === 'manager'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-emerald-600 text-white';
                const branchText =
                  u.branches.length > 1
                    ? lang === 'bn'
                      ? 'সব শাখা (১ ও ২)'
                      : 'All Branches'
                    : lang === 'bn'
                    ? `শাখা:${u.branches[0] === 2 ? '২' : '১'}`
                    : `Branch ${u.branches[0]}`;
                const isUpdated = (u.appVersion || 0) >= APP_VERSION;
                const activeLabel = formatRelativeActive(u.lastActiveAt, lang);

                return (
                  <div key={u.email} className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 truncate">{u.name}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${roleBadgeClass}`}>
                          {roleLabel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold">
                          {branchText}
                        </span>
                        {isUpdated ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold tabular-nums">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>v{u.appVersion} {lang === 'bn' ? 'আপডেটেড' : 'Updated'}</span>
                          </span>
                        ) : u.appVersion ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold tabular-nums">
                            v{u.appVersion} ({lang === 'bn' ? 'পুরনো' : 'Old'})
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">
                            {lang === 'bn' ? 'এখনো ওপেন করেনি' : 'Not opened'}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate font-mono text-[10.5px]">{u.email}</span>
                        </span>
                        {u.phone && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{u.phone}</span>
                          </span>
                        )}
                        {activeLabel && (
                          <span className="text-[10px] text-emerald-700 font-semibold">
                            · {activeLabel}
                          </span>
                        )}
                      </div>
                    </div>
                    {u.role !== 'owner' && (
                      <button
                        type="button"
                        disabled={removingEmail === u.email}
                        onClick={() => void handleRemoveUser(u)}
                        className="shrink-0 min-h-[30px] px-2 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[10.5px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        title={lang === 'bn' ? 'এই অ্যাকাউন্টটি সরান' : 'Remove account'}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{removingEmail === u.email ? '...' : lang === 'bn' ? 'সরান' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {pendingRequests.length > 0 ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                    <Bell className="w-3.5 h-3.5 text-amber-600" />
                    <span>
                      {lang === 'bn'
                        ? `নতুন এক্সেস রিকোয়েস্ট (${pendingRequests.length}টি)`
                        : `Pending Access Requests (${pendingRequests.length})`}
                    </span>
                  </div>
                  {onOpenStaffManage && (
                    <button
                      type="button"
                      onClick={onOpenStaffManage}
                      className="text-[11px] font-bold text-amber-900 underline hover:text-amber-700"
                    >
                      {lang === 'bn' ? 'অনুমোদন / বাতিল করুন →' : 'Approve / Reject →'}
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {pendingRequests.map((req) => {
                    const reqRole =
                      req.role === 'co_owner'
                        ? lang === 'bn'
                          ? 'সহ-মালিক'
                          : 'Co-Owner'
                        : req.role === 'manager'
                        ? lang === 'bn'
                          ? 'ম্যানেজার'
                          : 'Manager'
                        : lang === 'bn'
                        ? 'সেলসম্যান'
                        : 'Salesman';
                    return (
                      <div
                        key={req.id}
                        className="bg-white border border-amber-200 rounded-lg px-2.5 py-2 text-[11px] flex flex-col gap-0.5"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{req.name}</span>
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                            {reqRole}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                            {lang === 'bn'
                              ? `শাখা:${req.branchNumber === 2 ? '২' : '১'}`
                              : `Branch ${req.branchNumber}`}
                          </span>
                        </div>
                        <div className="text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          {req.phone && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {req.phone}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                            <Mail className="w-3 h-3 text-slate-400" />
                            {req.email}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-center">
                {lang === 'bn'
                  ? 'বর্তমানে কোনো নতুন এক্সেস রিকোয়েস্ট পেন্ডিং নেই।'
                  : 'No pending access requests right now.'}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">
              {lang === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button type="submit" disabled={saving} className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
              {saving ? '...' : lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Changes'}
            </button>
          </div>
        </form>
          )}
        </div>
      </div>
    </div>
  );
};
