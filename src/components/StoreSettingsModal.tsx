import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Bell, Eye, EyeOff, KeyRound, Mail, Phone, ShieldCheck, Users, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ApprovalRequest, BranchSnapshot, Language, StoreConfig } from '../types';
import { bnToEnDigits } from '../utils/numberInput';
import { extractCoOwnerEmailsFromNotes } from '../utils/customerArchive';

interface Props {
  store: StoreConfig;
  allStores?: StoreConfig[];
  branches?: BranchSnapshot[];
  approvalRequests?: ApprovalRequest[];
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
}

export const StoreSettingsModal: React.FC<Props> = ({
  store,
  allStores = [],
  branches = [],
  approvalRequests = [],
  lang,
  onOpenStaffManage,
  onClose,
  onToast,
}) => {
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

  const ownedBranches = allStores.filter((s) => s.ownerUid === store.ownerUid && s.id !== store.id);

  const { accessUsers, ownerCount, managerCount, salesmanCount, pendingRequests } = useMemo(() => {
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

    const reqByEmail = new Map<string, ApprovalRequest>();
    approvalRequests.forEach((r) => {
      const em = (r.email || '').trim().toLowerCase();
      if (em && (!reqByEmail.has(em) || r.status === 'approved')) {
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
      if (!email) return;
      const fallbackReq = reqByEmail.get(email);
      const cleanName = (name || fallbackReq?.name || '').trim() || email.split('@')[0];
      const cleanPhone = (phone || fallbackReq?.phone || '').trim();
      const existing = map.get(email);
      if (!existing) {
        map.set(email, {
          email,
          name: cleanName,
          phone: cleanPhone,
          role,
          branches: [branchNum],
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
      ).filter((e) => e && e !== primaryEmail);
      coOwners.forEach((em) => upsertUser(em, 'co_owner', brNum));

      const activeStaff = (b.staff || []).filter((s) => s.active !== false);
      activeStaff.forEach((s) => {
        const em = (s.email || '').trim().toLowerCase();
        if (!em || em === primaryEmail) return;
        upsertUser(em, s.role === 'manager' ? 'manager' : 'salesman', brNum, s.name, s.phone);
      });

      (b.store.managerEmails || []).forEach((emRaw) => {
        const em = (emRaw || '').trim().toLowerCase();
        if (!em || em === primaryEmail || coOwners.includes(em)) return;
        upsertUser(em, 'manager', brNum);
      });
      (b.store.salesmanEmails || []).forEach((emRaw) => {
        const em = (emRaw || '').trim().toLowerCase();
        if (!em || em === primaryEmail || coOwners.includes(em)) return;
        upsertUser(em, 'salesman', brNum);
      });
    });

    const sortedUsers = Array.from(map.values()).sort(
      (a, b) => roleRank[b.role] - roleRank[a.role] || a.name.localeCompare(b.name, 'bn')
    );

    return {
      accessUsers: sortedUsers,
      ownerCount: sortedUsers.filter((u) => u.role === 'owner' || u.role === 'co_owner').length,
      managerCount: sortedUsers.filter((u) => u.role === 'manager').length,
      salesmanCount: sortedUsers.filter((u) => u.role === 'salesman').length,
      pendingRequests: approvalRequests.filter((r) => r.status === 'pending'),
    };
  }, [branches, store, approvalRequests, lang]);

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
            {lang === 'bn' ? 'দোকান সেটিংস ও মালিকের পিন' : 'Store Settings & Owner PIN'}
          </h3>
          <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto">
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

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/40">
              {accessUsers.map((u) => {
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
                      </div>
                    </div>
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
      </div>
    </div>
  );
};
