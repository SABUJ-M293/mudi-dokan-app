import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Edit2, Plus, Search, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Language, Product, StoreConfig, UserRole } from '../types';
import { CATEGORIES, UNITS, formatMoney, generateDocId, getCategoryLabel } from '../i18n';

interface Props {
  store: StoreConfig;
  products: Product[];
  userRole: UserRole;
  lang: Language;
  onToast: (msg: string) => void;
}

export const InventoryView: React.FC<Props> = ({ store, products, userRole, lang, onToast }) => {
  const canManageStock = userRole === 'owner' || userRole === 'manager';
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [showModal, setShowModal] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('rice');
  const [unit, setUnit] = useState('kg');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [stock, setStock] = useState('');
  const [minStock, setMinStock] = useState('5');

  const openModal = (p?: Product) => {
    if (p) {
      setEditing(p);
      setName(p.name);
      setCategory(p.category);
      setUnit(p.unit);
      setPurchasePrice(String(p.purchasePrice));
      setSellingPrice(String(p.sellingPrice));
      setStock(String(p.stock));
      setMinStock(String(p.minStock));
    } else {
      setEditing(null);
      setName('');
      setCategory('rice');
      setUnit('kg');
      setPurchasePrice('');
      setSellingPrice('');
      setStock('');
      setMinStock('5');
    }
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const ts = serverTimestamp();
    const payload = {
      name: name.trim(),
      category,
      unit,
      purchasePrice: parseFloat(purchasePrice) || 0,
      sellingPrice: parseFloat(sellingPrice) || 0,
      stock: parseFloat(stock) || 0,
      minStock: parseInt(minStock, 10) || 5,
      updatedAt: ts,
    };

    try {
      if (editing) {
        await updateDoc(doc(db, 'stores', store.id, 'products', editing.id), payload);
      } else {
        const id = generateDocId('prod');
        await setDoc(doc(db, 'stores', store.id, 'products', id), {
          ownerUid: store.ownerUid,
          authorizedEmails: store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail],
          ...payload,
          createdAt: ts,
        });
      }
      setShowModal(false);
      onToast(lang === 'bn' ? 'পণ্য সংরক্ষিত হয়েছে' : 'Product saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/products`);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'stores', store.id, 'products', id));
      onToast(lang === 'bn' ? 'পণ্য মুছে ফেলা হয়েছে' : 'Product deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/products/${id}`);
    }
  };

  const filtered = products.filter((p) => {
    const matchSearch = !search || p.name.toLowerCase().includes(search.toLowerCase());
    const matchCat = catFilter === 'all' || p.category === catFilter;
    const matchLow = !lowOnly || p.stock <= p.minStock;
    return matchSearch && matchCat && matchLow;
  });

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'পণ্যের নাম লিখুন...' : 'Search product...'}
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white"
          >
            <option value="all">{lang === 'bn' ? 'সকল ক্যাটাগরি' : 'All Categories'}</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {lang === 'bn' ? c.bn : c.en}
              </option>
            ))}
          </select>
          <button
            onClick={() => setLowOnly((v) => !v)}
            className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap ${
              lowOnly ? 'bg-amber-50 border-amber-300 text-amber-800' : 'border-slate-200 text-slate-700'
            }`}
          >
            {lang === 'bn' ? 'কম স্টক' : 'Low Stock'}
          </button>
        </div>
        {canManageStock && (
          <button
            onClick={() => openModal()}
            className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? 'নতুন পণ্য যোগ' : 'Add Product'}</span>
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{lang === 'bn' ? 'কোনো পণ্য পাওয়া যায়নি' : 'No products found'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{lang === 'bn' ? 'পণ্য' : 'Product'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</th>
                  {canManageStock && <th className="py-3 px-4 text-right">{lang === 'bn' ? 'ক্রয় মূল্য' : 'Buy'}</th>}
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'বিক্রয় মূল্য' : 'Sell'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'স্টক' : 'Stock'}</th>
                  {canManageStock && <th className="py-3 px-4 text-right">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-semibold text-slate-900">{p.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{getCategoryLabel(p.category, lang)}</td>
                    {canManageStock && <td className="py-3 px-4 text-right text-slate-600 tabular-nums">{formatMoney(p.purchasePrice)}</td>}
                    <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">{formatMoney(p.sellingPrice)}</td>
                    <td className={`py-3 px-4 text-right font-bold tabular-nums ${p.stock <= p.minStock ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {p.stock} {p.unit}
                    </td>
                    {canManageStock && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button onClick={() => openModal(p)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-600 mr-1" aria-label="Edit">
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleDelete(p.id)} className="p-2 rounded-lg hover:bg-red-50 text-red-600" aria-label="Delete">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
                {editing ? (lang === 'bn' ? 'পণ্য সম্পাদনা' : 'Edit Product') : lang === 'bn' ? 'নতুন পণ্য যোগ' : 'Add Product'}
              </h3>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'পণ্যের নাম *' : 'Name *'}</label>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white">
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{lang === 'bn' ? c.bn : c.en}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'একক' : 'Unit'}</label>
                  <select value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm bg-white">
                    {UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ক্রয় মূল্য (৳) *' : 'Buy Price *'}</label>
                  <input type="number" step="any" min="0" required value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'বিক্রয় মূল্য (৳) *' : 'Sell Price *'}</label>
                  <input type="number" step="any" min="0" required value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'স্টক পরিমাণ *' : 'Stock *'}</label>
                  <input type="number" step="any" min="0" required value={stock} onChange={(e) => setStock(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'সতর্কতা সীমা' : 'Min Alert'}</label>
                  <input type="number" min="0" value={minStock} onChange={(e) => setMinStock(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowModal(false)} className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</button>
                <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">{lang === 'bn' ? 'সংরক্ষণ' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
