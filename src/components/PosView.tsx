import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Plus, Search, Trash2, UserPlus, ShoppingBag, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Customer, Language, Product, Sale, SaleItem, StaffMember, StoreConfig, UserRole } from '../types';
import { CATEGORIES, UNITS, formatMoney, generateDocId, getCategoryLabel, getTodayISO, maskPhone } from '../i18n';

interface Props {
  store: StoreConfig;
  products: Product[];
  customers: Customer[];
  staff: StaffMember[];
  userRole: UserRole;
  currentUserEmail: string;
  salesCount: number;
  lang: Language;
  onSaleCreated: (sale: Sale) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

export const PosView: React.FC<Props> = ({
  store,
  products,
  customers,
  staff,
  userRole,
  currentUserEmail,
  salesCount,
  lang,
  onSaleCreated,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('cash_walkin');
  const [saleDate, setSaleDate] = useState<string>(getTodayISO(0));
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mobile' | 'due'>('cash');
  const [mobileProvider, setMobileProvider] = useState('bKash');
  const [mobileTrx, setMobileTrx] = useState('');
  const [extraDiscount, setExtraDiscount] = useState<number>(0);
  const [paidInput, setPaidInput] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const activeSalesStaff = staff.filter((s) => s.active);
  const loggedInStaff = activeSalesStaff.find(
    (s) => s.email.toLowerCase() === currentUserEmail.toLowerCase()
  );
  const [selectedSalesmanId, setSelectedSalesmanId] = useState<string>(
    () => loggedInStaff?.id || activeSalesStaff.find((s) => s.role === 'salesman')?.id || ''
  );

  // Add Customer Modal state (with Cash vs Credit type)
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustType, setNewCustType] = useState<'cash' | 'credit'>('credit');
  const [newCustDueDate, setNewCustDueDate] = useState(getTodayISO(7));

  // Inline "+ Add Item" inside Cart drawer/modal
  const [showCartItemAdder, setShowCartItemAdder] = useState(false);
  const [customItemName, setCustomItemName] = useState('');
  const [customItemUnit, setCustomItemUnit] = useState('pcs');
  const [customItemQty, setCustomItemQty] = useState('1');
  const [customItemPrice, setCustomItemPrice] = useState('');
  const [customItemDiscount, setCustomItemDiscount] = useState('0');
  const [quickPickSearch, setQuickPickSearch] = useState('');

  const filteredProducts = products.filter((p) => {
    const matchSearch = !search || p.name.toLowerCase().includes(search.toLowerCase());
    const matchCat = catFilter === 'all' || p.category === catFilter;
    return matchSearch && matchCat;
  });

  const addProductToCart = (p: Product) => {
    if (p.stock <= 0) {
      onToast(lang === 'bn' ? 'স্টক শেষ!' : 'Out of stock!', 'warning');
      return;
    }
    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.productId === p.id);
      if (existingIdx >= 0) {
        const copy = [...prev];
        const curr = copy[existingIdx];
        const nextQty = Number((curr.qty + 1).toFixed(2));
        if (nextQty > p.stock) {
          onToast(lang === 'bn' ? 'স্টকে এর বেশি নেই' : 'Max stock reached', 'warning');
          return prev;
        }
        const lineTotal = Math.max(0, Number((nextQty * curr.price - curr.itemDiscount).toFixed(2)));
        copy[existingIdx] = { ...curr, qty: nextQty, total: lineTotal };
        return copy;
      }
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          unit: p.unit,
          qty: 1,
          price: p.sellingPrice,
          purchasePrice: p.purchasePrice,
          itemDiscount: 0,
          total: p.sellingPrice,
        },
      ];
    });
  };

  const addCustomItemToCart = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(customItemQty) || 1;
    const price = parseFloat(customItemPrice) || 0;
    const disc = Math.max(0, parseFloat(customItemDiscount) || 0);
    if (!customItemName.trim() || price < 0) return;

    const lineTotal = Math.max(0, Number((qty * price - disc).toFixed(2)));
    setCart((prev) => [
      ...prev,
      {
        productId: generateDocId('custom'),
        name: customItemName.trim(),
        unit: customItemUnit,
        qty,
        price,
        purchasePrice: price * 0.85,
        itemDiscount: disc,
        total: lineTotal,
      },
    ]);
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemQty('1');
    setCustomItemDiscount('0');
    setShowCartItemAdder(false);
    onToast(lang === 'bn' ? 'পণ্য ঝুড়িতে যোগ হয়েছে' : 'Item added to cart');
  };

  const updateCartLine = (idx: number, patch: Partial<SaleItem>) => {
    setCart((prev) => {
      const copy = [...prev];
      const merged = { ...copy[idx], ...patch };
      const gross = merged.qty * merged.price;
      const safeDisc = Math.max(0, Math.min(gross, merged.itemDiscount || 0));
      merged.itemDiscount = safeDisc;
      merged.total = Math.max(0, Number((gross - safeDisc).toFixed(2)));
      copy[idx] = merged;
      return copy;
    });
  };

  const removeCartLine = (idx: number) => {
    setCart((prev) => prev.filter((_, i) => i !== idx));
  };

  const rawSubtotal = cart.reduce((acc, i) => acc + i.qty * i.price, 0);
  const itemDiscountTotal = cart.reduce((acc, i) => acc + (i.itemDiscount || 0), 0);
  const afterItemDisc = Math.max(0, rawSubtotal - itemDiscountTotal);
  const safeExtraDisc = Math.max(0, Math.min(afterItemDisc, extraDiscount || 0));
  const totalDiscount = Number((itemDiscountTotal + safeExtraDisc).toFixed(2));
  const grandTotal = Math.max(0, Number((afterItemDisc - safeExtraDisc).toFixed(2)));

  let paidAmount =
    paidInput === ''
      ? paymentMethod === 'due'
        ? 0
        : grandTotal
      : Math.max(0, Number(paidInput) || 0);
  if (paidAmount > grandTotal) paidAmount = grandTotal;
  const dueAmount = Math.max(0, Number((grandTotal - paidAmount).toFixed(2)));

  const handleSaveQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;
    const custId = generateDocId('cust');
    const isTemp = newCustType === 'cash';
    const ts = serverTimestamp();

    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];
    const batch = writeBatch(db);
    batch.set(doc(db, 'stores', store.id, 'customers', custId), {
      ownerUid: store.ownerUid,
      name: newCustName.trim(),
      phone: newCustPhone.trim() || '01700000000',
      address: '',
      customerType: newCustType,
      isTemporary: isTemp,
      dueDate: newCustType === 'credit' ? newCustDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', store.id, 'publicCustomers', custId), {
      ownerUid: store.ownerUid,
      name: newCustName.trim(),
      maskedPhone: maskPhone(newCustPhone.trim()),
      customerType: newCustType,
      dueDate: newCustType === 'credit' ? newCustDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      portalPublic: Boolean(store.publicPortalEnabled),
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    try {
      await batch.commit();
      setSelectedCustomerId(custId);
      if (newCustType === 'credit') {
        setPaymentMethod('due');
        setPaidInput('0');
      } else {
        setPaymentMethod('cash');
        setPaidInput('');
      }
      setShowAddCustomer(false);
      setNewCustName('');
      setNewCustPhone('');
      onToast(
        newCustType === 'cash'
          ? lang === 'bn'
            ? 'নগদ কাস্টমার যুক্ত হয়েছে'
            : 'Cash customer added'
          : lang === 'bn'
          ? 'বাকি কাস্টমার স্থায়ী খাতায় যুক্ত হয়েছে'
          : 'Credit customer saved permanently'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${custId}`);
    }
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0 || submitting) return;
    const selectedCust = customers.find((c) => c.id === selectedCustomerId);

    if (dueAmount > 0 && (!selectedCust || selectedCust.customerType === 'cash')) {
      onToast(
        lang === 'bn'
          ? 'বাকি রাখতে হলে "বাকি কাস্টমার" নির্বাচন করুন অথবা নতুন বাকি কাস্টমার যোগ করুন।'
          : 'Please select or create a Credit Customer when recording Due.',
        'warning'
      );
      return;
    }

    setSubmitting(true);
    const saleId = generateDocId('sale');
    const invoiceNo = `INV-${1001 + salesCount}`;
    const voucherType: 'cash' | 'credit' =
      dueAmount > 0 || (selectedCust && selectedCust.customerType === 'credit') ? 'credit' : 'cash';

    const customerName = selectedCust
      ? selectedCust.name
      : lang === 'bn'
      ? 'নগদ কাস্টমার'
      : 'Cash Customer';
    const customerPhone = selectedCust ? selectedCust.phone : '';
    const mobileInfo =
      paymentMethod === 'mobile'
        ? `${mobileProvider}${mobileTrx.trim() ? ` (${mobileTrx.trim()})` : ''}`
        : '';

    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];
    const chosenStaff =
      userRole === 'salesman' && loggedInStaff
        ? loggedInStaff
        : activeSalesStaff.find((s) => s.id === selectedSalesmanId);
    const salesmanName = chosenStaff ? chosenStaff.name : userRole === 'owner' ? (lang === 'bn' ? 'মালিক (কাউন্টার)' : 'Owner') : '';
    const salesmanEmail = chosenStaff ? chosenStaff.email : currentUserEmail.toLowerCase();

    const batch = writeBatch(db);
    const ts = serverTimestamp();

    // 1. Save Sale Voucher
    const salePayload = {
      ownerUid: store.ownerUid,
      invoiceNo,
      date: saleDate || getTodayISO(0),
      voucherType,
      customerId: selectedCust ? selectedCust.id : 'cash_walkin',
      customerName,
      customerPhone,
      paymentMethod,
      mobileInfo,
      salesmanName,
      salesmanEmail,
      items: cart,
      subtotal: Number(rawSubtotal.toFixed(2)),
      itemDiscountTotal: Number(itemDiscountTotal.toFixed(2)),
      extraDiscount: Number(safeExtraDisc.toFixed(2)),
      discount: totalDiscount,
      total: grandTotal,
      paid: paidAmount,
      due: dueAmount,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    };
    batch.set(doc(db, 'stores', store.id, 'sales', saleId), salePayload);

    // 2. Public Voucher Mirror (Non-PII)
    batch.set(doc(db, 'stores', store.id, 'publicVouchers', saleId), {
      ownerUid: store.ownerUid,
      invoiceNo,
      date: saleDate || getTodayISO(0),
      voucherType,
      customerId: selectedCust ? selectedCust.id : 'cash_walkin',
      customerName,
      paymentMethod,
      items: cart.map((i) => ({
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        price: i.price,
        itemDiscount: i.itemDiscount,
        total: i.total,
      })),
      subtotal: Number(rawSubtotal.toFixed(2)),
      discount: totalDiscount,
      total: grandTotal,
      paid: paidAmount,
      due: dueAmount,
      portalPublic: Boolean(store.publicPortalEnabled),
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    // 3. Deduct inventory stock for real catalog products
    cart.forEach((item) => {
      const prod = products.find((p) => p.id === item.productId);
      if (prod) {
        const nextStock = Math.max(0, Number((prod.stock - item.qty).toFixed(2)));
        batch.update(doc(db, 'stores', store.id, 'products', prod.id), {
          stock: nextStock,
          updatedAt: ts,
        });
      }
    });

    // 4. Update customer ledger totals if saved customer
    if (selectedCust) {
      const nextPurchased = Number((selectedCust.totalPurchased + grandTotal).toFixed(2));
      const nextPaid = Number((selectedCust.totalPaid + paidAmount).toFixed(2));
      const nextDue = Number((selectedCust.due + dueAmount).toFixed(2));
      batch.update(doc(db, 'stores', store.id, 'customers', selectedCust.id), {
        totalPurchased: nextPurchased,
        totalPaid: nextPaid,
        due: nextDue,
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', selectedCust.id), {
        totalPurchased: nextPurchased,
        totalPaid: nextPaid,
        due: nextDue,
        updatedAt: ts,
      });
    }

    try {
      await batch.commit();
      const createdSale: Sale = { id: saleId, ...salePayload };
      setCart([]);
      setExtraDiscount(0);
      setPaidInput('');
      setMobileTrx('');
      onToast(
        voucherType === 'credit'
          ? lang === 'bn'
            ? `${saleDate} তারিখের বাকি ভাউচার তৈরি হয়েছে!`
            : `Credit voucher for ${saleDate} created!`
          : lang === 'bn'
          ? 'নগদ ভাউচার তৈরি হয়েছে!'
          : 'Cash voucher created!'
      );
      onSaleCreated(createdSale);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/sales/${saleId}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Product Catalog (6 cols) */}
      <div className="lg:col-span-6 space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'পণ্য খুঁজুন...' : 'Search product...'}
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
          >
            <option value="all">{lang === 'bn' ? 'সকল ক্যাটাগরি' : 'All Categories'}</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {lang === 'bn' ? c.bn : c.en}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {filteredProducts.map((p) => {
            const out = p.stock <= 0;
            return (
              <button
                key={p.id}
                onClick={() => addProductToCart(p)}
                disabled={out}
                className="text-left bg-white border border-slate-200 hover:border-emerald-500 disabled:opacity-50 rounded-xl p-3 flex flex-col justify-between gap-2 transition-colors min-h-[96px]"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-900 line-clamp-2">{p.name}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{getCategoryLabel(p.category, lang)}</div>
                </div>
                <div className="flex items-end justify-between pt-1 border-t border-slate-100">
                  <span className="text-sm font-bold text-emerald-700 tabular-nums">
                    {formatMoney(p.sellingPrice)}
                    <span className="text-[10px] font-normal text-slate-500">/{p.unit}</span>
                  </span>
                  <span className={`text-[11px] tabular-nums ${p.stock <= p.minStock ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>
                    {p.stock} {p.unit}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Flexible Cart & Billing (6 cols) */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl overflow-hidden lg:sticky lg:top-20 shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 bg-emerald-50/60 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-emerald-700" />
            <h2 className="text-sm font-bold text-slate-900">
              {lang === 'bn' ? 'বিক্রয় ঝুড়ি' : 'Sales Cart'} ({cart.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCartItemAdder((v) => !v)}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'পণ্য যোগ' : 'Add Item'}</span>
            </button>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setExtraDiscount(0);
                  setPaidInput('');
                }}
                className="text-xs font-semibold text-red-600 hover:underline px-1.5"
              >
                {lang === 'bn' ? 'খালি' : 'Clear'}
              </button>
            )}
          </div>
        </div>

        {/* Inline "+ Add Item" Drawer inside Cart */}
        {showCartItemAdder && (
          <div className="p-3.5 bg-indigo-50/70 border-b border-indigo-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-indigo-900">
                {lang === 'bn' ? 'ঝুড়িতে মনমতো বা স্টকের পণ্য যোগ করুন' : 'Quick-Add Catalog or Custom Item'}
              </span>
              <button onClick={() => setShowCartItemAdder(false)} className="text-slate-500 hover:text-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick pick from existing products */}
            <div>
              <input
                type="text"
                value={quickPickSearch}
                onChange={(e) => setQuickPickSearch(e.target.value)}
                placeholder={lang === 'bn' ? 'স্টক থেকে দ্রুত সিলেক্ট করতে নাম লিখুন...' : 'Type to pick from inventory...'}
                className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-indigo-200 bg-white text-xs"
              />
              {quickPickSearch.trim() && (
                <div className="mt-1 max-h-28 overflow-y-auto bg-white border border-indigo-200 rounded-lg divide-y divide-slate-100">
                  {products
                    .filter((p) => p.name.toLowerCase().includes(quickPickSearch.toLowerCase()))
                    .slice(0, 6)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          addProductToCart(p);
                          setQuickPickSearch('');
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs flex justify-between hover:bg-emerald-50"
                      >
                        <span className="font-medium text-slate-900">{p.name}</span>
                        <span className="font-bold text-emerald-700 tabular-nums">
                          {formatMoney(p.sellingPrice)}/{p.unit}
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Or Add Any Custom Item */}
            <form onSubmit={addCustomItemToCart} className="grid grid-cols-12 gap-2 pt-1 border-t border-indigo-200/70">
              <input
                type="text"
                required
                value={customItemName}
                onChange={(e) => setCustomItemName(e.target.value)}
                placeholder={lang === 'bn' ? 'নতুন পণ্যের নাম' : 'Custom item name'}
                className="col-span-12 sm:col-span-5 min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
              <input
                type="number"
                step="any"
                min="0.05"
                required
                value={customItemQty}
                onChange={(e) => setCustomItemQty(e.target.value)}
                placeholder={lang === 'bn' ? 'পরিমাণ' : 'Qty'}
                className="col-span-4 sm:col-span-2 min-h-[36px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
              <select
                value={customItemUnit}
                onChange={(e) => setCustomItemUnit(e.target.value)}
                className="col-span-4 sm:col-span-2 min-h-[36px] px-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={customItemPrice}
                onChange={(e) => setCustomItemPrice(e.target.value)}
                placeholder={lang === 'bn' ? 'দর ৳' : 'Price ৳'}
                className="col-span-4 sm:col-span-3 min-h-[36px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
              <div className="col-span-6 sm:col-span-6 flex items-center gap-1.5">
                <span className="text-[11px] text-slate-600 whitespace-nowrap">{lang === 'bn' ? 'ছাড় ৳:' : 'Disc:'}</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={customItemDiscount}
                  onChange={(e) => setCustomItemDiscount(e.target.value)}
                  className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                />
              </div>
              <button
                type="submit"
                className="col-span-6 sm:col-span-6 min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                {lang === 'bn' ? 'ঝুড়িতে বসান' : 'Insert Item'}
              </button>
            </form>
          </div>
        )}

        {/* Cart Items List (Editable Qty, Unit, Price, and Per-Item Discount) */}
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
          {cart.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {lang === 'bn'
                ? 'ঝুড়িতে কোনো পণ্য নেই। বাম পাশ থেকে ক্লিক করুন অথবা উপরে "+ পণ্য যোগ" চাপুন।'
                : 'Cart is empty. Tap a product or click "+ Add Item" above.'}
            </div>
          ) : (
            cart.map((item, idx) => (
              <div key={`${item.productId}-${idx}`} className="p-3 space-y-2 hover:bg-slate-50/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 truncate">{item.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold text-emerald-700 tabular-nums">{formatMoney(item.total)}</span>
                    <button
                      type="button"
                      onClick={() => removeCartLine(idx)}
                      className="text-slate-400 hover:text-red-600 p-1"
                      aria-label="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                  <div>
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</label>
                    <input
                      type="number"
                      min="0.05"
                      step="any"
                      value={item.qty}
                      onChange={(e) => updateCartLine(idx, { qty: Math.max(0.05, parseFloat(e.target.value) || 0) })}
                      className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'একক' : 'Unit'}</label>
                    <select
                      value={item.unit}
                      onChange={(e) => updateCartLine(idx, { unit: e.target.value })}
                      className="w-full min-h-[32px] px-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'দর (৳)' : 'Price'}</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={item.price}
                      onChange={(e) => updateCartLine(idx, { price: Math.max(0, parseFloat(e.target.value) || 0) })}
                      className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">{lang === 'bn' ? 'ছাড় (৳)' : 'Disc'}</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={item.itemDiscount || ''}
                      placeholder="0"
                      onChange={(e) => updateCartLine(idx, { itemDiscount: Math.max(0, parseFloat(e.target.value) || 0) })}
                      className="w-full min-h-[32px] px-2 rounded-lg border border-slate-200 bg-white text-xs text-amber-700 font-semibold tabular-nums"
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Customer, Date & Billing Controls */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  {lang === 'bn' ? 'কাস্টমার' : 'Customer'}
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(true)}
                  className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-0.5"
                >
                  <UserPlus className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'নতুন কাস্টমার যোগ' : 'Add Customer'}</span>
                </button>
              </div>
              <select
                value={selectedCustomerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCustomerId(id);
                  const found = customers.find((c) => c.id === id);
                  if (found && found.customerType === 'credit') {
                    setPaymentMethod('due');
                    setPaidInput('0');
                  } else {
                    setPaymentMethod('cash');
                    setPaidInput('');
                  }
                }}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium"
              >
                <option value="cash_walkin">{lang === 'bn' ? 'নগদ কাস্টমার (অস্থায়ী)' : 'Cash Customer'}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.customerType === 'credit' ? (lang === 'bn' ? 'বাকি খাতা' : 'Credit') : (lang === 'bn' ? 'নগদ' : 'Cash')})
                    {c.due > 0 ? ` — ${formatMoney(c.due)}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'ভাউচারের তারিখ' : 'Voucher Date'}
              </label>
              <input
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs tabular-nums"
              />
            </div>
          </div>

          {/* Salesman Selector */}
          {activeSalesStaff.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'bn' ? 'বিক্রয়কারী (সেলসম্যান / ম্যানেজার)' : 'Served By (Salesman / Manager)'}
              </label>
              <select
                value={userRole === 'salesman' && loggedInStaff ? loggedInStaff.id : selectedSalesmanId}
                disabled={userRole === 'salesman' && Boolean(loggedInStaff)}
                onChange={(e) => setSelectedSalesmanId(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium disabled:bg-slate-100"
              >
                {userRole === 'owner' && <option value="">{lang === 'bn' ? 'মালিক (সরাসরি কাউন্টার)' : 'Owner (Direct)'}</option>}
                {activeSalesStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.role === 'manager' ? (lang === 'bn' ? 'ম্যানেজার' : 'Manager') : lang === 'bn' ? 'সেলসম্যান' : 'Salesman'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Payment Type */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('cash');
                setPaidInput('');
              }}
              className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                paymentMethod === 'cash' ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              {lang === 'bn' ? 'নগদ' : 'Cash'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('mobile');
                setPaidInput('');
              }}
              className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                paymentMethod === 'mobile' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              bKash/Nagad
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('due');
                setPaidInput('0');
              }}
              className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                paymentMethod === 'due' ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              {lang === 'bn' ? 'বাকি (দিলাম)' : 'Due'}
            </button>
          </div>

          {paymentMethod === 'mobile' && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={mobileProvider}
                onChange={(e) => setMobileProvider(e.target.value)}
                className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs"
              >
                <option value="bKash">bKash</option>
                <option value="Nagad">Nagad</option>
                <option value="Rocket">Rocket</option>
              </select>
              <input
                type="text"
                value={mobileTrx}
                onChange={(e) => setMobileTrx(e.target.value)}
                placeholder={lang === 'bn' ? 'Trx ID / নম্বর' : 'Trx ID / Last 4'}
                className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs"
              />
            </div>
          )}

          {/* Summary Calculation */}
          <div className="pt-2 border-t border-slate-200 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{lang === 'bn' ? 'মোট পণ্যের দাম' : 'Gross Subtotal'}</span>
              <span className="font-semibold tabular-nums">{formatMoney(rawSubtotal)}</span>
            </div>
            {itemDiscountTotal > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>{lang === 'bn' ? 'পণ্যভিত্তিক ছাড়' : 'Item Discounts'}</span>
                <span className="font-semibold tabular-nums">-{formatMoney(itemDiscountTotal)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-600">
              <span>{lang === 'bn' ? 'অতিরিক্ত ছাড় (৳)' : 'Extra Discount (৳)'}</span>
              <input
                type="number"
                min="0"
                max={afterItemDisc}
                value={extraDiscount || ''}
                placeholder="0"
                onChange={(e) => setExtraDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-24 min-h-[32px] px-2 text-right rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
            </div>
            <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
              <span>{lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total'}</span>
              <span className="tabular-nums">{formatMoney(grandTotal)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-700">{lang === 'bn' ? 'জমা / পেলাম (৳)' : 'Paid (৳)'}</span>
              <input
                type="number"
                min="0"
                max={grandTotal}
                value={paidAmount}
                onChange={(e) => setPaidInput(e.target.value)}
                className="w-28 min-h-[34px] px-2.5 text-right rounded-lg border border-slate-200 bg-white text-sm font-bold text-emerald-700 tabular-nums"
              />
            </div>
            {dueAmount > 0 && (
              <div className="flex justify-between text-xs font-bold text-red-600">
                <span>{lang === 'bn' ? 'বাকি থাকবে (দিলাম)' : 'Due Balance'}</span>
                <span className="tabular-nums">{formatMoney(dueAmount)}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={handleCompleteSale}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-sm font-bold transition-colors"
          >
            {submitting
              ? lang === 'bn'
                ? 'সংরক্ষণ হচ্ছে...'
                : 'Saving...'
              : lang === 'bn'
              ? 'ভাউচার তৈরি ও বিক্রি সম্পন্ন করুন'
              : 'Complete Sale & Generate Voucher'}
          </button>
        </div>
      </div>

      {/* Add Customer Modal (Cash vs Credit Choice) */}
      {showAddCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddCustomer(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'নতুন কাস্টমার যোগ করুন' : 'Add New Customer'}
              </h3>
              <button onClick={() => setShowAddCustomer(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <form onSubmit={handleSaveQuickCustomer} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'কাস্টমারের ধরন নির্বাচন করুন' : 'Customer Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewCustType('cash')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold ${
                      newCustType === 'cash'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? 'নগদ (অস্থায়ী/ভাউচার)' : 'Cash (Temp/Cash)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewCustType('credit')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold ${
                      newCustType === 'credit'
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {lang === 'bn' ? 'বাকি (স্থায়ী খাতা)' : 'Credit (Permanent)'}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'কাস্টমারের নাম *' : 'Customer Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile Number'}
                </label>
                <input
                  type="tel"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
              {newCustType === 'credit' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'পরিশোধের সম্ভাব্য তারিখ' : 'Payment Due Date'}
                  </label>
                  <input
                    type="date"
                    value={newCustDueDate}
                    onChange={(e) => setNewCustDueDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 text-sm tabular-nums"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  {lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
