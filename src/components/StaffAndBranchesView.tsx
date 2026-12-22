import React, { useEffect, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Award,
  Bell,
  CheckCircle2,
  Copy,
  Edit2,
  KeyRound,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ApprovalRequest, BranchSnapshot, Language, StaffMember } from '../types';
import { formatMoney, formatPhoneForWA, generateDocId } from '../i18n';
import {
  isDummySeedStaffEmail,
  isDummySeedStaffId,
  manageBranchCoOwner,
  syncBranchAccessLists,
} from '../data/seedStore';
import { extractCoOwnerEmailsFromNotes } from '../utils/customerArchive';
import { PinConfirmModal } from './PinConfirmModal';

interface Props {
  branches: BranchSnapshot[];
  approvalRequests: ApprovalRequest[];
  ownerEmail: string;
  lang: Language;
  isSingleBranchMode?: boolean;
  readOnly?: boolean;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

function generateApprovalCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `MS-${num}`;
}

export const StaffAndBranchesView: React.FC<Props> = ({
  branches,
  approvalRequests,
  ownerEmail,
  lang,
  isSingleBranchMode = false,
  readOnly = false,
  onToast,
}) => {
  const [selectedBranchId, setSelectedBranchId] = useState<string>(branches[0]?.store.id || '');
  const [showModal, setShowModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sRole, setSRole] = useState<'manager' | 'salesman'>('salesman');
  const [saving, setSaving] = useState(false);
  const [syncingAccess, setSyncingAccess] = useState(false);
  const [processingReqId, setProcessingReqId] = useState<string | null>(null);
  const [deleteStaffTarget, setDeleteStaffTarget] = useState<StaffMember | null>(null);

  // Co-Owner / Partner Live Multi-Owner Sync state
  const [coOwnerEmailInput, setCoOwnerEmailInput] = useState('');
  const [coOwnerScope, setCoOwnerScope] = useState<'all' | string>('all');
  const [savingCoOwner, setSavingCoOwner] = useState(false);
  const [removeCoOwnerTarget, setRemoveCoOwnerTarget] = useState<{ storeId: string; email: string } | null>(null);

  const allBranches = branches.filter(
    (b) => (b.store.branchNumber === 1 || b.store.branchNumber === 2) && !b.store.id.startsWith('branch_3_')
  );
  const branchesKey = allBranches.map((b) => b.store.id).join('|');

  useEffect(() => {
    if (allBranches.length === 0) return;
    if (allBranches.length === 1 || !allBranches.some((b) => b.store.id === selectedBranchId)) {
      setSelectedBranchId(allBranches[0].store.id);
    }
    if (isSingleBranchMode && allBranches[0]) {
      setCoOwnerScope(allBranches[0].store.id);
    } else if (!isSingleBranchMode) {
      setCoOwnerScope('all');
    }
  }, [branchesKey, isSingleBranchMode]);

  const activeBranch = allBranches.find((b) => b.store.id === selectedBranchId) || allBranches[0];
  const getRealStaff = (b: BranchSnapshot) =>
    (b.staff || []).filter((s) => !isDummySeedStaffId(s.id) && !isDummySeedStaffEmail(s.email));
  const allManagers = allBranches.flatMap((b) =>
    getRealStaff(b)
      .filter((s) => s.role === 'manager')
      .map((s) => ({ ...s, branchName: b.store.name }))
  );
  const allSalesmen = allBranches.flatMap((b) =>
    getRealStaff(b)
      .filter((s) => s.role === 'salesman')
      .map((s) => ({ ...s, branchName: b.store.name }))
  );

  const getBranchCoOwners = (b: BranchSnapshot) => {
    const merged = new Set<string>([
      ...(b.store.coOwnerEmails || []).map((e) => e.trim().toLowerCase()),
      ...extractCoOwnerEmailsFromNotes(b.notes || []),
    ]);
    merged.delete((b.store.ownerEmail || '').trim().toLowerCase());
    return Array.from(merged).filter(Boolean);
  };

  const pendingRequests = approvalRequests.filter((r) => r.status === 'pending');
  const approvedRequests = approvalRequests.filter((r) => r.status === 'approved');

  const salesmanStats = new Map<string, { name: string; branchName: string; count: number; total: number }>();
  allBranches.forEach((b) => {
    b.sales.forEach((sale) => {
      const key = (sale.salesmanEmail || sale.salesmanName || 'direct').toLowerCase();
      const prev = salesmanStats.get(key);
      if (prev) {
        prev.count += 1;
        prev.total += sale.total;
      } else {
        salesmanStats.set(key, {
          name: sale.salesmanName || (lang === 'bn' ? 'মালিক (কাউন্টার)' : 'Owner'),
          branchName: b.store.name,
          count: 1,
          total: sale.total,
        });
      }
    });
  });

  const handleApproveRequest = async (req: ApprovalRequest) => {
    if (processingReqId) return;
    const targetBranch =
      allBranches.find((b) => b.store.branchNumber === req.branchNumber) || allBranches[0];
    if (!targetBranch) return;

    setProcessingReqId(req.id);
    const ts = serverTimestamp();
    const code = generateApprovalCode();
    const cleanEmail = req.email.trim().toLowerCase();

    try {
      if (req.role === 'co_owner') {
        // Co-Owners share all owner branches live
        for (const br of allBranches) {
          await manageBranchCoOwner({
            store: br.store,
            staffList: br.staff,
            currentCoOwners: getBranchCoOwners(br),
            targetEmail: cleanEmail,
            action: 'add',
          });
        }
      } else {
        const staffId = req.uid;
        const staffRole: 'manager' | 'salesman' = req.role === 'manager' ? 'manager' : 'salesman';
        const newStaffMember: StaffMember = {
          id: staffId,
          ownerUid: targetBranch.store.ownerUid,
          storeId: targetBranch.store.id,
          name: req.name,
          phone: req.phone,
          email: cleanEmail,
          role: staffRole,
          active: true,
          authorizedEmails: targetBranch.store.authorizedEmails,
        };

        const existingStaff = targetBranch.staff.find(
          (s) => s.id === staffId || s.email.toLowerCase() === cleanEmail
        );
        const nextList = existingStaff
          ? targetBranch.staff.map((s) => (s.id === existingStaff.id ? { ...newStaffMember, id: existingStaff.id } : s))
          : [...targetBranch.staff, newStaffMember];

        const actualStaffId = existingStaff ? existingStaff.id : staffId;
        const staffRef = doc(db, 'stores', targetBranch.store.id, 'staff', actualStaffId);
        if (existingStaff) {
          await updateDoc(staffRef, {
            name: req.name,
            phone: req.phone,
            email: cleanEmail,
            role: staffRole,
            active: true,
            updatedAt: ts,
          });
        } else {
          await setDoc(staffRef, {
            ownerUid: targetBranch.store.ownerUid,
            storeId: targetBranch.store.id,
            name: req.name,
            phone: req.phone,
            email: cleanEmail,
            role: staffRole,
            active: true,
            authorizedEmails: targetBranch.store.authorizedEmails,
            createdAt: ts,
            updatedAt: ts,
          });
        }

        await syncBranchAccessLists(
          targetBranch.store.id,
          targetBranch.store.ownerUid,
          targetBranch.store.ownerEmail || ownerEmail,
          nextList,
          getBranchCoOwners(targetBranch)
        );
      }

      await updateDoc(doc(db, 'approvalRequests', req.id), {
        status: 'approved',
        approvalCode: code,
        ownerUid: targetBranch.store.ownerUid,
        storeId: targetBranch.store.id,
        branchNumber: targetBranch.store.branchNumber,
        updatedAt: ts,
      });

      onToast(
        lang === 'bn'
          ? `অনুমোদিত হয়েছে! লগইন কোড: ${code}`
          : `Approved! Login Code: ${code}`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `approvalRequests/${req.id}`);
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleAddCoOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCoOwner || allBranches.length === 0) return;
    const cleanEmail = coOwnerEmailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onToast(lang === 'bn' ? 'সঠিক Gmail আইডি লিখুন' : 'Enter a valid Gmail ID', 'warning');
      return;
    }
    const targetBranches =
      coOwnerScope === 'all'
        ? allBranches
        : allBranches.filter((b) => b.store.id === coOwnerScope);
    if (targetBranches.length === 0) return;

    if (targetBranches.some((b) => (b.store.ownerEmail || '').trim().toLowerCase() === cleanEmail)) {
      onToast(
        lang === 'bn' ? 'এই Gmail টি আগেই প্রধান মালিক হিসেবে যুক্ত আছে' : 'This Gmail is already the Primary Owner',
        'warning'
      );
      return;
    }

    setSavingCoOwner(true);
    let legacyFallback = false;
    try {
      for (const b of targetBranches) {
        const res = await manageBranchCoOwner({
          store: b.store,
          staffList: b.staff,
          currentCoOwners: getBranchCoOwners(b),
          targetEmail: cleanEmail,
          action: 'add',
        });
        if (res.usedLegacyFallback) legacyFallback = true;
      }
      setCoOwnerEmailInput('');
      onToast(
        legacyFallback
          ? lang === 'bn'
            ? `${cleanEmail} লাইভ সহ-মালিক হিসেবে যুক্ত হয়েছে! (ক্রয়, বিক্রয়, স্টক, বাকি ও ক্যাশবক্স সাথে সাথেই লাইভ চলবে)`
            : `${cleanEmail} linked for Live Store Sync!`
          : lang === 'bn'
          ? `${cleanEmail} লাইভ সহ-মালিক হিসেবে সব শাখায় যুক্ত হয়েছে!`
          : `${cleanEmail} added as Live Co-Owner!`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'stores/addCoOwner');
    } finally {
      setSavingCoOwner(false);
    }
  };

  const executeRemoveCoOwner = async () => {
    if (!removeCoOwnerTarget) return;
    const branch = allBranches.find((b) => b.store.id === removeCoOwnerTarget.storeId);
    if (!branch) {
      setRemoveCoOwnerTarget(null);
      return;
    }
    try {
      await manageBranchCoOwner({
        store: branch.store,
        staffList: branch.staff,
        currentCoOwners: getBranchCoOwners(branch),
        targetEmail: removeCoOwnerTarget.email,
        action: 'remove',
      });
      setRemoveCoOwnerTarget(null);
      onToast(lang === 'bn' ? 'সহ-মালিক অ্যাক্সেস সরানো হয়েছে' : 'Co-Owner access removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${branch.store.id}/removeCoOwner`);
    }
  };

  const handleRejectRequest = async (req: ApprovalRequest) => {
    if (processingReqId) return;
    setProcessingReqId(req.id);
    try {
      await updateDoc(doc(db, 'approvalRequests', req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      onToast(lang === 'bn' ? 'আবেদন বাতিল করা হয়েছে' : 'Request rejected', 'warning');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `approvalRequests/${req.id}`);
    } finally {
      setProcessingReqId(null);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      onToast(lang === 'bn' ? `কোড কপি হয়েছে: ${code}` : `Code copied: ${code}`);
    } catch {
      onToast(code);
    }
  };

  const openAddModal = (role: 'manager' | 'salesman') => {
    setEditingStaff(null);
    setSName('');
    setSPhone('');
    setSEmail('');
    setSRole(role);
    setShowModal(true);
  };

  const openEditModal = (staff: StaffMember) => {
    setEditingStaff(staff);
    setSName(staff.name);
    setSPhone(staff.phone);
    setSEmail(staff.email);
    setSRole(staff.role);
    setShowModal(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranch || saving) return;
    const cleanEmail = sEmail.trim().toLowerCase();
    if (!cleanEmail.includes('@')) {
      onToast(lang === 'bn' ? 'সঠিক Gmail ঠিকানা দিন' : 'Enter a valid email address', 'warning');
      return;
    }

    setSaving(true);
    const ts = serverTimestamp();
    const staffId = editingStaff ? editingStaff.id : generateDocId(sRole === 'manager' ? 'mgr' : 'sm');

    const newStaffDoc: StaffMember = {
      id: staffId,
      ownerUid: activeBranch.store.ownerUid,
      storeId: activeBranch.store.id,
      name: sName.trim(),
      phone: sPhone.trim(),
      email: cleanEmail,
      role: sRole,
      active: true,
      authorizedEmails: activeBranch.store.authorizedEmails,
    };

    const nextList = editingStaff
      ? activeBranch.staff.map((s) => (s.id === staffId ? newStaffDoc : s))
      : [...activeBranch.staff, newStaffDoc];

    try {
      const staffRef = doc(db, 'stores', activeBranch.store.id, 'staff', staffId);
      if (editingStaff) {
        await updateDoc(staffRef, {
          name: newStaffDoc.name,
          phone: newStaffDoc.phone,
          email: newStaffDoc.email,
          role: newStaffDoc.role,
          active: true,
          updatedAt: ts,
        });
      } else {
        await setDoc(staffRef, {
          ownerUid: newStaffDoc.ownerUid,
          storeId: newStaffDoc.storeId,
          name: newStaffDoc.name,
          phone: newStaffDoc.phone,
          email: newStaffDoc.email,
          role: newStaffDoc.role,
          active: true,
          authorizedEmails: activeBranch.store.authorizedEmails,
          createdAt: ts,
          updatedAt: ts,
        });
      }

      await syncBranchAccessLists(
        activeBranch.store.id,
        activeBranch.store.ownerUid,
        activeBranch.store.ownerEmail || ownerEmail,
        nextList,
        getBranchCoOwners(activeBranch)
      );
      setShowModal(false);
      onToast(lang === 'bn' ? 'স্টাফ তথ্য ও পারমিশন সিঙ্ক হয়েছে!' : 'Staff saved & permissions synced!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${activeBranch.store.id}/staff/${staffId}`);
    } finally {
      setSaving(false);
    }
  };

  const executeDeleteStaff = async () => {
    if (!activeBranch || !deleteStaffTarget) return;
    const staff = deleteStaffTarget;
    try {
      await deleteDoc(doc(db, 'stores', activeBranch.store.id, 'staff', staff.id));
      const nextList = activeBranch.staff.filter((s) => s.id !== staff.id);
      await syncBranchAccessLists(
        activeBranch.store.id,
        activeBranch.store.ownerUid,
        activeBranch.store.ownerEmail || ownerEmail,
        nextList,
        getBranchCoOwners(activeBranch)
      );
      setDeleteStaffTarget(null);
      onToast(lang === 'bn' ? 'স্টাফ তালিকা থেকে সরানো হয়েছে' : 'Staff removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${activeBranch.store.id}/staff/${staff.id}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Scope Context Header Banner */}
      <div className="bg-gradient-to-r from-[#14323A] via-[#184453] to-[#1e5365] text-white rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold leading-snug">
            {isSingleBranchMode && activeBranch
              ? lang === 'bn'
                ? `শাখা:${activeBranch.store.branchNumber === 1 ? '১' : '২'} — দায়িত্বপ্রাপ্ত ব্যক্তিবর্গ ও টিম`
                : `Branch ${activeBranch.store.branchNumber} — Responsible Team`
              : lang === 'bn'
              ? 'সকল দোকান (শাখা:১ ও শাখা:২) — সমন্বিত মালিক ও স্টাফ তালিকা'
              : 'All Stores (Branch 1 & Branch 2) — Combined Team'}
          </h2>
          <p className="text-xs text-teal-100 mt-0.5">
            {isSingleBranchMode && activeBranch
              ? lang === 'bn'
                ? `${activeBranch.store.name} · শুধুমাত্র এই শাখার মালিক, ম্যানেজার, সেলসম্যান ও বিক্রয় হিসাব`
                : `${activeBranch.store.nameEn || activeBranch.store.name} · Strictly scoped to this branch`
              : lang === 'bn'
              ? 'শাখা:১ ও শাখা:২ — দুই শাখার সকল মালিক, ম্যানেজার, সেলসম্যান ও অ্যাপ্রুভাল একসাথে'
              : 'Combined owners, managers, salesmen & approvals across Branch 1 and Branch 2'}
          </p>
        </div>
        {!readOnly && allBranches.length > 0 && (
          <button
            type="button"
            disabled={syncingAccess}
            onClick={async () => {
              if (syncingAccess) return;
              setSyncingAccess(true);
              try {
                for (const br of allBranches) {
                  await syncBranchAccessLists(
                    br.store.id,
                    br.store.ownerUid,
                    br.store.ownerEmail || ownerEmail,
                    br.staff,
                    getBranchCoOwners(br)
                  );
                }
                onToast(
                  lang === 'bn'
                    ? 'সব শাখার কাস্টমার, বাকি ও বিক্রয়ের লাইভ এক্সেস সিঙ্ক সম্পন্ন হয়েছে!'
                    : 'Live access synced across all branch records!'
                );
              } catch (err) {
                handleFirestoreError(err, OperationType.UPDATE, 'stores/manualSyncAccess');
              } finally {
                setSyncingAccess(false);
              }
            }}
            className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition-colors disabled:opacity-60"
          >
            {syncingAccess
              ? lang === 'bn'
                ? 'সিঙ্ক হচ্ছে...'
                : 'Syncing...'
              : lang === 'bn'
              ? 'সব ডেটা এক্সেস সিঙ্ক করুন'
              : 'Sync Live Access'}
          </button>
        )}
      </div>

      {/* Live Multi-Owner / Co-Owner Sync Panel */}
      <div className="bg-white border-2 border-emerald-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-emerald-200 bg-gradient-to-r from-emerald-50 via-teal-50 to-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <h3 className="text-base font-extrabold text-emerald-950">
                {readOnly
                  ? lang === 'bn'
                    ? 'এই শাখার মালিক ও সহ-মালিক'
                    : 'Branch Owners & Co-Owners'
                  : lang === 'bn'
                  ? 'সহ-মালিক / পার্টনার মালিক (লাইভ সিঙ্ক)'
                  : 'Co-Owners / Live Multi-Owner Sync'}
              </h3>
              <p className="text-xs text-slate-600">
                {readOnly
                  ? lang === 'bn'
                    ? 'এই শাখার দায়িত্বপ্রাপ্ত মালিক ও পার্টনার মালিকদের তালিকা'
                    : 'Responsible Owners and Co-Owners for this branch'
                  : lang === 'bn'
                  ? 'দোকানের ২য় মালিকের Gmail আইডি এখানে যুক্ত করলে, দুজনেই আলাদা অ্যাকাউন্ট থেকে একসাথে লাইভ ক্রয়, বিক্রয়, স্টক, বাকি ও ক্যাশবক্সের হিসাব দেখতে ও এন্ট্রি করতে পারবেন।'
                  : 'Link another Owner Gmail ID so multiple owners see live purchases, sales, stock & customer dues in real time.'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {!readOnly && (
            <form onSubmit={handleAddCoOwner} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <input
                type="email"
                required
                value={coOwnerEmailInput}
                onChange={(e) => setCoOwnerEmailInput(e.target.value)}
                placeholder={lang === 'bn' ? '২য় মালিকের Gmail লিখুন (যেমন: partner@gmail.com)' : 'partner@gmail.com'}
                className="md:col-span-6 min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
              <select
                value={coOwnerScope}
                onChange={(e) => setCoOwnerScope(e.target.value)}
                className="md:col-span-3 min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 bg-white"
              >
                {!isSingleBranchMode && (
                  <option value="all">{lang === 'bn' ? 'সকল শাখায় (লাইভ)' : 'All Branches (Live)'}</option>
                )}
                {allBranches.map((b) => (
                  <option key={b.store.id} value={b.store.id}>
                    {lang === 'bn'
                      ? `শাখা:${b.store.branchNumber === 1 ? '১' : '২'}`
                      : `Branch ${b.store.branchNumber}`}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={savingCoOwner}
                className="md:col-span-3 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{savingCoOwner ? '...' : lang === 'bn' ? 'সহ-মালিক যুক্ত করুন' : 'Add Co-Owner'}</span>
              </button>
            </form>
          )}

          {/* Linked Owners & Co-Owners per branch */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {allBranches.map((b) => {
              const coList = getBranchCoOwners(b);
              return (
                <div key={b.store.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 truncate">
                      {lang === 'bn' ? `শাখা ${b.store.branchNumber}: ${b.store.name}` : b.store.nameEn || b.store.name}
                    </span>
                    <span className="text-[11px] font-bold text-emerald-700 shrink-0">
                      {1 + coList.length} {lang === 'bn' ? 'জন মালিক লাইভ' : 'Owners Live'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                    <span className="font-mono truncate">{b.store.ownerEmail}</span>
                    <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                      {lang === 'bn' ? 'প্রধান মালিক' : 'Primary'}
                    </span>
                  </div>
                  {coList.map((ce) => (
                    <div key={ce} className="text-xs text-slate-800 flex items-center justify-between gap-2 bg-emerald-50/70 px-2.5 py-1.5 rounded-lg border border-emerald-200">
                      <span className="font-mono truncate">{ce}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-bold text-emerald-800">
                          {lang === 'bn' ? 'সহ-মালিক' : 'Co-Owner'}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setRemoveCoOwnerTarget({ storeId: b.store.id, email: ce })}
                            className="p-1 rounded hover:bg-red-100 text-red-600"
                            title={lang === 'bn' ? 'অ্যাক্সেস সরান' : 'Remove'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {coList.length === 0 && (
                    <div className="text-[11px] text-slate-500">
                      {lang === 'bn' ? 'এখনো কোনো সহ-মালিক যুক্ত হয়নি' : 'No co-owner linked yet'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Pending Admin Approval Notifications (Owners Only) */}
      {!readOnly && (
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-amber-50/60">
          <div className="flex items-center gap-2">
            <Bell className={`w-5 h-5 ${pendingRequests.length > 0 ? 'text-amber-600' : 'text-slate-500'}`} />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {lang === 'bn'
                  ? `অ্যাডমিন অ্যাপ্রুভাল ও লগইন কোড নোটিফিকেশন (${pendingRequests.length}টি নতুন)`
                  : `Admin Approvals & Login Codes (${pendingRequests.length} Pending)`}
              </h3>
              <p className="text-xs text-slate-600">
                {lang === 'bn'
                  ? 'ম্যানেজার বা সেলসম্যান রেজিস্টার করলে এখানে নোটিফিকেশন আসবে। অ্যাপ্রুভ করলে অটো কোড তৈরি হবে।'
                  : 'Approve pending Manager or Salesman registrations to generate their login verification code.'}
              </p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {pendingRequests.length === 0 && approvedRequests.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {lang === 'bn'
                ? 'এই মুহূর্তে কোনো পেন্ডিং অ্যাপ্রুভাল আবেদন নেই।'
                : 'No pending or issued staff approval requests yet.'}
            </div>
          ) : (
            <>
              {pendingRequests.map((req) => (
                <div key={req.id} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50/30">
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                      <span>{req.name}</span>
                      <span className="text-xs font-semibold text-amber-800">
                        ·{' '}
                        {req.role === 'co_owner'
                          ? lang === 'bn'
                            ? 'সহ-মালিক (পার্টনার)'
                            : 'Co-Owner'
                          : req.role === 'manager'
                          ? lang === 'bn'
                            ? 'ম্যানেজার'
                            : 'Manager'
                          : lang === 'bn'
                          ? 'সেলসম্যান'
                          : 'Salesman'}
                      </span>
                      <span className="text-xs text-slate-500">
                        · {lang === 'bn' ? `শাখা ${req.branchNumber}` : `Branch ${req.branchNumber}`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      {req.phone} · <span className="font-mono">{req.email}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleApproveRequest(req)}
                      disabled={processingReqId === req.id}
                      className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{lang === 'bn' ? 'অ্যাপ্রুভ ও কোড দিন' : 'Approve & Issue Code'}</span>
                    </button>
                    <button
                      onClick={() => handleRejectRequest(req)}
                      disabled={processingReqId === req.id}
                      className="min-h-[38px] px-3 rounded-xl border border-red-200 hover:bg-red-50 text-red-600 text-xs font-semibold flex items-center gap-1"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>{lang === 'bn' ? 'বাতিল' : 'Reject'}</span>
                    </button>
                  </div>
                </div>
              ))}

              {approvedRequests.map((req) => {
                const waNum = formatPhoneForWA(req.phone);
                const waMsg = encodeURIComponent(
                  `মা-বাবার দোয়া জেনারেল স্টোর — আপনার ${req.role === 'manager' ? 'ম্যানেজার' : 'সেলসম্যান'} (শাখা ${req.branchNumber}) একাউন্ট অনুমোদিত হয়েছে। লগইন ইউজার আইডি: ${req.email} | অ্যাপ্রুভাল কোড: ${req.approvalCode}`
                );
                return (
                  <div key={req.id} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                        <span>{req.name}</span>
                        <span className="text-xs font-semibold text-emerald-700">
                          ·{' '}
                          {req.role === 'co_owner'
                            ? lang === 'bn'
                              ? 'সহ-মালিক'
                              : 'Co-Owner'
                            : req.role === 'manager'
                            ? lang === 'bn'
                              ? 'ম্যানেজার'
                              : 'Manager'
                            : lang === 'bn'
                            ? 'সেলসম্যান'
                            : 'Salesman'}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {lang === 'bn' ? `শাখা ${req.branchNumber}` : `Branch ${req.branchNumber}`}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {req.phone} · <span className="font-mono">{req.email}</span> ·{' '}
                        <span className={req.codeVerified ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {req.codeVerified
                            ? lang === 'bn'
                              ? 'কোড ভেরিফায়েড'
                              : 'Verified'
                            : lang === 'bn'
                            ? 'লগইনের অপেক্ষায়'
                            : 'Awaiting first login'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{req.approvalCode}</span>
                      </div>
                      <button
                        onClick={() => copyCode(req.approvalCode)}
                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                      </button>
                      {waNum && (
                        <a
                          href={`https://wa.me/${waNum}?text=${waMsg}`}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[34px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
      )}

      {/* Team Summary KPIs */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">
            {isSingleBranchMode
              ? lang === 'bn'
                ? 'নির্বাচিত শাখা'
                : 'Active Branch'
              : lang === 'bn'
              ? 'সক্রিয় দোকান (শাখা)'
              : 'Active Branches'}
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{allBranches.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট ম্যানেজার' : 'Managers'}</div>
          <div className="mt-1 text-2xl font-bold text-indigo-700 tabular-nums">{allManagers.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'মোট সেলসম্যান' : 'Salesmen'}</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{allSalesmen.length}</div>
        </div>
      </div>

      {/* Role Access Guide (Owners Only) */}
      {!readOnly && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 text-xs text-indigo-950 space-y-1.5">
          <div className="font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-indigo-700" />
            <span>{lang === 'bn' ? 'স্টাফ লগইন ও অ্যাক্সেস নিয়ম' : 'Role-Based Access Rules'}</span>
          </div>
          <p className="leading-relaxed">
            {lang === 'bn'
              ? 'ম্যানেজার ও সেলসম্যানরা রেজিস্টার করলে উপরে আপনার কাছে নোটিফিকেশন আসবে—অ্যাপ্রুভ করলে তৈরি হওয়া কোড দিয়ে তারা লগইন করতে পারবেন। অথবা আপনি নিচ থেকেও সরাসরি তাদের ইমেইল যোগ/সম্পাদনা করতে পারবেন।'
              : 'When Managers or Salesmen register, approve them above to issue their login code, or add/edit their branch email directly below.'}
          </p>
        </div>
      )}

      {/* Branch Tabs & Staff Roster */}
      {activeBranch && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {allBranches.map((b) => (
                <button
                  key={b.store.id}
                  onClick={() => setSelectedBranchId(b.store.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                    activeBranch.store.id === b.store.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang === 'bn'
                    ? `শাখা:${b.store.branchNumber === 1 ? '১' : '২'}`
                    : `Branch ${b.store.branchNumber}`}
                </button>
              ))}
            </div>

            {!readOnly && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openAddModal('manager')}
                  className="min-h-[38px] px-3 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ম্যানেজার যোগ' : 'Add Manager'}</span>
                </button>
                <button
                  onClick={() => openAddModal('salesman')}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'সেলসম্যান যোগ' : 'Add Salesman'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {getRealStaff(activeBranch).length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {lang === 'bn' ? 'এই শাখায় এখনো কোনো স্টাফ যোগ করা হয়নি' : 'No staff assigned to this branch yet'}
              </div>
            ) : (
              getRealStaff(activeBranch)
                .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'manager' ? -1 : 1))
                .map((st) => (
                  <div key={st.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <UserCheck className={`w-4 h-4 shrink-0 ${st.role === 'manager' ? 'text-indigo-600' : 'text-emerald-600'}`} />
                        <span className="text-sm font-bold text-slate-900">{st.name}</span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                            st.role === 'manager' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {st.role === 'manager' ? (lang === 'bn' ? 'ম্যানেজার' : 'Manager') : lang === 'bn' ? 'সেলসম্যান' : 'Salesman'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5 pl-6">
                        {st.phone} · <span className="font-mono text-slate-700">{st.email}</span>
                      </div>
                    </div>
                    {!readOnly && (
                      <div className="flex items-center gap-1.5 pl-6 sm:pl-0">
                        <button
                          onClick={() => openEditModal(st)}
                          className="min-h-[34px] px-3 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'সম্পাদনা / ইমেইল' : 'Edit Email'}</span>
                        </button>
                        <button
                          onClick={() => setDeleteStaffTarget(st)}
                          className="min-h-[34px] p-2 rounded-lg hover:bg-red-50 text-red-600"
                          aria-label="Remove"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {/* Salesman Performance Summary */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <Award className="w-4 h-4 text-amber-600" />
          <h3 className="text-sm font-bold text-slate-900">
            {lang === 'bn' ? 'সেলসম্যান-ভিত্তিক বিক্রয় হিসাব' : 'Sales Performance by Staff'}
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {salesmanStats.size === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {lang === 'bn' ? 'এখনো কোনো বিক্রয় রেকর্ড নেই' : 'No sales recorded yet'}
            </div>
          ) : (
            Array.from(salesmanStats.values())
              .sort((a, b) => b.total - a.total)
              .map((row, idx) => (
                <div key={idx} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      <span>{row.name}</span>
                    </div>
                    <div className="text-slate-500 pl-5">{row.branchName} · {row.count} {lang === 'bn' ? 'টি ভাউচার' : 'vouchers'}</div>
                  </div>
                  <div className="text-sm font-bold text-emerald-700 tabular-nums">{formatMoney(row.total)}</div>
                </div>
              ))
          )}
        </div>
      </div>

      {/* Add / Edit Staff Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingStaff
                  ? lang === 'bn'
                    ? 'স্টাফের তথ্য ও ইমেইল পরিবর্তন'
                    : 'Edit Staff & Email'
                  : lang === 'bn'
                  ? 'নতুন স্টাফ যোগ করুন'
                  : 'Add Staff Member'}
              </h3>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleSaveStaff} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSRole('manager')}
                  className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                    sRole === 'manager' ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  {lang === 'bn' ? 'ম্যানেজার' : 'Manager'}
                </button>
                <button
                  type="button"
                  onClick={() => setSRole('salesman')}
                  className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                    sRole === 'salesman' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  {lang === 'bn' ? 'সেলসম্যান' : 'Salesman'}
                </button>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'নাম *' : 'Name *'}</label>
                <input type="text" required value={sName} onChange={(e) => setSName(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মোবাইল *' : 'Phone *'}</label>
                <input type="tel" required value={sPhone} onChange={(e) => setSPhone(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'লগইন ইমেইল (Gmail) *' : 'Login Email *'}</label>
                <input
                  type="email"
                  required
                  value={sEmail}
                  onChange={(e) => setSEmail(e.target.value)}
                  placeholder="staff@gmail.com"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowModal(false)} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
                <button type="submit" disabled={saving} className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                  {saving ? '...' : lang === 'bn' ? 'সংরক্ষণ ও সিঙ্ক' : 'Save & Sync'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PinConfirmModal
        open={Boolean(deleteStaffTarget)}
        expectedPin={activeBranch?.store.ownerPin || ''}
        lang={lang}
        title={lang === 'bn' ? 'স্টাফ ডিলিট যাচাই' : 'Delete Staff Verification'}
        description={
          deleteStaffTarget
            ? lang === 'bn'
              ? `"${deleteStaffTarget.name}" (${deleteStaffTarget.email}) স্টাফকে মুছতে মালিকের পুঁজি ও লাভ পিন কোড দিন।`
              : `Enter Owner PIN to remove "${deleteStaffTarget.name}".`
            : undefined
        }
        onConfirm={executeDeleteStaff}
        onCancel={() => setDeleteStaffTarget(null)}
      />

      <PinConfirmModal
        open={Boolean(removeCoOwnerTarget)}
        expectedPin={activeBranch?.store.ownerPin || ''}
        lang={lang}
        title={lang === 'bn' ? 'সহ-মালিক সরানো যাচাই' : 'Remove Co-Owner Verification'}
        description={
          removeCoOwnerTarget
            ? lang === 'bn'
              ? `${removeCoOwnerTarget.email}-এর সহ-মালিক অ্যাক্সেস সরাতে মালিকের পিন দিন।`
              : `Enter Owner PIN to remove Co-Owner access for ${removeCoOwnerTarget.email}.`
            : undefined
        }
        onConfirm={executeRemoveCoOwner}
        onCancel={() => setRemoveCoOwnerTarget(null)}
      />
    </div>
  );
};
