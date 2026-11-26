import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Award, Edit2, Globe, Plus, ShieldCheck, Trash2, UserCheck, Users } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { BranchSnapshot, Language, StaffMember } from '../types';
import { formatMoney, generateDocId } from '../i18n';
import { syncBranchAccessLists } from '../data/seedStore';
import { PWAInstallButton } from './PWAInstallBanner';

interface Props {
  branches: BranchSnapshot[];
  ownerEmail: string;
  lang: Language;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const StaffAndBranchesView: React.FC<Props> = ({ branches, ownerEmail, lang, onToast }) => {
  const [selectedBranchId, setSelectedBranchId] = useState<string>(branches[0]?.store.id || '');
  const [showModal, setShowModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sRole, setSRole] = useState<'manager' | 'salesman'>('salesman');
  const [saving, setSaving] = useState(false);

  const activeBranch = branches.find((b) => b.store.id === selectedBranchId) || branches[0];
  const allManagers = branches.flatMap((b) =>
    b.staff.filter((s) => s.role === 'manager').map((s) => ({ ...s, branchName: b.store.name }))
  );
  const allSalesmen = branches.flatMap((b) =>
    b.staff.filter((s) => s.role === 'salesman').map((s) => ({ ...s, branchName: b.store.name }))
  );

  // Calculate Salesman-wise Sales Performance
  const salesmanStats = new Map<string, { name: string; branchName: string; count: number; total: number }>();
  branches.forEach((b) => {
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

      await syncBranchAccessLists(activeBranch.store.id, activeBranch.store.ownerUid, ownerEmail, nextList);
      setShowModal(false);
      onToast(lang === 'bn' ? 'স্টাফ তথ্য ও পারমিশন সিঙ্ক হয়েছে!' : 'Staff saved & permissions synced!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${activeBranch.store.id}/staff/${staffId}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStaff = async (staff: StaffMember) => {
    if (!activeBranch) return;
    try {
      await deleteDoc(doc(db, 'stores', activeBranch.store.id, 'staff', staff.id));
      const nextList = activeBranch.staff.filter((s) => s.id !== staff.id);
      await syncBranchAccessLists(activeBranch.store.id, activeBranch.store.ownerUid, ownerEmail, nextList);
      onToast(lang === 'bn' ? 'স্টাফ তালিকা থেকে সরানো হয়েছে' : 'Staff removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${activeBranch.store.id}/staff/${staff.id}`);
    }
  };

  const liveUrl = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-6">
      {/* Live Web App & PWA Installation Card */}
      <div className="bg-gradient-to-r from-emerald-700 to-teal-700 text-white rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-emerald-100 flex items-center gap-1.5">
            <Globe className="w-4 h-4" />
            <span>{lang === 'bn' ? 'লাইভ ওয়েব অ্যাপ (PWA + Firebase Web App)' : 'Live Web App & PWA'}</span>
          </div>
          <div className="text-base font-bold">
            {lang === 'bn'
              ? 'যেকোনো ফোন বা কম্পিউটার থেকে সরাসরি লাইভ ব্যবহার ও ইনস্টল করুন'
              : 'Live Cloud App — Installable on Android, iOS & Desktop'}
          </div>
          <div className="text-xs text-emerald-50 font-mono break-all">
            Live URL: {liveUrl}
          </div>
        </div>
        <div className="shrink-0 flex flex-col sm:flex-row gap-2">
          <PWAInstallButton lang={lang} compact />
        </div>
      </div>

      {/* Team Summary KPIs */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs text-slate-500">{lang === 'bn' ? 'সক্রিয় দোকান (শাখা)' : 'Active Branches'}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{branches.length} / 3</div>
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

      {/* Role Access Guide */}
      <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 text-xs text-indigo-950 space-y-1.5">
        <div className="font-bold flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-indigo-700" />
          <span>{lang === 'bn' ? 'স্টাফ লগইন ও অ্যাক্সেস নিয়ম' : 'Role-Based Access Rules'}</span>
        </div>
        <p className="leading-relaxed">
          {lang === 'bn'
            ? 'ম্যানেজার ও সেলসম্যানদের আসল Gmail ঠিকানা নিচে "সম্পাদনা" করে দিন। তারা নিজেদের ফোনে এই লাইভ লিংকে Google দিয়ে লগইন করলে স্বয়ংক্রিয়ভাবে শুধুমাত্র তাদের নির্ধারিত শাখায় প্রবেশ করতে পারবে। সেলসম্যানরা ক্রয় মূল্য বা মালিকের লাভ-পুঁজি দেখতে পারবে না।'
            : 'Update each Manager and Salesman with their real Google email below. When they sign in with Google on their phone, they automatically access ONLY their assigned branch with role-appropriate permissions.'}
        </p>
      </div>

      {/* Branch Tabs & Staff Roster */}
      {activeBranch && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {branches.map((b) => (
                <button
                  key={b.store.id}
                  onClick={() => setSelectedBranchId(b.store.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                    activeBranch.store.id === b.store.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang === 'bn' ? `শাখা ${b.store.branchNumber}: ${b.store.name.split('—')[1] || b.store.name}` : b.store.nameEn || b.store.name}
                </button>
              ))}
            </div>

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
          </div>

          <div className="divide-y divide-slate-100">
            {activeBranch.staff.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {lang === 'bn' ? 'এই শাখায় এখনো কোনো স্টাফ যোগ করা হয়নি' : 'No staff assigned to this branch yet'}
              </div>
            ) : (
              [...activeBranch.staff]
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
                    <div className="flex items-center gap-1.5 pl-6 sm:pl-0">
                      <button
                        onClick={() => openEditModal(st)}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'সম্পাদনা / Gmail' : 'Edit Gmail'}</span>
                      </button>
                      <button
                        onClick={() => handleDeleteStaff(st)}
                        className="min-h-[34px] p-2 rounded-lg hover:bg-red-50 text-red-600"
                        aria-label="Remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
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
                    ? 'স্টাফের তথ্য ও Gmail পরিবর্তন'
                    : 'Edit Staff & Gmail'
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'Google লগইন ইমেইল (Gmail) *' : 'Google Login Email *'}</label>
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
    </div>
  );
};
