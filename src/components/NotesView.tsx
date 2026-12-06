import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Circle, Plus, StickyNote, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getStoreEmailLists } from '../data/seedStore';
import { BusinessNote, Language, StoreConfig } from '../types';
import { generateDocId, getTodayISO } from '../i18n';
import { isSystemArchiveNote } from '../utils/customerArchive';
import { PinConfirmModal } from './PinConfirmModal';

interface Props {
  store: StoreConfig;
  notes: BusinessNote[];
  lang: Language;
  onToast: (msg: string) => void;
}

export const NotesView: React.FC<Props> = ({ store, notes, lang, onToast }) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [date, setDate] = useState(getTodayISO(0));
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BusinessNote | null>(null);

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    const id = generateDocId('note');
    const ts = serverTimestamp();
    try {
      await setDoc(doc(db, 'stores', store.id, 'notes', id), {
        ownerUid: store.ownerUid,
        title: title.trim(),
        content: content.trim(),
        date,
        done: false,
        authorizedEmails: getStoreEmailLists(store).authorizedEmails,
        createdAt: ts,
        updatedAt: ts,
      });
      setTitle('');
      setContent('');
      onToast(lang === 'bn' ? 'নোট সংরক্ষণ করা হয়েছে' : 'Note saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/notes/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async (note: BusinessNote) => {
    try {
      await updateDoc(doc(db, 'stores', store.id, 'notes', note.id), {
        done: !note.done,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/notes/${note.id}`);
    }
  };

  const executeDeleteNote = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    try {
      await deleteDoc(doc(db, 'stores', store.id, 'notes', id));
      setDeleteTarget(null);
      onToast(lang === 'bn' ? 'নোট মুছে ফেলা হয়েছে' : 'Note deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/notes/${id}`);
    }
  };

  const sorted = [...notes]
    .filter((n) => !isSystemArchiveNote(n))
    .sort((a, b) => Number(a.done) - Number(b.done) || b.date.localeCompare(a.date));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form onSubmit={handleCreateNote} className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <StickyNote className="w-5 h-5 text-indigo-600" />
          <h3 className="text-sm font-bold text-slate-900">
            {lang === 'bn' ? 'ব্যবসার নোট ও বাজারের ফর্দ' : 'Add Business Note'}
          </h3>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'নোটের শিরোনাম *' : 'Title *'}</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={lang === 'bn' ? 'যেমন: আগামীকাল সকালের বাজারের লিস্ট' : 'e.g. Tomorrow wholesale list'}
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'বিস্তারিত বিবরণ' : 'Details'}</label>
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={lang === 'bn' ? 'পাইকারি মাল, অর্ডার, বা দরকারি কথা লিখে রাখুন...' : 'Write details or checklist...'}
            className="w-full p-3 rounded-xl border border-slate-200 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'তারিখ' : 'Date'}</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'bn' ? 'নোট সেভ করুন' : 'Save Note'}</span>
        </button>
      </form>

      <div className="lg:col-span-7 space-y-3">
        {sorted.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'কোনো ব্যবসার নোট নেই' : 'No business notes yet'}
          </div>
        ) : (
          sorted.map((note) => (
            <div
              key={note.id}
              className={`bg-white border rounded-2xl p-4 flex items-start justify-between gap-3 transition-colors ${
                note.done ? 'border-slate-200 opacity-70' : 'border-indigo-200'
              }`}
            >
              <button onClick={() => toggleDone(note)} className="mt-0.5 text-emerald-600 shrink-0" aria-label="Toggle">
                {note.done ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5 text-slate-400" />}
              </button>
              <div className="flex-1 min-w-0">
                <div className={`text-sm font-bold ${note.done ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                  {note.title}
                </div>
                {note.content && <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap leading-relaxed">{note.content}</p>}
                <div className="text-[11px] text-slate-400 tabular-nums mt-1.5">{note.date}</div>
              </div>
              <button onClick={() => setDeleteTarget(note)} className="text-slate-400 hover:text-red-600 p-1">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>

      <PinConfirmModal
        open={Boolean(deleteTarget)}
        expectedPin={store.ownerPin || '1234'}
        lang={lang}
        title={lang === 'bn' ? 'নোট ডিলিট যাচাই' : 'Delete Note Verification'}
        description={
          deleteTarget
            ? lang === 'bn'
              ? `"${deleteTarget.title}" নোটটি ডিলিট করতে মালিকের পুঁজি ও লাভ পিন কোড দিন।`
              : `Enter Owner PIN to delete note "${deleteTarget.title}".`
            : undefined
        }
        onConfirm={executeDeleteNote}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
