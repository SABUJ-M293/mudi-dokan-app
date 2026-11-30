import React, { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  Archive,
  ArrowLeft,
  Bell,
  Camera,
  CheckCircle2,
  Download,
  Edit2,
  FileText,
  History,
  MapPin,
  Plus,
  Printer,
  Receipt,
  Search,
  Share2,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BusinessNote,
  Customer,
  CustomerPayment,
  Language,
  Product,
  Purchase,
  Sale,
  SaleItem,
  StoreConfig,
  UserRole,
} from '../types';
import { UNITS, formatMoney, formatPhoneForWA, generateDocId, getTodayISO, maskPhone } from '../i18n';
import { exportCustomerExcel, renderVoucherCanvasBlob, shareVoucherImageOnWhatsApp } from '../utils/exportUtils';
import { resolveCustomerIdentity, saveCustomerMetaOverride, suggestNextSerialNo } from '../utils/customerMeta';
import {
  ARCHIVE_NOTE_PREFIX,
  CustomerArchiveCycle,
  extractCustomerArchives,
  getTxTimestamp,
  saveLocalCustomerArchive,
  serializeArchiveNoteContent,
} from '../utils/customerArchive';
import { CustomerPhotoModal } from './CustomerPhotoModal';
import { PrintableVoucher } from './VoucherModal';
import { StoreMemoHeader } from './StoreMemoHeader';
import { bnToEnDigits, parseFlexNumber, sanitizeFlexDecimalInput } from '../utils/numberInput';

interface Props {
  store: StoreConfig;
  customers: Customer[];
  sales: Sale[];
  payments: CustomerPayment[];
  products?: Product[];
  purchases?: Purchase[];
  notes?: BusinessNote[];
  userRole?: UserRole;
  currentUserEmail?: string;
  lang: Language;
  onOpenVoucher: (sale: Sale) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  onToast: (msg: string, type?: 'success' | 'warning' | 'error') => void;
}

interface RecordedReceipt {
  customerName: string;
  customerPhone: string;
  initials: string;
  photoUrl?: string;
  previousDue: number;
  dilam: number;
  pelam: number;
  newDue: number;
  date: string;
  note: string;
}

type EditingTxTarget =
  | { kind: 'sale'; sale: Sale }
  | { kind: 'payment'; payment: CustomerPayment };

type EditSaleItemDraft = SaleItem & {
  qtyText: string;
  priceText: string;
  discountText: string;
};

export const CustomersView: React.FC<Props> = ({
  store,
  customers,
  sales,
  payments,
  products = [],
  purchases = [],
  notes = [],
  userRole = 'owner',
  currentUserEmail = '',
  lang,
  onOpenVoucher,
  onRegisterBackHandler,
  onToast,
}) => {
  const today = getTodayISO(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'temp_credit' | 'monthly_credit' | 'overdue' | 'cash'>('all');
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);

  const [reminderCustomer, setReminderCustomer] = useState<Customer | null>(null);
  const [reminderText, setReminderText] = useState('');
  const [shareReportEnabled, setShareReportEnabled] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [photoModalMode, setPhotoModalMode] = useState<'form' | { customer: Customer } | null>(null);
  const [, setMetaVersion] = useState(0);

  // Add / Edit customer state
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddr, setCAddr] = useState('');
  const [cSerial, setCSerial] = useState('');
  const [cPhoto, setCPhoto] = useState('');
  const [cMode, setCMode] = useState<'cash' | 'temp_credit' | 'monthly_credit'>('monthly_credit');
  const [cDueDate, setCDueDate] = useState(getTodayISO(7));

  // Dual Tally Entry State (দিলাম/বিক্রি ও পেলাম side by side)
  const [dilamInput, setDilamInput] = useState('');
  const [pelamInput, setPelamInput] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [noteFocused, setNoteFocused] = useState(false);
  const [entryDate, setEntryDate] = useState(today);
  const [entryMethod, setEntryMethod] = useState(lang === 'bn' ? 'নগদ' : 'Cash');
  const [tagadaToggle, setTagadaToggle] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<RecordedReceipt | null>(null);

  // Edit / Delete Transaction Modal State
  const [editingTx, setEditingTx] = useState<EditingTxTarget | null>(null);
  const [editTxDate, setEditTxDate] = useState('');
  const [editSaleItems, setEditSaleItems] = useState<EditSaleItemDraft[]>([]);
  const [editSalePaid, setEditSalePaid] = useState('');
  const [editPayAmount, setEditPayAmount] = useState('');
  const [editPayMethod, setEditPayMethod] = useState(lang === 'bn' ? 'নগদ' : 'Cash');
  const [editPayNote, setEditPayNote] = useState('');
  const [savingTxEdit, setSavingTxEdit] = useState(false);
  const [confirmDeleteTx, setConfirmDeleteTx] = useState(false);

  // Close Account Cycle & Archive Modal State
  const [showCloseCycleModal, setShowCloseCycleModal] = useState(false);
  const [closeMode, setCloseMode] = useState<'full' | 'partial'>('full');
  const [closePayInput, setClosePayInput] = useState('0');
  const [closeDateInput, setCloseDateInput] = useState(today);
  const [closeNoteInput, setCloseNoteInput] = useState('');
  const [closingCycle, setClosingCycle] = useState(false);
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [expandedArchiveId, setExpandedArchiveId] = useState<string | null>(null);
  const [archiveRefreshVer, setArchiveRefreshVer] = useState(0);

  const canModifyTx = userRole === 'owner' || userRole === 'manager';

  const activeCustomer = useMemo(
    () => (activeCustomerId ? customers.find((c) => c.id === activeCustomerId) || null : null),
    [activeCustomerId, customers]
  );

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (photoModalMode) {
        setPhotoModalMode(null);
        return true;
      }
      if (reminderCustomer) {
        setReminderCustomer(null);
        return true;
      }
      if (showAddModal) {
        setShowAddModal(false);
        setEditingCustomer(null);
        return true;
      }
      if (editingTx) {
        setEditingTx(null);
        return true;
      }
      if (showCloseCycleModal) {
        setShowCloseCycleModal(false);
        return true;
      }
      if (showArchiveModal) {
        setShowArchiveModal(false);
        return true;
      }
      if (activeCustomerId) {
        setActiveCustomerId(null);
        setLastReceipt(null);
        return true;
      }
      return false;
    });
    return () => onRegisterBackHandler(null);
  }, [
    onRegisterBackHandler,
    photoModalMode,
    reminderCustomer,
    showAddModal,
    editingTx,
    showCloseCycleModal,
    showArchiveModal,
    activeCustomerId,
  ]);

  const totalDue = customers.reduce((acc, c) => acc + c.due, 0);
  const totalPelam = customers.reduce((acc, c) => acc + c.totalPaid, 0);

  // Autocomplete catalog from stock products + unique purchased names
  const noteSuggestions = useMemo(() => {
    const q = entryNote.trim().toLowerCase();
    const list: { key: string; name: string; price?: number; unit?: string; source: 'stock' | 'purchase' }[] = [];
    const seen = new Set<string>();

    products.forEach((p) => {
      const k = p.name.trim().toLowerCase();
      if (!q || k.includes(q)) {
        seen.add(k);
        list.push({ key: p.id, name: p.name, price: p.sellingPrice, unit: p.unit, source: 'stock' });
      }
    });

    purchases.forEach((pur) => {
      String(pur.items || '')
        .split(/[,|\n;]+/)
        .map((s) => s.replace(/\s*\([^)]*\)\s*/g, '').trim())
        .filter((s) => s.length >= 2)
        .forEach((rawName) => {
          const k = rawName.toLowerCase();
          if (!seen.has(k) && (!q || k.includes(q))) {
            seen.add(k);
            list.push({ key: `pur_${k}`, name: rawName, source: 'purchase' });
          }
        });
    });

    return list.slice(0, 8);
  }, [products, purchases, entryNote]);

  const openCustomerAccount = (c: Customer, focusField?: 'dilam' | 'pelam') => {
    setActiveCustomerId(c.id);
    setSelectedSaleId(null);
    setLastReceipt(null);
    setDilamInput('');
    setPelamInput('');
    setEntryNote('');
    setEntryDate(today);
    if (focusField === 'pelam' && c.due > 0) {
      setPelamInput(String(c.due));
    }
  };

  const openAddCustomerModal = () => {
    setEditingCustomer(null);
    setCMode('monthly_credit');
    setCSerial(suggestNextSerialNo(store.id, 'credit', customers));
    setCName('');
    setCPhone('');
    setCAddr('');
    setCPhoto('');
    setCDueDate(getTodayISO(7));
    setShowAddModal(true);
  };

  const openEditCustomerModal = (c: Customer) => {
    const ident = resolveCustomerIdentity(store.id, c, customers);
    setEditingCustomer(c);
    setCMode(c.customerType === 'cash' ? 'cash' : c.isTemporary ? 'temp_credit' : 'monthly_credit');
    setCSerial(ident.serialNo);
    setCName(c.name);
    setCPhone(c.phone);
    setCAddr(c.address || '');
    setCPhoto(ident.photoUrl);
    setCDueDate(c.dueDate || getTodayISO(7));
    setShowAddModal(true);
  };

  const filtered = customers.filter((c) => {
    const ident = resolveCustomerIdentity(store.id, c, customers);
    const q = search.trim().toLowerCase().replace(/\.$/, '');
    const matchQ =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      (c.address || '').toLowerCase().includes(q) ||
      ident.serialNo.toLowerCase() === q ||
      `${ident.serialNo}.`.toLowerCase().includes(q);
    if (!matchQ) return false;
    if (filter === 'temp_credit') return c.customerType === 'credit' && Boolean(c.isTemporary);
    if (filter === 'monthly_credit') return c.customerType === 'credit' && !c.isTemporary;
    if (filter === 'overdue') return c.due > 0 && Boolean(c.dueDate && c.dueDate < today);
    if (filter === 'cash') return c.customerType === 'cash';
    return true;
  });

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];
    const resolvedType: 'cash' | 'credit' = cMode === 'cash' ? 'cash' : 'credit';
    const isTemp = cMode === 'cash' || cMode === 'temp_credit';
    const cleanPhone = bnToEnDigits(cPhone.trim());
    const cleanSerial = bnToEnDigits(cSerial.trim());

    if (editingCustomer) {
      const custId = editingCustomer.id;
      batch.update(doc(db, 'stores', store.id, 'customers', custId), {
        name: cName.trim(),
        phone: cleanPhone,
        address: cAddr.trim(),
        customerType: resolvedType,
        isTemporary: isTemp,
        dueDate: resolvedType === 'credit' ? cDueDate : '',
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', custId), {
        name: cName.trim(),
        maskedPhone: maskPhone(cleanPhone),
        customerType: resolvedType,
        dueDate: resolvedType === 'credit' ? cDueDate : '',
        updatedAt: ts,
      });
      try {
        await batch.commit();
        saveCustomerMetaOverride(store.id, custId, {
          serialNo: cleanSerial || resolveCustomerIdentity(store.id, editingCustomer, customers).serialNo,
          photoUrl: cPhoto,
        });
        setMetaVersion((v) => v + 1);
        setShowAddModal(false);
        setEditingCustomer(null);
        onToast(lang === 'bn' ? 'কাস্টমারের তথ্য ও ছবি আপডেট হয়েছে' : 'Customer updated');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/customers/${custId}`);
      }
      return;
    }

    const custId = generateDocId('cust');
    batch.set(doc(db, 'stores', store.id, 'customers', custId), {
      ownerUid: store.ownerUid,
      name: cName.trim(),
      phone: cleanPhone,
      address: cAddr.trim(),
      customerType: resolvedType,
      isTemporary: isTemp,
      dueDate: resolvedType === 'credit' ? cDueDate : '',
      totalPurchased: 0,
      totalPaid: 0,
      due: 0,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', store.id, 'publicCustomers', custId), {
      ownerUid: store.ownerUid,
      name: cName.trim(),
      maskedPhone: maskPhone(cleanPhone),
      customerType: resolvedType,
      dueDate: resolvedType === 'credit' ? cDueDate : '',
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
      saveCustomerMetaOverride(store.id, custId, {
        serialNo: cleanSerial || suggestNextSerialNo(store.id, resolvedType, customers),
        photoUrl: cPhoto,
      });
      setMetaVersion((v) => v + 1);
      setShowAddModal(false);
      setCName('');
      setCPhone('');
      setCAddr('');
      setCSerial('');
      setCPhoto('');
      onToast(lang === 'bn' ? 'কাস্টমার ক্রমিক নং ও ছবিসহ যুক্ত হয়েছে' : 'Customer added with serial');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${custId}`);
    }
  };

  // Record দিলাম/বিক্রি and/or পেলাম for activeCustomer
  const handleRecordTallyEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || savingEntry) return;

    const dilamAmt = Math.max(0, parseFlexNumber(dilamInput));
    const pelamAmt = Math.max(0, parseFlexNumber(pelamInput));
    if (dilamAmt <= 0 && pelamAmt <= 0) {
      onToast(
        lang === 'bn' ? 'অনুগ্রহ করে দিলাম/বিক্রি অথবা পেলাম টাকার পরিমাণ লিখুন' : 'Enter Given/Sale or Received amount',
        'warning'
      );
      return;
    }

    setSavingEntry(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];
    const cleanNote = entryNote.trim();
    const txDate = entryDate || today;

    let newSaleId: string | null = null;
    if (dilamAmt > 0) {
      newSaleId = generateDocId('sale');
      const invoiceNo = `INV-${1001 + sales.length}`;
      const itemLabel = cleanNote || (lang === 'bn' ? 'বাকি বিক্রি (খাতা)' : 'Credit Sale');
      const itemsList = [
        {
          productId: 'manual_khata',
          name: itemLabel,
          unit: lang === 'bn' ? 'পিস' : 'pcs',
          qty: 1,
          price: dilamAmt,
          purchasePrice: 0,
          itemDiscount: 0,
          total: dilamAmt,
        },
      ];

      batch.set(doc(db, 'stores', store.id, 'sales', newSaleId), {
        ownerUid: store.ownerUid,
        invoiceNo,
        date: txDate,
        voucherType: 'credit',
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        customerPhone: activeCustomer.phone,
        paymentMethod: 'due',
        mobileInfo: '',
        salesmanName: lang === 'bn' ? 'খাতা এন্ট্রি' : 'Khata Entry',
        salesmanEmail: currentUserEmail.toLowerCase() || store.ownerEmail.toLowerCase(),
        items: itemsList,
        subtotal: dilamAmt,
        itemDiscountTotal: 0,
        extraDiscount: 0,
        discount: 0,
        total: dilamAmt,
        paid: 0,
        due: dilamAmt,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });

      batch.set(doc(db, 'stores', store.id, 'publicVouchers', newSaleId), {
        ownerUid: store.ownerUid,
        invoiceNo,
        date: txDate,
        voucherType: 'credit',
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        paymentMethod: 'due',
        items: itemsList.map((i) => ({
          name: i.name,
          unit: i.unit,
          qty: i.qty,
          price: i.price,
          itemDiscount: i.itemDiscount,
          total: i.total,
        })),
        subtotal: dilamAmt,
        discount: 0,
        total: dilamAmt,
        paid: 0,
        due: dilamAmt,
        portalPublic: Boolean(store.publicPortalEnabled),
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    if (pelamAmt > 0) {
      const paymentId = generateDocId('cp');
      const pType = pelamAmt >= activeCustomer.due + dilamAmt ? 'lump' : 'partial';
      batch.set(doc(db, 'stores', store.id, 'customerPayments', paymentId), {
        ownerUid: store.ownerUid,
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        date: txDate,
        amount: pelamAmt,
        paymentType: pType,
        method: entryMethod.trim().slice(0, 40) || (lang === 'bn' ? 'নগদ' : 'Cash'),
        note: cleanNote,
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    const prevDue = activeCustomer.due;
    const nextPurchased = Number((activeCustomer.totalPurchased + dilamAmt).toFixed(2));
    const nextPaid = Number((activeCustomer.totalPaid + pelamAmt).toFixed(2));
    const nextDue = Math.max(0, Number((prevDue + dilamAmt - pelamAmt).toFixed(2)));

    batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
      customerType: nextDue > 0 ? 'credit' : activeCustomer.customerType,
      totalPurchased: nextPurchased,
      totalPaid: nextPaid,
      due: nextDue,
      updatedAt: ts,
    });
    batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
      customerType: nextDue > 0 ? 'credit' : activeCustomer.customerType,
      totalPurchased: nextPurchased,
      totalPaid: nextPaid,
      due: nextDue,
      updatedAt: ts,
    });

    try {
      await batch.commit();
      const ident = resolveCustomerIdentity(store.id, activeCustomer, customers);
      setLastReceipt({
        customerName: activeCustomer.name,
        customerPhone: activeCustomer.phone,
        initials: ident.initials,
        photoUrl: ident.photoUrl,
        previousDue: prevDue,
        dilam: dilamAmt,
        pelam: pelamAmt,
        newDue: nextDue,
        date: txDate,
        note: cleanNote,
      });
      if (newSaleId) {
        setSelectedSaleId(newSaleId);
      }
      setDilamInput('');
      setPelamInput('');
      setEntryNote('');
      onToast(lang === 'bn' ? 'লেনদেনটি রেকর্ড করা হয়েছে!' : 'Transaction recorded!');

      if (tagadaToggle) {
        openReminder({ ...activeCustomer, due: nextDue });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${activeCustomer.id}`);
    } finally {
      setSavingEntry(false);
    }
  };

  const openReminder = (c: Customer) => {
    const storeName = lang === 'bn' ? store.name : store.nameEn || store.name;
    const dDate = c.dueDate || today;
    const msg =
      lang === 'bn'
        ? `আসসালামু আলাইকুম ${c.name}, "${storeName}" থেকে তাগাদা মেসেজ। আপনার বর্তমান বাকি (পাবো) ${formatMoney(c.due)} টাকা (পরিশোধের তারিখ: ${dDate})। অনুগ্রহ করে সুবিধামতো সময়ে পরিশোধ করবেন। ধন্যবাদ!`
        : `Hello ${c.name}, Due reminder (Tagada) from ${storeName}. Your due balance is ${formatMoney(c.due)} (Due Date: ${dDate}). Thank you!`;
    setReminderText(msg);
    setReminderCustomer(c);
  };

  const formatDisplayDate = (isoDate: string) => {
    const monthsBn = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
    ];
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || '');
    if (!m) return isoDate;
    const monthIdx = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    if (lang === 'bn' && monthsBn[monthIdx]) {
      return `${day} ${monthsBn[monthIdx]}, ${m[1]}`;
    }
    return isoDate;
  };

  // Build PrintableVoucher object for a customer (either specific sale, latest sale, or live statement fallback)
  const buildCustomerVoucher = (cust: Customer, targetSale?: Sale | null): PrintableVoucher => {
    const ident = resolveCustomerIdentity(store.id, cust, customers);
    const custSales = sales
      .filter((s) => s.customerId === cust.id)
      .sort((a, b) => b.date.localeCompare(a.date) || b.invoiceNo.localeCompare(a.invoiceNo));
    const chosenSale = targetSale || custSales[0] || null;

    if (chosenSale) {
      return {
        invoiceNo: chosenSale.invoiceNo,
        date: chosenSale.date,
        voucherType: chosenSale.voucherType,
        customerName: cust.name,
        customerPhone: cust.phone,
        customerAddress: cust.address || '',
        customerSerialNo: ident.serialNo,
        paymentMethod: chosenSale.paymentMethod,
        mobileInfo: chosenSale.mobileInfo,
        salesmanName: chosenSale.salesmanName,
        items: chosenSale.items,
        subtotal: chosenSale.subtotal,
        discount: chosenSale.discount,
        total: chosenSale.total,
        paid: chosenSale.paid,
        due: chosenSale.due,
      };
    }

    return {
      invoiceNo: `STMT-${ident.serialNo}`,
      date: today,
      voucherType: 'credit',
      customerName: cust.name,
      customerPhone: cust.phone,
      customerAddress: cust.address || '',
      customerSerialNo: ident.serialNo,
      paymentMethod: 'due',
      items: [
        {
          name: lang === 'bn' ? 'মোট বাকি ও লেনদেন স্থিতি' : 'Total Credit Balance Statement',
          unit: 'pcs',
          qty: 1,
          price: cust.totalPurchased || cust.due,
          itemDiscount: 0,
          total: cust.totalPurchased || cust.due,
        },
      ],
      subtotal: cust.totalPurchased || cust.due,
      discount: 0,
      total: cust.totalPurchased || cust.due,
      paid: cust.totalPaid,
      due: cust.due,
    };
  };

  // Open Voucher modal directly from the customer list row
  const openListVoucherModal = (c: Customer) => {
    const ident = resolveCustomerIdentity(store.id, c, customers);
    const custSales = sales
      .filter((s) => s.customerId === c.id)
      .sort((a, b) => b.date.localeCompare(a.date) || b.invoiceNo.localeCompare(a.invoiceNo));
    const latest = custSales[0];
    if (latest) {
      onOpenVoucher({
        ...latest,
        customerName: c.name,
        customerPhone: c.phone,
        customerAddress: c.address || '',
        customerSerialNo: ident.serialNo,
      });
      return;
    }
    const stmt = buildCustomerVoucher(c, null);
    onOpenVoucher({
      id: generateDocId('stmt'),
      ownerUid: store.ownerUid,
      invoiceNo: stmt.invoiceNo,
      date: stmt.date,
      voucherType: 'credit',
      customerId: c.id,
      customerName: c.name,
      customerPhone: c.phone,
      customerAddress: c.address || '',
      customerSerialNo: ident.serialNo,
      paymentMethod: 'due',
      items: stmt.items.map((i) => ({ ...i, productId: 'stmt', purchasePrice: 0, itemDiscount: i.itemDiscount || 0 })),
      subtotal: stmt.subtotal,
      itemDiscountTotal: 0,
      extraDiscount: 0,
      discount: 0,
      total: stmt.total,
      paid: stmt.paid,
      due: stmt.due,
    });
  };

  // Customer Archived Cycles & Active Running Tally Ledger
  const customerArchives = useMemo(() => {
    if (!activeCustomer) return [] as CustomerArchiveCycle[];
    return extractCustomerArchives(store.id, activeCustomer.id, notes);
  }, [activeCustomer, store.id, notes, archiveRefreshVer]);

  type LedgerTx = {
    id: string;
    date: string;
    tsMs: number;
    kind: 'sale' | 'payment' | 'opening';
    description: string;
    dilam: number;
    pelam: number;
    saleObj?: Sale;
    paymentObj?: CustomerPayment;
  };

  const activeLedgerData = useMemo(() => {
    if (!activeCustomer) {
      return {
        rows: [] as (LedgerTx & { runningBalance: number })[],
        totalDilam: 0,
        totalPelam: 0,
        custSales: [] as Sale[],
        archivedBuckets: [] as { cycle: CustomerArchiveCycle; txs: LedgerTx[] }[],
      };
    }

    const custSales = sales
      .filter((s) => s.customerId === activeCustomer.id)
      .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNo.localeCompare(b.invoiceNo));
    const custPayments = payments
      .filter((p) => p.customerId === activeCustomer.id)
      .sort((a, b) => a.date.localeCompare(b.date));

    const allCombined: LedgerTx[] = [];
    custSales.forEach((s) => {
      const desc = s.items.map((i) => `${i.name} (${i.qty} ${i.unit})`).join(', ');
      allCombined.push({
        id: `s-${s.id}`,
        date: s.date,
        tsMs: getTxTimestamp(s),
        kind: 'sale',
        description: `${s.invoiceNo} · ${desc}`,
        dilam: s.total,
        pelam: s.paid,
        saleObj: s,
      });
    });

    custPayments.forEach((p) => {
      allCombined.push({
        id: `p-${p.id}`,
        date: p.date,
        tsMs: getTxTimestamp(p),
        kind: 'payment',
        description: p.note ? `${p.method} · ${p.note}` : `${lang === 'bn' ? 'নগদ / জমা' : 'Payment'} (${p.method})`,
        dilam: 0,
        pelam: p.amount,
        paymentObj: p,
      });
    });

    allCombined.sort((a, b) => a.date.localeCompare(b.date) || a.tsMs - b.tsMs);

    const latestArchive = customerArchives.length > 0 ? customerArchives[customerArchives.length - 1] : null;
    const cutoffMs = latestArchive ? latestArchive.closedAtMs : 0;

    // Partition archived transactions into each closed cycle
    const archivedBuckets = customerArchives.map((cycle, idx) => {
      const prevMs = idx > 0 ? customerArchives[idx - 1].closedAtMs : -1;
      const txs = allCombined.filter((tx) => tx.tsMs > prevMs && tx.tsMs <= cycle.closedAtMs);
      return { cycle, txs };
    });

    const activeRaw = allCombined.filter((tx) => tx.tsMs > cutoffMs);
    const activeWithOpening: LedgerTx[] = [];
    if (latestArchive && latestArchive.carriedDue > 0) {
      activeWithOpening.push({
        id: `open-${latestArchive.id}`,
        date: latestArchive.closedDate || today,
        tsMs: latestArchive.closedAtMs,
        kind: 'opening',
        description:
          lang === 'bn'
            ? `পূর্বের ক্লোজ করা হিসাব থেকে জের (তারিখ: ${latestArchive.closedDate})`
            : `Carried forward from closed account (${latestArchive.closedDate})`,
        dilam: latestArchive.carriedDue,
        pelam: 0,
      });
    }
    activeWithOpening.push(...activeRaw);

    let runningBalance = 0;
    const withBalance = activeWithOpening.map((tx) => {
      runningBalance = Number((runningBalance + tx.dilam - tx.pelam).toFixed(2));
      return { ...tx, runningBalance };
    });

    const totalDilam = activeWithOpening.reduce((sum, x) => sum + x.dilam, 0);
    const totalPelamTx = activeWithOpening.reduce((sum, x) => sum + x.pelam, 0);

    return {
      rows: [...withBalance].reverse(),
      totalDilam,
      totalPelam: totalPelamTx,
      custSales: [...custSales].reverse(),
      archivedBuckets: [...archivedBuckets].reverse(),
    };
  }, [activeCustomer, sales, payments, customerArchives, today, lang]);

  // Open Edit/Delete modal for a ledger row
  const openEditTransactionModal = (row: LedgerTx) => {
    if (row.kind === 'opening') return;
    if (!canModifyTx) {
      onToast(
        lang === 'bn'
          ? 'লেনদেন এডিট বা ডিলিট করতে মালিক বা ম্যানেজার অ্যাকাউন্ট ব্যবহার করুন।'
          : 'Only Owner or Manager can edit or delete transactions.',
        'warning'
      );
      return;
    }
    setConfirmDeleteTx(false);
    if (row.kind === 'sale' && row.saleObj) {
      setEditingTx({ kind: 'sale', sale: row.saleObj });
      setEditTxDate(row.saleObj.date);
      setEditSaleItems(
        row.saleObj.items.map((i) => ({
          ...i,
          qtyText: String(i.qty),
          priceText: String(i.price),
          discountText: i.itemDiscount ? String(i.itemDiscount) : '',
        }))
      );
      setEditSalePaid(row.saleObj.paid > 0 ? String(row.saleObj.paid) : '');
      setSelectedSaleId(row.saleObj.id);
    } else if (row.kind === 'payment' && row.paymentObj) {
      setEditingTx({ kind: 'payment', payment: row.paymentObj });
      setEditTxDate(row.paymentObj.date);
      setEditPayAmount(String(row.paymentObj.amount));
      setEditPayMethod(row.paymentObj.method || (lang === 'bn' ? 'নগদ' : 'Cash'));
      setEditPayNote(row.paymentObj.note || '');
    }
  };

  const handleSaveEditedTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || !editingTx || savingTxEdit) return;
    setSavingTxEdit(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];

    try {
      if (editingTx.kind === 'sale') {
        const oldSale = editingTx.sale;
        const cleanItems: SaleItem[] = editSaleItems
          .filter((i) => i.name.trim() && i.qty > 0 && i.price >= 0)
          .map(({ qtyText: _q, priceText: _p, discountText: _d, ...rest }) => {
            const gross = rest.qty * rest.price;
            const disc = Math.max(0, Math.min(gross, rest.itemDiscount || 0));
            return {
              ...rest,
              name: rest.name.trim(),
              unit: rest.unit.trim().slice(0, 30) || (lang === 'bn' ? 'পিস' : 'pcs'),
              itemDiscount: disc,
              total: Math.max(0, Number((gross - disc).toFixed(2))),
            };
          });

        if (cleanItems.length === 0) {
          onToast(lang === 'bn' ? 'অন্তত একটি পণ্য ও পরিমাণ (০-এর বেশি) লিখুন' : 'Keep at least one item with valid qty', 'warning');
          setSavingTxEdit(false);
          return;
        }

        const newSubtotal = Number(cleanItems.reduce((s, i) => s + i.qty * i.price, 0).toFixed(2));
        const newItemDiscTotal = Number(cleanItems.reduce((s, i) => s + (i.itemDiscount || 0), 0).toFixed(2));
        const extraDisc = Math.max(0, Math.min(Math.max(0, newSubtotal - newItemDiscTotal), oldSale.extraDiscount || 0));
        const newDiscount = Number((newItemDiscTotal + extraDisc).toFixed(2));
        const newTotal = Math.max(0, Number((newSubtotal - newDiscount).toFixed(2)));
        const newPaid = Math.max(0, Math.min(newTotal, parseFlexNumber(editSalePaid)));
        const newDue = Math.max(0, Number((newTotal - newPaid).toFixed(2)));

        const newSaleId = generateDocId('sale');
        const nextDate = editTxDate || oldSale.date;

        batch.set(doc(db, 'stores', store.id, 'sales', newSaleId), {
          ownerUid: store.ownerUid,
          invoiceNo: oldSale.invoiceNo,
          date: nextDate,
          voucherType: newDue > 0 ? 'credit' : oldSale.voucherType,
          customerId: activeCustomer.id,
          customerName: activeCustomer.name,
          customerPhone: activeCustomer.phone,
          paymentMethod: newDue > 0 ? 'due' : oldSale.paymentMethod || 'cash',
          mobileInfo: oldSale.mobileInfo || '',
          salesmanName: oldSale.salesmanName || '',
          salesmanEmail: oldSale.salesmanEmail || currentUserEmail.toLowerCase(),
          items: cleanItems,
          subtotal: newSubtotal,
          itemDiscountTotal: newItemDiscTotal,
          extraDiscount: extraDisc,
          discount: newDiscount,
          total: newTotal,
          paid: newPaid,
          due: newDue,
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });

        batch.set(doc(db, 'stores', store.id, 'publicVouchers', newSaleId), {
          ownerUid: store.ownerUid,
          invoiceNo: oldSale.invoiceNo,
          date: nextDate,
          voucherType: newDue > 0 ? 'credit' : oldSale.voucherType,
          customerId: activeCustomer.id,
          customerName: activeCustomer.name,
          paymentMethod: newDue > 0 ? 'due' : oldSale.paymentMethod || 'cash',
          items: cleanItems.map((i) => ({
            name: i.name,
            unit: i.unit,
            qty: i.qty,
            price: i.price,
            itemDiscount: i.itemDiscount,
            total: i.total,
          })),
          subtotal: newSubtotal,
          discount: newDiscount,
          total: newTotal,
          paid: newPaid,
          due: newDue,
          portalPublic: Boolean(store.publicPortalEnabled),
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });

        batch.delete(doc(db, 'stores', store.id, 'sales', oldSale.id));
        batch.delete(doc(db, 'stores', store.id, 'publicVouchers', oldSale.id));

        const nextPurchased = Math.max(0, Number((activeCustomer.totalPurchased - oldSale.total + newTotal).toFixed(2)));
        const nextPaid = Math.max(0, Number((activeCustomer.totalPaid - oldSale.paid + newPaid).toFixed(2)));
        const nextDue = Math.max(0, Number((activeCustomer.due - oldSale.due + newDue).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });

        await batch.commit();
        setSelectedSaleId(newSaleId);
        setEditingTx(null);
        onToast(lang === 'bn' ? 'ভাউচার / লেনদেন আপডেট হয়েছে' : 'Transaction updated');
      } else {
        const oldPay = editingTx.payment;
        const newAmt = Math.max(0.01, parseFlexNumber(editPayAmount));
        const newPayId = generateDocId('cp');
        const nextDate = editTxDate || oldPay.date;

        batch.set(doc(db, 'stores', store.id, 'customerPayments', newPayId), {
          ownerUid: store.ownerUid,
          customerId: activeCustomer.id,
          customerName: activeCustomer.name,
          date: nextDate,
          amount: newAmt,
          paymentType: oldPay.paymentType || 'partial',
          method: editPayMethod.trim().slice(0, 40) || (lang === 'bn' ? 'নগদ' : 'Cash'),
          note: editPayNote.trim(),
          authorizedEmails: authEmails,
          createdAt: ts,
          updatedAt: ts,
        });
        batch.delete(doc(db, 'stores', store.id, 'customerPayments', oldPay.id));

        const nextPaid = Math.max(0, Number((activeCustomer.totalPaid - oldPay.amount + newAmt).toFixed(2)));
        const nextDue = Math.max(0, Number((activeCustomer.due + oldPay.amount - newAmt).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });

        await batch.commit();
        setEditingTx(null);
        onToast(lang === 'bn' ? 'জমা / পেলাম লেনদেন আপডেট হয়েছে' : 'Payment updated');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/customers/${activeCustomer.id}`);
    } finally {
      setSavingTxEdit(false);
    }
  };

  const handleDeleteTransaction = async () => {
    if (!activeCustomer || !editingTx || savingTxEdit) return;
    setSavingTxEdit(true);
    const ts = serverTimestamp();
    const batch = writeBatch(db);

    try {
      if (editingTx.kind === 'sale') {
        const oldSale = editingTx.sale;
        batch.delete(doc(db, 'stores', store.id, 'sales', oldSale.id));
        batch.delete(doc(db, 'stores', store.id, 'publicVouchers', oldSale.id));

        const nextPurchased = Math.max(0, Number((activeCustomer.totalPurchased - oldSale.total).toFixed(2)));
        const nextPaid = Math.max(0, Number((activeCustomer.totalPaid - oldSale.paid).toFixed(2)));
        const nextDue = Math.max(0, Number((activeCustomer.due - oldSale.due).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPurchased: nextPurchased,
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });
      } else {
        const oldPay = editingTx.payment;
        batch.delete(doc(db, 'stores', store.id, 'customerPayments', oldPay.id));

        const nextPaid = Math.max(0, Number((activeCustomer.totalPaid - oldPay.amount).toFixed(2)));
        const nextDue = Math.max(0, Number((activeCustomer.due + oldPay.amount).toFixed(2)));

        batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });
        batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
          totalPaid: nextPaid,
          due: nextDue,
          updatedAt: ts,
        });
      }

      await batch.commit();
      setEditingTx(null);
      onToast(lang === 'bn' ? 'লেনদেনটি মুছে ফেলা হয়েছে' : 'Transaction deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/customers/${activeCustomer.id}`);
    } finally {
      setSavingTxEdit(false);
    }
  };

  // Close Account Cycle & Move Previous Transactions to Archive
  const openCloseAccountModal = () => {
    if (!activeCustomer) return;
    setCloseMode(activeCustomer.due > 0 ? 'full' : 'full');
    setClosePayInput(String(Math.max(0, activeCustomer.due)));
    setCloseDateInput(today);
    setCloseNoteInput('');
    setShowCloseCycleModal(true);
  };

  const handleConfirmCloseAccountCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || closingCycle) return;
    setClosingCycle(true);

    const ts = serverTimestamp();
    const batch = writeBatch(db);
    const authEmails = store.authorizedEmails?.length ? store.authorizedEmails : [store.ownerEmail];

    const payNow =
      closeMode === 'full'
        ? Math.max(0, activeCustomer.due)
        : Math.max(0, Math.min(activeCustomer.due, parseFlexNumber(closePayInput)));
    const carriedDue = Math.max(0, Number((activeCustomer.due - payNow).toFixed(2)));
    const closeDate = closeDateInput || today;
    const nowMs = Date.now();
    const closedAtMs = nowMs + 10;

    if (payNow > 0) {
      const cpId = `cp_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      batch.set(doc(db, 'stores', store.id, 'customerPayments', cpId), {
        ownerUid: store.ownerUid,
        customerId: activeCustomer.id,
        customerName: activeCustomer.name,
        date: closeDate,
        amount: payNow,
        paymentType: carriedDue === 0 ? 'lump' : 'partial',
        method: 'Cash',
        note: closeNoteInput.trim() || (lang === 'bn' ? 'হিসাব ক্লোজ ও চূড়ান্ত পরিশোধ' : 'Account closing settlement'),
        authorizedEmails: authEmails,
        createdAt: ts,
        updatedAt: ts,
      });

      const nextPaid = Number((activeCustomer.totalPaid + payNow).toFixed(2));
      batch.update(doc(db, 'stores', store.id, 'customers', activeCustomer.id), {
        totalPaid: nextPaid,
        due: carriedDue,
        updatedAt: ts,
      });
      batch.update(doc(db, 'stores', store.id, 'publicCustomers', activeCustomer.id), {
        totalPaid: nextPaid,
        due: carriedDue,
        updatedAt: ts,
      });
    }

    const archId = `arch_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    const archivePayload: CustomerArchiveCycle = {
      id: archId,
      customerId: activeCustomer.id,
      closedAtMs,
      closedDate: closeDate,
      closeType: carriedDue === 0 ? 'full' : 'partial',
      prevDilam: activeLedgerData.totalDilam,
      prevPelam: Number((activeLedgerData.totalPelam + payNow).toFixed(2)),
      settlementPaid: payNow,
      carriedDue,
      txCount: activeLedgerData.rows.length + (payNow > 0 ? 1 : 0),
      note: closeNoteInput.trim(),
    };

    batch.set(doc(db, 'stores', store.id, 'notes', archId), {
      ownerUid: store.ownerUid,
      title: `${ARCHIVE_NOTE_PREFIX}${activeCustomer.id}`,
      content: serializeArchiveNoteContent(archivePayload),
      date: closeDate,
      done: true,
      authorizedEmails: authEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    try {
      await batch.commit();
      saveLocalCustomerArchive(store.id, archivePayload);
      setArchiveRefreshVer((v) => v + 1);
      setShowCloseCycleModal(false);
      setLastReceipt(null);
      onToast(
        carriedDue === 0
          ? lang === 'bn'
            ? 'হিসাব পূর্ণ পরিশোধ করে আর্কাইভে সংরক্ষণ করা হয়েছে!'
            : 'Account settled & archived!'
          : lang === 'bn'
          ? `আগের লেনদেন আর্কাইভ হয়েছে (${formatMoney(carriedDue)} জের নিয়ে নতুন হিসাব শুরু)`
          : `Archived & new cycle started with ${formatMoney(carriedDue)} carried due`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}/notes/${archId}`);
    } finally {
      setClosingCycle(false);
    }
  };

  // Inline Voucher Helpers for Always-Visible Voucher Card inside Customer Account View
  const activeInlineSale = useMemo(() => {
    if (!activeCustomer) return null;
    if (selectedSaleId) {
      return activeLedgerData.custSales.find((s) => s.id === selectedSaleId) || activeLedgerData.custSales[0] || null;
    }
    return activeLedgerData.custSales[0] || null;
  }, [activeCustomer, selectedSaleId, activeLedgerData.custSales]);

  const inlineVoucher = useMemo(
    () => (activeCustomer ? buildCustomerVoucher(activeCustomer, activeInlineSale) : null),
    [activeCustomer, activeInlineSale, sales, customers]
  );

  const handleDownloadInlineVoucherPng = async () => {
    if (!inlineVoucher || !activeCustomer) return;
    const blob = await renderVoucherCanvasBlob(
      { ...inlineVoucher, totalLedgerDue: activeCustomer.due },
      store,
      lang
    );
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voucher-${inlineVoucher.invoiceNo}.png`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(lang === 'bn' ? 'ভাউচার ছবি (PNG) ডাউনলোড হয়েছে' : 'Voucher PNG downloaded');
  };

  const handleShareInlineVoucherWA = async () => {
    if (!inlineVoucher || !activeCustomer) return;
    await shareVoucherImageOnWhatsApp(
      { ...inlineVoucher, totalLedgerDue: activeCustomer.due },
      store,
      lang,
      onToast
    );
  };

  const storeTitle = lang === 'bn' ? store.name : store.nameEn || store.name;

  // =========================================================================
  // CUSTOMER ACCOUNT DETAIL SCREEN (Screenshots 1, 2, 3, 4 + Always-Visible Voucher)
  // =========================================================================
  if (activeCustomer && inlineVoucher) {
    const activeIdent = resolveCustomerIdentity(store.id, activeCustomer, customers);
    return (
      <div className="space-y-4">
        {/* Top Customer Header Bar (Screenshot #2 & #3 style) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setActiveCustomerId(null);
                setLastReceipt(null);
              }}
              className="w-9 h-9 rounded-xl border border-slate-200 hover:bg-slate-100 flex items-center justify-center shrink-0 text-slate-700"
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPhotoModalMode({ customer: activeCustomer })}
              className="relative w-12 h-12 rounded-full overflow-hidden bg-indigo-700 text-white border-2 border-emerald-200 shrink-0 flex items-center justify-center"
            >
              {activeIdent.photoUrl ? (
                <img src={activeIdent.photoUrl} alt={activeCustomer.name} className="w-full h-full object-cover" />
              ) : (
                <span className="text-sm font-extrabold">{activeIdent.initials}</span>
              )}
              <span className="absolute bottom-0 right-0 w-4 h-4 rounded-tl-md bg-slate-900/80 text-white flex items-center justify-center">
                <Camera className="w-2.5 h-2.5" />
              </span>
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-rose-800 text-white font-mono text-[11px] font-bold shrink-0">
                  {activeIdent.serialNo}.
                </span>
                <h2 className="text-base font-extrabold text-slate-900 truncate">{activeCustomer.name}</h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600 mt-0.5 tabular-nums">
                <span>{activeCustomer.phone}</span>
                {activeCustomer.address && <span className="truncate">· {activeCustomer.address}</span>}
                <span className={`font-extrabold ${activeCustomer.due > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  · {lang === 'bn' ? 'পাবো' : 'Due'} {formatMoney(activeCustomer.due)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => openReminder(activeCustomer)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'তাগাদা' : 'Tagada'}</span>
            </button>
            <button
              type="button"
              onClick={() => openEditCustomerModal(activeCustomer)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
            </button>
            <button
              type="button"
              onClick={openCloseAccountModal}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'হিসাব ক্লোজ ও আর্কাইভ' : 'Close & Archive'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowArchiveModal(true)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5" />
              <span>
                {lang === 'bn'
                  ? `আর্কাইভ খাতা (${customerArchives.length})`
                  : `Archive (${customerArchives.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportCustomerExcel(
                  activeCustomer,
                  sales,
                  payments,
                  storeTitle,
                  lang,
                  activeIdent.serialNo
                )
              }
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
            </button>
          </div>
        </div>

        {/* Customer Lifetime Summary Card */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-white border border-rose-200 rounded-2xl p-3 shadow-xs">
            <div className="text-[11px] font-semibold text-slate-500">
              {lang === 'bn' ? 'মোট বাকি ক্রয় (দিলাম)' : 'Total Purchased'}
            </div>
            <div className="mt-1 text-base font-extrabold text-rose-700 tabular-nums">
              {formatMoney(activeCustomer.totalPurchased)}
            </div>
          </div>
          <div className="bg-white border border-emerald-200 rounded-2xl p-3 shadow-xs">
            <div className="text-[11px] font-semibold text-slate-500">
              {lang === 'bn' ? 'মোট জমা (পেলাম)' : 'Total Paid'}
            </div>
            <div className="mt-1 text-base font-extrabold text-emerald-700 tabular-nums">
              {formatMoney(activeCustomer.totalPaid)}
            </div>
          </div>
          <div className="bg-white border border-red-200 rounded-2xl p-3 shadow-xs">
            <div className="text-[11px] font-semibold text-slate-500">
              {lang === 'bn' ? 'বর্তমান বাকি (পাবো)' : 'Current Due'}
            </div>
            <div className={`mt-1 text-base font-extrabold tabular-nums ${activeCustomer.due > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
              {formatMoney(activeCustomer.due)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-xs">
            <div className="text-[11px] font-semibold text-slate-500">
              {lang === 'bn' ? 'চলতি খাতার লেনদেন' : 'Active Cycle Entries'}
            </div>
            <div className="mt-1 text-base font-extrabold text-slate-800 tabular-nums">
              {activeLedgerData.rows.length} {lang === 'bn' ? 'টি' : ''}
            </div>
          </div>
        </div>

        {/* Main 2-Column Workspace: Left = Entry + Confirmation + Tally Ledger | Right = ALWAYS VISIBLE Credit Voucher */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column (7 cols): দিলাম/পেলাম Entry + Receipt Confirmation + Tally Ledger */}
          <div className="lg:col-span-7 space-y-4">
            {/* Screenshot #3 Style Entry Form: দিলাম/বিক্রি পাশে পেলাম */}
            <form onSubmit={handleRecordTallyEntry} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-bold text-slate-800">
                  {lang === 'bn' ? 'নতুন লেনদেন লিখুন (দিলাম / বিক্রি ও পেলাম)' : 'New Transaction (Given / Sale & Received)'}
                </div>
                <div className="text-xs font-extrabold text-rose-800 tabular-nums">
                  {lang === 'bn' ? 'বর্তমান পাবো:' : 'Current Due:'} {formatMoney(activeCustomer.due)}
                </div>
              </div>

              {/* Side-by-side: দিলাম/বিক্রি & পেলাম */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-rose-800 mb-1">
                    ৳ {lang === 'bn' ? 'দিলাম / বিক্রি' : 'Given / Sale'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={dilamInput}
                    onChange={(e) => setDilamInput(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder={lang === 'bn' ? '০ বা 0' : '0.00'}
                    className="w-full min-h-[46px] px-3 rounded-xl border-2 border-rose-200 focus:border-rose-500 focus:outline-none text-base font-bold text-rose-700 tabular-nums bg-rose-50/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-emerald-800 mb-1">
                    ৳ {lang === 'bn' ? 'পেলাম' : 'Received'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={pelamInput}
                    onChange={(e) => setPelamInput(sanitizeFlexDecimalInput(e.target.value))}
                    placeholder={lang === 'bn' ? '০ বা 0' : '0.00'}
                    className="w-full min-h-[46px] px-3 rounded-xl border-2 border-emerald-200 focus:border-emerald-500 focus:outline-none text-base font-bold text-emerald-700 tabular-nums bg-emerald-50/30"
                  />
                </div>
              </div>

              {/* বিবরণ (With Autocomplete from Stock + Purchases) */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className={`relative ${parseFlexNumber(pelamInput) > 0 ? 'sm:col-span-8' : 'sm:col-span-12'}`}>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {lang === 'bn' ? 'বিবরণ (পণ্য বা লেনদেনের নোট)' : 'Description / Items'}
                  </label>
                  <input
                    type="text"
                    value={entryNote}
                    onFocus={() => setNoteFocused(true)}
                    onBlur={() => setTimeout(() => setNoteFocused(false), 180)}
                    onChange={(e) => {
                      setEntryNote(e.target.value);
                      setNoteFocused(true);
                    }}
                    placeholder={lang === 'bn' ? 'যেমন: চাল, তেল, অথবা বাকি পরিশোধ...' : 'e.g. Rice, oil, or payment note...'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm"
                  />
                  {noteFocused && noteSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {noteSuggestions.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onMouseDown={(ev) => ev.preventDefault()}
                          onClick={() => {
                            setEntryNote(item.name);
                            if (!dilamInput && item.price && item.price > 0) {
                              setDilamInput(String(item.price));
                            }
                            setNoteFocused(false);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-semibold text-slate-900 truncate">{item.name}</span>
                          <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                            {item.source === 'stock' && item.price
                              ? `${formatMoney(item.price)}/${item.unit || 'pcs'}`
                              : lang === 'bn'
                              ? 'ক্রয় তালিকা'
                              : 'Purchased'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {parseFlexNumber(pelamInput) > 0 && (
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {lang === 'bn' ? 'জমার মাধ্যম' : 'Method'}
                    </label>
                    <input
                      type="text"
                      list="cust-methods-list"
                      maxLength={40}
                      value={entryMethod}
                      onChange={(e) => setEntryMethod(e.target.value)}
                      placeholder={lang === 'bn' ? 'নগদ / বিকাশ' : 'Cash / bKash'}
                      className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                    />
                  </div>
                )}
              </div>

              {/* Chips row: তারিখ | তাগাদা Toggle | ছবি */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 tabular-nums"
                />

                <button
                  type="button"
                  onClick={() => setTagadaToggle((v) => !v)}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors ${
                    tagadaToggle
                      ? 'bg-rose-700 border-rose-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'তাগাদা' : 'Tagada'}</span>
                  <span
                    className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                      tagadaToggle ? 'bg-white/30 justify-end' : 'bg-slate-300 justify-start'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhotoModalMode({ customer: activeCustomer })}
                  className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{lang === 'bn' ? 'ছবি' : 'Photo'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={savingEntry}
                className="w-full min-h-[44px] rounded-xl bg-rose-700 hover:bg-rose-800 disabled:bg-slate-400 text-white text-sm font-bold transition-colors"
              >
                {savingEntry ? '...' : lang === 'bn' ? 'নিশ্চিত করুন' : 'Confirm Entry'}
              </button>
            </form>

            {/* Screenshot #4 Style Confirmation Card right after saving */}
            {lastReceipt && (
              <div className="bg-white border-2 border-emerald-300 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm">
                <div className="flex flex-col items-center text-center gap-1.5">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">
                    {lang === 'bn' ? 'লেনদেনটি রেকর্ড করা হয়েছে।' : 'Transaction has been recorded.'}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2.5 border-b border-slate-200 pb-2.5">
                    <div className="w-9 h-9 rounded-full overflow-hidden bg-indigo-700 text-white font-bold flex items-center justify-center shrink-0">
                      {lastReceipt.photoUrl ? (
                        <img src={lastReceipt.photoUrl} alt={lastReceipt.customerName} className="w-full h-full object-cover" />
                      ) : (
                        lastReceipt.initials
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{lastReceipt.customerName}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">{lastReceipt.customerPhone}</div>
                    </div>
                  </div>

                  <div className="flex justify-between text-slate-700">
                    <span>{lang === 'bn' ? 'পূর্বের পাবো' : 'Previous Due'}</span>
                    <span className="font-bold text-rose-700 tabular-nums">{formatMoney(lastReceipt.previousDue)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>{lang === 'bn' ? 'দিলাম' : 'Given'}</span>
                    <span className="font-bold text-rose-700 tabular-nums">{formatMoney(lastReceipt.dilam)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>{lang === 'bn' ? 'পেলাম' : 'Received'}</span>
                    <span className="font-bold text-emerald-700 tabular-nums">{formatMoney(lastReceipt.pelam)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-extrabold text-slate-900 border-t border-slate-200 pt-2">
                    <span>{lang === 'bn' ? 'বর্তমান পাবো' : 'Current Due'}</span>
                    <span className="text-rose-700 tabular-nums">{formatMoney(lastReceipt.newDue)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => openReminder(activeCustomer)}
                    className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'লেনদেন রেকর্ড শেয়ার / তাগাদা' : 'Share Receipt'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLastReceipt(null)}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                  >
                    {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                  </button>
                </div>
              </div>
            )}

            {/* Screenshot #2 Style 3-Column Tally Ledger: লেনদেনের বিবরণ | দিলাম | পেলাম */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="p-3.5 sm:p-4 border-b border-slate-200 space-y-2.5 bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => openReminder(activeCustomer)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'তাগাদা মেসেজ পাঠাই' : 'Send Tagada Reminder'}</span>
                </button>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700">
                    {lang === 'bn' ? 'রিপোর্ট শেয়ার' : 'Share Report'}
                  </span>
                  <div className="flex items-center gap-2">
                    {shareReportEnabled && (
                      <button
                        type="button"
                        onClick={handleShareInlineVoucherWA}
                        className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-1"
                      >
                        <Share2 className="w-3 h-3" />
                        <span>WhatsApp</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShareReportEnabled((v) => !v)}
                      aria-label="Toggle share report"
                      className={`w-10 h-5 rounded-full p-0.5 flex items-center transition-colors ${
                        shareReportEnabled ? 'bg-rose-700 justify-end' : 'bg-slate-300 justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-[11px] font-bold text-slate-700">
                      <th className="py-2.5 px-3 text-left">{lang === 'bn' ? 'লেনদেনের বিবরণ' : 'Transaction Details'}</th>
                      <th className="py-2.5 px-3 text-right bg-rose-50/70 w-24 sm:w-28 whitespace-nowrap">{lang === 'bn' ? 'দিলাম' : 'Given'}</th>
                      <th className="py-2.5 px-3 text-right w-24 sm:w-28 whitespace-nowrap">{lang === 'bn' ? 'পেলাম' : 'Received'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeLedgerData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-8 px-4 text-center text-xs text-slate-500">
                          {lang === 'bn' ? 'এখনো কোনো লেনদেন নেই। উপরে দিলাম বা পেলাম থেকে এন্ট্রি করুন।' : 'No transactions yet.'}
                        </td>
                      </tr>
                    ) : (
                      activeLedgerData.rows.map((row) => {
                        const editable = row.kind !== 'opening';
                        return (
                          <tr
                            key={row.id}
                            onClick={() => {
                              if (editable) openEditTransactionModal(row);
                            }}
                            className={`${
                              row.kind === 'opening'
                                ? 'bg-amber-50/50'
                                : 'cursor-pointer hover:bg-slate-50 active:bg-slate-100'
                            } transition-colors`}
                          >
                            <td className="py-3 px-3 align-top">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900">{formatDisplayDate(row.date)}</span>
                                {editable ? (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                    <Edit2 className="w-2.5 h-2.5" />
                                    <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                    {lang === 'bn' ? 'পূর্বের জের' : 'Opening'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5 break-words">{row.description}</div>
                              <span
                                className={`inline-block mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                                  row.runningBalance > 0
                                    ? 'bg-slate-100 text-rose-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {row.runningBalance >= 0
                                  ? `${lang === 'bn' ? 'পাবো' : 'Due'} ${formatMoney(row.runningBalance)}`
                                  : `${lang === 'bn' ? 'জমা' : 'Adv'} ${formatMoney(Math.abs(row.runningBalance))}`}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right align-middle bg-rose-50/40 font-bold text-rose-700 tabular-nums whitespace-nowrap">
                              {row.dilam > 0 ? formatMoney(row.dilam) : ''}
                            </td>
                            <td className="py-3 px-3 text-right align-middle font-bold text-emerald-600 tabular-nums whitespace-nowrap">
                              {row.pelam > 0 ? formatMoney(row.pelam) : ''}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t-2 border-slate-200 font-extrabold text-xs">
                      <td className="py-3 px-3 text-slate-900">{lang === 'bn' ? 'মোট' : 'Total'}</td>
                      <td className="py-3 px-3 text-right bg-rose-50/70 text-rose-700 tabular-nums whitespace-nowrap">
                        {formatMoney(activeLedgerData.totalDilam)}
                      </td>
                      <td className="py-3 px-3 text-right text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatMoney(activeLedgerData.totalPelam)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>

          {/* Right Column (5 cols): ALWAYS VISIBLE Credit Voucher (Screenshot #1 Style) */}
          <div className="lg:col-span-5 space-y-3 lg:sticky lg:top-32">
            <div className="bg-white border-2 border-rose-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 bg-rose-50/70 border-b border-rose-200 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-600 shrink-0" />
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                    {lang === 'bn' ? 'বাকি ভাউচার (Credit Memo)' : 'Credit Voucher'}
                  </h3>
                </div>
                {activeLedgerData.custSales.length > 1 && (
                  <select
                    value={activeInlineSale?.id || ''}
                    onChange={(e) => setSelectedSaleId(e.target.value)}
                    className="min-h-[30px] px-2 rounded-lg border border-rose-200 bg-white text-[11px] font-bold text-slate-800 max-w-[170px]"
                  >
                    {activeLedgerData.custSales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.invoiceNo} ({s.date})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="p-3.5 sm:p-4 space-y-3">
                {/* Printable Credit Voucher Area (80mm Thermal POS proportion matching PNG & Print 1:1) */}
                <div
                  id="voucher-print-area"
                  className="w-full max-w-[340px] mx-auto bg-white border border-slate-300 rounded-xl overflow-hidden text-[11px] text-slate-900 shadow-xs"
                >
                  <div className="h-2 w-full bg-red-600" />
                  <div className="p-4 space-y-3">
                    <StoreMemoHeader
                      store={store}
                      lang={lang}
                      accentTone="red"
                      compact
                      memoLabel={lang === 'bn' ? 'বাকি হিসাব ভাউচার' : 'CREDIT INVOICE'}
                    />

                    <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-600">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div>
                          <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ভাউচার নং' : 'Invoice'}:</span>{' '}
                          <span className="font-mono font-bold text-slate-900">{inlineVoucher.invoiceNo}</span>
                        </div>
                        {inlineVoucher.customerSerialNo && (
                          <div>
                            <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ট্র্যাকিং নং' : 'Serial'}:</span>{' '}
                            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono font-bold text-[10px] text-slate-900">
                              {inlineVoucher.customerSerialNo}
                            </span>
                          </div>
                        )}
                        <div className="break-words">
                          <span className="font-semibold text-slate-800">{lang === 'bn' ? 'কাস্টমার' : 'Customer'}:</span>{' '}
                          <span className="font-bold text-slate-900">{inlineVoucher.customerName}</span>
                        </div>
                        {inlineVoucher.customerPhone && (
                          <div className="tabular-nums">
                            <span className="font-semibold text-slate-800">{lang === 'bn' ? 'মোবাইল' : 'Mobile'}:</span>{' '}
                            {inlineVoucher.customerPhone}
                          </div>
                        )}
                        {inlineVoucher.customerAddress && (
                          <div className="break-words">
                            <span className="font-semibold text-slate-800">{lang === 'bn' ? 'ঠিকানা' : 'Address'}:</span>{' '}
                            {inlineVoucher.customerAddress}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-slate-800">{lang === 'bn' ? 'তারিখ' : 'Date'}:</span> {inlineVoucher.date}
                        </div>
                        <div>{lang === 'bn' ? 'বাকি (Due)' : 'Due'}</div>
                        {inlineVoucher.salesmanName && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{inlineVoucher.salesmanName}</div>
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse border-t border-b border-dashed border-slate-300">
                        <thead>
                          <tr className="text-[11px] font-semibold text-slate-700 border-b border-slate-200">
                            <th className="py-1.5 pr-2 text-left">{lang === 'bn' ? 'পণ্য' : 'Item'}</th>
                            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</th>
                            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'দর' : 'Price'}</th>
                            <th className="py-1.5 px-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'ছাড়' : 'Disc'}</th>
                            <th className="py-1.5 pl-1.5 text-right whitespace-nowrap">{lang === 'bn' ? 'মোট' : 'Total'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inlineVoucher.items.map((item, idx) => (
                            <tr key={idx}>
                              <td className="py-1.5 pr-2 font-medium text-slate-900 break-words">{item.name}</td>
                              <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">
                                {item.qty} {item.unit}
                              </td>
                              <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap">{formatMoney(item.price)}</td>
                              <td className="py-1.5 px-1.5 text-right tabular-nums whitespace-nowrap text-slate-500">
                                {item.itemDiscount ? formatMoney(item.itemDiscount) : '—'}
                              </td>
                              <td className="py-1.5 pl-1.5 text-right font-semibold tabular-nums whitespace-nowrap">{formatMoney(item.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="space-y-1 pt-1">
                      <div className="flex justify-between text-slate-600">
                        <span>{lang === 'bn' ? 'উপ-মোট' : 'Subtotal'}</span>
                        <span className="tabular-nums">{formatMoney(inlineVoucher.subtotal)}</span>
                      </div>
                      {inlineVoucher.discount > 0 && (
                        <div className="flex justify-between text-slate-600">
                          <span>{lang === 'bn' ? 'মোট ছাড়' : 'Discount'}</span>
                          <span className="tabular-nums">-{formatMoney(inlineVoucher.discount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-1">
                        <span>{lang === 'bn' ? 'সর্বমোট বিল' : 'Grand Total'}</span>
                        <span className="tabular-nums">{formatMoney(inlineVoucher.total)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>{lang === 'bn' ? 'জমা / পরিশোধ' : 'Paid'}</span>
                        <span className="tabular-nums">{formatMoney(inlineVoucher.paid)}</span>
                      </div>
                      <div className="flex justify-between text-red-600 font-bold">
                        <span>{lang === 'bn' ? 'এই ভাউচারে বাকি' : 'Invoice Due'}</span>
                        <span className="tabular-nums">{formatMoney(inlineVoucher.due)}</span>
                      </div>
                      <div className="flex justify-between text-xs font-extrabold text-rose-900 border-t border-dashed border-slate-300 pt-1.5">
                        <span>{lang === 'bn' ? 'সর্বমোট পাওনা (খাতা)' : 'Total Ledger Due'}</span>
                        <span className="tabular-nums">{formatMoney(activeCustomer.due)}</span>
                      </div>
                    </div>

                    <div className="text-center pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-500">
                      <div>{lang === 'bn' ? 'আমাদের দোকান থেকে কেনাকাটার জন্য ধন্যবাদ!' : 'Thank you for shopping with us!'}</div>
                      <div className="mt-0.5 text-slate-400">App Developed by SABUJ MAHMUD</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[38px] px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'প্রিন্ট' : 'Print'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadInlineVoucherPng}
                    className="min-h-[38px] px-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'ছবি PNG' : 'PNG'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShareInlineVoucherWA}
                    className="min-h-[38px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modals needed inside Account View */}
        {reminderCustomer && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setReminderCustomer(null)}
          >
            <div
              className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'bn' ? 'তাগাদা মেসেজ পাঠাই' : 'Send Tagada Reminder'}
                </h3>
                <button onClick={() => setReminderCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
              </div>
              <div className="p-5 space-y-4">
                <textarea
                  rows={5}
                  value={reminderText}
                  onChange={(e) => setReminderText(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                />
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(reminderText);
                      onToast(lang === 'bn' ? 'তাগাদা মেসেজ কপি হয়েছে' : 'Copied!');
                    }}
                    className="min-h-[42px] px-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    {lang === 'bn' ? 'কপি' : 'Copy'}
                  </button>
                  <a
                    href={`https://wa.me/${formatPhoneForWA(reminderCustomer.phone)}?text=${encodeURIComponent(reminderText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center"
                  >
                    WhatsApp
                  </a>
                  <a
                    href={`sms:${encodeURIComponent(reminderCustomer.phone)}?body=${encodeURIComponent(reminderText)}`}
                    className="min-h-[42px] px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center"
                  >
                    SMS
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}

        {photoModalMode && (
          <CustomerPhotoModal
            lang={lang}
            customerName={
              photoModalMode === 'form'
                ? cName.trim() || (lang === 'bn' ? 'নতুন কাস্টমার' : 'Customer')
                : photoModalMode.customer.name
            }
            initialPhoto={
              photoModalMode === 'form'
                ? cPhoto
                : resolveCustomerIdentity(store.id, photoModalMode.customer, customers).photoUrl
            }
            onSave={(photo) => {
              if (photoModalMode === 'form') {
                setCPhoto(photo);
              } else {
                saveCustomerMetaOverride(store.id, photoModalMode.customer.id, { photoUrl: photo });
                setMetaVersion((v) => v + 1);
                onToast(
                  lang === 'bn'
                    ? `${photoModalMode.customer.name}-এর ছবি সেভ হয়েছে`
                    : `Photo saved for ${photoModalMode.customer.name}`
                );
              }
              setPhotoModalMode(null);
            }}
            onClose={() => setPhotoModalMode(null)}
          />
        )}

        {/* Edit / Delete Ledger Transaction Modal */}
        {editingTx && (() => {
          const previewSaleTotal =
            editingTx.kind === 'sale'
              ? Number(
                  editSaleItems
                    .reduce((sum, item) => {
                      const gross = (Number(item.qty) || 0) * (Number(item.price) || 0);
                      const disc = Math.max(0, Math.min(gross, Number(item.itemDiscount) || 0));
                      return sum + Math.max(0, gross - disc);
                    }, 0)
                    .toFixed(2)
                )
              : 0;
          const previewSalePaid =
            editingTx.kind === 'sale'
              ? Math.max(0, Math.min(previewSaleTotal, parseFlexNumber(editSalePaid)))
              : 0;
          const previewSaleDue = Math.max(0, Number((previewSaleTotal - previewSalePaid).toFixed(2)));

          return (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => {
                if (!savingTxEdit) setEditingTx(null);
              }}
            >
              <div
                className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {editingTx.kind === 'sale'
                        ? lang === 'bn'
                          ? `লেনদেন / ভাউচার এডিট (${editingTx.sale.invoiceNo})`
                          : `Edit Sale (${editingTx.sale.invoiceNo})`
                        : lang === 'bn'
                        ? 'জমা (পেলাম) লেনদেন এডিট'
                        : 'Edit Payment Entry'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'bn'
                        ? 'তারিখ, পণ্যের পরিমাণ/দর বা টাকার অঙ্ক পরিবর্তন অথবা মুছুন'
                        : 'Modify date, items, amount or delete this transaction'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingTx(null)}
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveEditedTransaction} className="p-5 space-y-4 overflow-y-auto">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'লেনদেনের তারিখ *' : 'Transaction Date *'}
                    </label>
                    <input
                      type="date"
                      required
                      value={editTxDate}
                      onChange={(e) => setEditTxDate(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                    />
                  </div>

                  {editingTx.kind === 'sale' ? (
                    <>
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">
                            {lang === 'bn' ? 'পণ্য ও পরিমাণ তালিকা' : 'Items List'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditSaleItems((prev) => [
                                ...prev,
                                {
                                  productId: 'manual',
                                  name: '',
                                  unit: lang === 'bn' ? 'পিস' : 'pcs',
                                  qty: 1,
                                  qtyText: '1',
                                  price: 0,
                                  priceText: '',
                                  purchasePrice: 0,
                                  itemDiscount: 0,
                                  discountText: '',
                                  total: 0,
                                },
                              ])
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'পণ্য যোগ' : 'Add Item'}</span>
                          </button>
                        </div>

                        <div className="space-y-2">
                          {editSaleItems.map((item, idx) => (
                            <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={item.name}
                                  placeholder={lang === 'bn' ? 'পণ্যের নাম লিখুন' : 'Item name'}
                                  onChange={(e) =>
                                    setEditSaleItems((prev) =>
                                      prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                                    )
                                  }
                                  className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                                />
                                {products.length > 0 && (
                                  <select
                                    value=""
                                    onChange={(e) => {
                                      const picked = products.find((p) => p.id === e.target.value);
                                      if (!picked) return;
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? {
                                                ...row,
                                                productId: picked.id,
                                                name: picked.name,
                                                unit: picked.unit,
                                                price: picked.sellingPrice,
                                                priceText: String(picked.sellingPrice),
                                                purchasePrice: picked.purchasePrice,
                                              }
                                            : row
                                        )
                                      );
                                    }}
                                    className="min-h-[36px] max-w-[110px] px-1.5 rounded-lg border border-slate-200 bg-white text-[11px]"
                                  >
                                    <option value="">{lang === 'bn' ? 'স্টক থেকে' : 'Pick'}</option>
                                    {products.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                {editSaleItems.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setEditSaleItems((prev) => prev.filter((_, i) => i !== idx))}
                                    className="w-8 h-8 rounded-lg hover:bg-red-50 text-red-600 flex items-center justify-center shrink-0"
                                    title={lang === 'bn' ? 'সারি মুছুন' : 'Remove'}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-4 gap-1.5">
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'পরিমাণ' : 'Qty'}</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.qtyText}
                                    onChange={(e) => {
                                      const clean = sanitizeFlexDecimalInput(e.target.value);
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, qtyText: clean, qty: parseFlexNumber(clean) } : row
                                        )
                                      );
                                    }}
                                    placeholder={lang === 'bn' ? 'পরিমাণ' : 'Qty'}
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'একক' : 'Unit'}</span>
                                  <input
                                    type="text"
                                    list="cust-units-list"
                                    maxLength={30}
                                    value={item.unit}
                                    onChange={(e) =>
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row))
                                      )
                                    }
                                    className="w-full min-h-[34px] px-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                                  />
                                </div>
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'দর (৳)' : 'Price'}</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.priceText}
                                    onChange={(e) => {
                                      const clean = sanitizeFlexDecimalInput(e.target.value);
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, priceText: clean, price: parseFlexNumber(clean) } : row
                                        )
                                      );
                                    }}
                                    placeholder="0"
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                                  />
                                </div>
                                <div>
                                  <span className="block text-[10px] text-slate-500">{lang === 'bn' ? 'ছাড় (৳)' : 'Disc'}</span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.discountText}
                                    onChange={(e) => {
                                      const clean = sanitizeFlexDecimalInput(e.target.value);
                                      setEditSaleItems((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, discountText: clean, itemDiscount: parseFlexNumber(clean) } : row
                                        )
                                      );
                                    }}
                                    placeholder="0"
                                    className="w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
                                  />
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'জমা / পরিশোধ (৳)' : 'Paid Amount'}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={editSalePaid}
                            onChange={(e) => setEditSalePaid(sanitizeFlexDecimalInput(e.target.value))}
                            placeholder="0"
                            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-bold text-emerald-700 tabular-nums"
                          />
                        </div>
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col justify-center">
                          <div className="flex justify-between">
                            <span className="text-slate-500">{lang === 'bn' ? 'নতুন বিল:' : 'New Total:'}</span>
                            <span className="font-bold text-slate-900 tabular-nums">{formatMoney(previewSaleTotal)}</span>
                          </div>
                          <div className="flex justify-between mt-0.5">
                            <span className="text-slate-500">{lang === 'bn' ? 'নতুন বাকি:' : 'New Due:'}</span>
                            <span className="font-bold text-rose-700 tabular-nums">{formatMoney(previewSaleDue)}</span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'জমার পরিমাণ (৳) *' : 'Amount *'}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            required
                            value={editPayAmount}
                            onChange={(e) => setEditPayAmount(sanitizeFlexDecimalInput(e.target.value))}
                            placeholder="0"
                            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-bold text-emerald-700 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'মাধ্যম' : 'Method'}
                          </label>
                          <input
                            type="text"
                            list="cust-methods-list"
                            maxLength={40}
                            value={editPayMethod}
                            onChange={(e) => setEditPayMethod(e.target.value)}
                            placeholder={lang === 'bn' ? 'নগদ / বিকাশ' : 'Cash / bKash'}
                            className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'bn' ? 'বিবরণ / নোট' : 'Note'}
                        </label>
                        <input
                          type="text"
                          value={editPayNote}
                          onChange={(e) => setEditPayNote(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                    </>
                  )}

                  <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    {!confirmDeleteTx ? (
                      <button
                        type="button"
                        disabled={savingTxEdit}
                        onClick={() => setConfirmDeleteTx(true)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'লেনদেন মুছুন' : 'Delete Entry'}</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={savingTxEdit}
                          onClick={handleDeleteTransaction}
                          className="min-h-[40px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                        >
                          {lang === 'bn' ? 'নিশ্চিত মুছুন' : 'Confirm Delete'}
                        </button>
                        <button
                          type="button"
                          disabled={savingTxEdit}
                          onClick={() => setConfirmDeleteTx(false)}
                          className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                        >
                          {lang === 'bn' ? 'থাক' : 'Cancel'}
                        </button>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={savingTxEdit}
                      className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white text-xs font-bold"
                    >
                      {savingTxEdit
                        ? '...'
                        : lang === 'bn'
                        ? 'আপডেট সেভ করুন'
                        : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* Close Account Cycle & Archive Modal */}
        {showCloseCycleModal && (() => {
          const payNow =
            closeMode === 'full'
              ? Math.max(0, activeCustomer.due)
              : Math.max(0, Math.min(activeCustomer.due, parseFlexNumber(closePayInput)));
          const carriedPreview = Math.max(0, Number((activeCustomer.due - payNow).toFixed(2)));
          return (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => {
                if (!closingCycle) setShowCloseCycleModal(false);
              }}
            >
              <div
                className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {lang === 'bn' ? 'হিসাব ক্লোজ ও আর্কাইভ' : 'Close & Archive Account'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'bn'
                        ? 'পূর্বের সকল লেনদেন আর্কাইভ খাতায় সংরক্ষিত থাকবে এবং নতুন হিসাব শুরু হবে'
                        : 'Past entries move to Archive and a fresh cycle begins'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCloseCycleModal(false)}
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleConfirmCloseAccountCycle} className="p-5 space-y-4">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                    <span className="text-slate-600 font-semibold">
                      {lang === 'bn' ? 'বর্তমান মোট বাকি:' : 'Current Due:'}
                    </span>
                    <span className="text-base font-extrabold text-rose-700 tabular-nums">
                      {formatMoney(activeCustomer.due)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCloseMode('full');
                        setClosePayInput(String(Math.max(0, activeCustomer.due)));
                      }}
                      className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-bold transition-colors ${
                        closeMode === 'full'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lang === 'bn' ? 'পূর্ণ পরিশোধ (৳0)' : 'Full Settle (৳0)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCloseMode('partial');
                        setClosePayInput('');
                      }}
                      className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-bold transition-colors ${
                        closeMode === 'partial'
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lang === 'bn' ? 'বাকি জের রেখে ক্লোজ' : 'Carry Due Forward'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'bn' ? 'এখন জমা নিলেন (৳)' : 'Settlement Paid'}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={closeMode === 'full'}
                        value={closePayInput}
                        onChange={(e) => setClosePayInput(sanitizeFlexDecimalInput(e.target.value))}
                        placeholder="0"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm font-bold text-emerald-700 disabled:bg-slate-100 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'bn' ? 'ক্লোজ তারিখ' : 'Close Date'}
                      </label>
                      <input
                        type="date"
                        value={closeDateInput}
                        onChange={(e) => setCloseDateInput(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Note (optional)'}
                    </label>
                    <input
                      type="text"
                      value={closeNoteInput}
                      onChange={(e) => setCloseNoteInput(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: মাসিক হিসাব ক্লোজ' : 'e.g. Monthly closing'}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
                    <span className="font-semibold text-amber-900">
                      {lang === 'bn' ? 'নতুন হিসাবে জের বাকি:' : 'New Cycle Opening Due:'}
                    </span>
                    <span className="text-sm font-extrabold text-rose-700 tabular-nums">
                      {formatMoney(carriedPreview)}
                    </span>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCloseCycleModal(false)}
                      className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                    >
                      {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={closingCycle}
                      className="min-h-[42px] px-5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:bg-slate-400 text-white text-xs font-bold"
                    >
                      {closingCycle
                        ? '...'
                        : lang === 'bn'
                        ? 'ক্লোজ ও আর্কাইভ করুন'
                        : 'Confirm Close'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* Archive History Modal */}
        {showArchiveModal && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setShowArchiveModal(false)}
          >
            <div
              className="w-full sm:max-w-lg max-h-[90vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'bn' ? 'আর্কাইভ খাতা (পুরাতন হিসাব)' : 'Archived Ledger Cycles'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {activeCustomer.name} · {customerArchives.length} {lang === 'bn' ? 'টি ক্লোজ করা হিসাব' : 'archived cycles'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowArchiveModal(false)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
                {activeLedgerData.archivedBuckets.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    {lang === 'bn'
                      ? 'এখনো কোনো হিসাব ক্লোজ বা আর্কাইভ করা হয়নি।'
                      : 'No archived account cycles yet.'}
                  </div>
                ) : (
                  activeLedgerData.archivedBuckets.map(({ cycle, txs }) => {
                    const isExpanded = expandedArchiveId === cycle.id;
                    return (
                      <div key={cycle.id} className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50">
                        <div className="p-3.5 space-y-2 bg-white">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 tabular-nums">
                              {lang === 'bn' ? 'ক্লোজ তারিখ:' : 'Closed:'} {formatDisplayDate(cycle.closedDate)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                cycle.closeType === 'full'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {cycle.closeType === 'full'
                                ? lang === 'bn'
                                  ? 'পূর্ণ পরিশোধ'
                                  : 'Settled'
                                : lang === 'bn'
                                ? 'জের বাকি রাখা'
                                : 'Carried Forward'}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                            <div>
                              <span className="text-slate-500 block">{lang === 'bn' ? 'দিলাম' : 'Given'}</span>
                              <span className="font-bold text-rose-700 tabular-nums">{formatMoney(cycle.prevDilam)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">{lang === 'bn' ? 'পেলাম' : 'Received'}</span>
                              <span className="font-bold text-emerald-700 tabular-nums">{formatMoney(cycle.prevPelam)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">{lang === 'bn' ? 'ক্লোজ জমা' : 'Settled Paid'}</span>
                              <span className="font-bold text-slate-900 tabular-nums">{formatMoney(cycle.settlementPaid)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">{lang === 'bn' ? 'জের বাকি' : 'Carried Due'}</span>
                              <span className="font-bold text-red-700 tabular-nums">{formatMoney(cycle.carriedDue)}</span>
                            </div>
                          </div>

                          {cycle.note && (
                            <div className="text-[11px] text-slate-600 italic">“{cycle.note}”</div>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedArchiveId(isExpanded ? null : cycle.id)}
                            className="w-full min-h-[34px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-indigo-700"
                          >
                            {isExpanded
                              ? lang === 'bn'
                                ? 'লেনদেন লুকান'
                                : 'Hide Transactions'
                              : lang === 'bn'
                              ? `আর্কাইভের লেনদেন দেখুন (${txs.length})`
                              : `View Transactions (${txs.length})`}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-slate-200 divide-y divide-slate-200 bg-slate-50 max-h-60 overflow-y-auto">
                            {txs.length === 0 ? (
                              <div className="p-3 text-center text-[11px] text-slate-500">
                                {lang === 'bn' ? 'কোনো আলাদা লেনদেন পাওয়া যায়নি' : 'No transactions in bucket'}
                              </div>
                            ) : (
                              txs.map((tx) => (
                                <div key={tx.id} className="p-2.5 px-3.5 flex items-center justify-between gap-2 text-[11px]">
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-800">{formatDisplayDate(tx.date)}</div>
                                    <div className="text-slate-600 break-words">{tx.description}</div>
                                  </div>
                                  <div className="text-right shrink-0 tabular-nums">
                                    {tx.dilam > 0 && (
                                      <div className="font-bold text-rose-700">+{formatMoney(tx.dilam)}</div>
                                    )}
                                    {tx.pelam > 0 && (
                                      <div className="font-bold text-emerald-700">-{formatMoney(tx.pelam)}</div>
                                    )}
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        <datalist id="cust-units-list">
          {UNITS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        <datalist id="cust-methods-list">
          <option value="নগদ" />
          <option value="বিকাশ" />
          <option value="নগদ মোবাইল" />
          <option value="রকেট" />
          <option value="ব্যাংক" />
          <option value="Cash" />
          <option value="bKash" />
          <option value="Nagad" />
        </datalist>
      </div>
    );
  }

  // =========================================================================
  // CUSTOMER LIST VIEW
  // =========================================================================
  return (
    <div className="space-y-5">
      {/* TallyKhata Pelam / Dilam Header */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-emerald-600 text-white rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-semibold opacity-90">{lang === 'bn' ? 'পেলাম (মোট আদায়)' : 'Received (Pelam)'}</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold tabular-nums">{formatMoney(totalPelam)}</div>
          <div className="mt-1 text-[11px] opacity-85">{lang === 'bn' ? 'নগদ ও বাকি আদায়সহ' : 'Total collected'}</div>
        </div>
        <div className="bg-gradient-to-br from-rose-900 to-red-800 text-white rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-semibold opacity-90">{lang === 'bn' ? 'দিলাম (মোট বাকি পাওনা)' : 'Due Balance (Dilam)'}</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold tabular-nums">{formatMoney(totalDue)}</div>
          <div className="mt-1 text-[11px] opacity-85">
            {customers.filter((c) => c.due > 0).length} {lang === 'bn' ? 'জন কাস্টমারের কাছে পাওনা' : 'customers owe'}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'সিরিয়াল (1, 2...), নাম, মোবাইল বা ঠিকানা দিয়ে খুঁজুন...'
                  : 'Search serial (1, 2...), name, phone or address...'
              }
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <button
            onClick={openAddCustomerModal}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? 'নতুন কাস্টমার' : 'Add Customer'}</span>
          </button>
        </div>

        <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-slate-100 border border-slate-200 gap-1">
          {(
            [
              { id: 'all', bn: 'সকল', en: 'All' },
              { id: 'temp_credit', bn: 'সাময়িক বাকি', en: 'Temporary Due' },
              { id: 'monthly_credit', bn: 'মাসিক / স্থায়ী বাকি', en: 'Monthly / Permanent' },
              { id: 'overdue', bn: 'মেয়াদ উত্তীর্ণ বাকি', en: 'Overdue Due' },
              { id: 'cash', bn: 'নগদ', en: 'Cash' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg whitespace-nowrap transition-colors ${
                filter === tab.id ? 'bg-rose-800 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lang === 'bn' ? tab.bn : tab.en}
            </button>
          ))}
        </div>
      </div>

      {/* Customer List (1., 2., 3., 4.... with Always-Visible Voucher, দিলাম/বিক্রি + পেলাম, তাগাদা) */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'কোনো কাস্টমার পাওয়া যায়নি' : 'No customers found'}
          </div>
        ) : (
          filtered.map((c) => {
            const isOverdue = c.due > 0 && Boolean(c.dueDate && c.dueDate < today);
            const ident = resolveCustomerIdentity(store.id, c, customers);
            const typeLabel =
              c.customerType === 'cash'
                ? lang === 'bn'
                  ? 'নগদ'
                  : 'Cash'
                : c.isTemporary
                ? lang === 'bn'
                  ? 'সাময়িক বাকি'
                  : 'Temporary Due'
                : lang === 'bn'
                ? 'মাসিক/স্থায়ী বাকি'
                : 'Monthly Due';
            return (
              <div
                key={c.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`min-w-[32px] h-8 px-2 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${
                      c.customerType === 'credit'
                        ? 'bg-rose-800 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {ident.serialNo}.
                  </span>
                  <button
                    type="button"
                    onClick={() => setPhotoModalMode({ customer: c })}
                    title={lang === 'bn' ? 'ছবি তুলুন / দেখুন' : 'Take / Update Photo'}
                    className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 border-2 flex items-center justify-center transition-transform hover:scale-105 ${
                      c.customerType === 'credit'
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                  >
                    {ident.photoUrl ? (
                      <img src={ident.photoUrl} alt={c.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-extrabold">{ident.initials}</span>
                    )}
                    <span className="absolute bottom-0 right-0 w-4 h-4 rounded-tl-md bg-slate-900/75 text-white flex items-center justify-center">
                      <Camera className="w-2.5 h-2.5" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      onClick={() => openCustomerAccount(c)}
                      className="text-sm font-bold text-slate-900 hover:text-rose-800 text-left flex items-center gap-1.5 flex-wrap"
                    >
                      <span className="break-words">{c.name}</span>
                      <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                        · {typeLabel}
                      </span>
                      {isOverdue && (
                        <span className="text-[11px] font-bold text-red-600 whitespace-nowrap">
                          · {lang === 'bn' ? 'মেয়াদ উত্তীর্ণ' : 'Overdue'}
                        </span>
                      )}
                    </button>
                    <div className="text-xs text-slate-500 tabular-nums mt-0.5 flex items-center gap-1 flex-wrap">
                      <span>{c.phone}</span>
                      {c.address && (
                        <span className="inline-flex items-center gap-0.5 text-slate-600 break-words">
                          · <MapPin className="w-3 h-3 text-slate-400 shrink-0" /> {c.address}
                        </span>
                      )}
                      {c.due > 0 && c.dueDate ? ` · ${lang === 'bn' ? 'তারিখ' : 'Due'}: ${c.dueDate}` : ''}
                    </div>
                  </div>
                </div>

                {/* Action Controls: দিলাম/বিক্রি + পেলাম side-by-side, Always-Visible ভাউচার, তাগাদা, খাতা */}
                <div className="flex items-center justify-between lg:justify-end gap-1.5 flex-wrap">
                  <div className="text-left lg:text-right mr-2 shrink-0">
                    <div className="text-[10px] text-slate-500">{lang === 'bn' ? 'পাবো (বাকি)' : 'Due'}</div>
                    <div className={`text-sm font-extrabold tabular-nums ${c.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {formatMoney(c.due)}
                    </div>
                  </div>

                  {/* দিলাম / বিক্রি ও পেলাম পাশাপাশি */}
                  <button
                    type="button"
                    onClick={() => openCustomerAccount(c, 'dilam')}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'দিলাম/বিক্রি' : 'Give/Sale'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openCustomerAccount(c, 'pelam')}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'পেলাম' : 'Receive'}</span>
                  </button>

                  {/* ভাউচার সর্বদা ভিজিবল */}
                  <button
                    type="button"
                    onClick={() => openListVoucherModal(c)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Receipt className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'ভাউচার' : 'Voucher'}</span>
                  </button>

                  {/* তাগাদা (টালি মেসেজের পরিবর্তে) */}
                  <button
                    type="button"
                    onClick={() => openReminder(c)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Bell className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'তাগাদা' : 'Tagada'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openCustomerAccount(c)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'খাতা' : 'Ledger'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditCustomerModal(c)}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                    title={lang === 'bn' ? 'তথ্য ও ঠিকানা এডিট' : 'Edit'}
                  >
                    <Edit2 className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tagada Reminder Modal */}
      {reminderCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setReminderCustomer(null)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'তাগাদা মেসেজ পাঠাই' : 'Send Tagada Reminder'}
              </h3>
              <button onClick={() => setReminderCustomer(null)} className="w-8 h-8 rounded-lg hover:bg-slate-100">✕</button>
            </div>
            <div className="p-5 space-y-4">
              <textarea
                rows={5}
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-800"
              />
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(reminderText);
                    onToast(lang === 'bn' ? 'তাগাদা মেসেজ কপি হয়েছে' : 'Copied!');
                  }}
                  className="min-h-[42px] px-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {lang === 'bn' ? 'কপি' : 'Copy'}
                </button>
                <a
                  href={`https://wa.me/${formatPhoneForWA(reminderCustomer.phone)}?text=${encodeURIComponent(reminderText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center"
                >
                  WhatsApp
                </a>
                <a
                  href={`sms:${encodeURIComponent(reminderCustomer.phone)}?body=${encodeURIComponent(reminderText)}`}
                  className="min-h-[42px] px-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center"
                >
                  SMS
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setShowAddModal(false);
            setEditingCustomer(null);
          }}
        >
          <div
            className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {editingCustomer
                  ? lang === 'bn'
                    ? 'কাস্টমারের তথ্য ও ছবি আপডেট'
                    : 'Update Customer Details'
                  : lang === 'bn'
                  ? 'নতুন কাস্টমার যোগ করুন'
                  : 'Add Customer'}
              </h3>
              <button
                onClick={() => {
                  setShowAddModal(false);
                  setEditingCustomer(null);
                }}
                className="w-8 h-8 rounded-lg hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-3.5 overflow-y-auto">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCMode('cash');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'cash', customers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-[11px] font-bold ${cMode === 'cash' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'নগদ' : 'Cash'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCMode('temp_credit');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'credit', customers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-[11px] font-bold ${cMode === 'temp_credit' ? 'bg-amber-600 border-amber-600 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'সাময়িক বাকি' : 'Temp Due'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCMode('monthly_credit');
                    if (!editingCustomer) setCSerial(suggestNextSerialNo(store.id, 'credit', customers));
                  }}
                  className={`min-h-[40px] rounded-xl border text-[11px] font-bold ${cMode === 'monthly_credit' ? 'bg-rose-800 border-rose-800 text-white' : 'border-slate-200 text-slate-700'}`}
                >
                  {lang === 'bn' ? 'মাসিক/স্থায়ী বাকি' : 'Monthly Due'}
                </button>
              </div>

              {/* Photo Capture + Tracking Serial */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-white border border-slate-300 shrink-0 flex items-center justify-center">
                  {cPhoto ? (
                    <img src={cPhoto} alt="Customer" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setPhotoModalMode('form')}
                      className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{cPhoto ? (lang === 'bn' ? 'ছবি বদলান' : 'Retake Photo') : lang === 'bn' ? 'ছবি তুলুন' : 'Take Photo'}</span>
                    </button>
                    {cPhoto && (
                      <button
                        type="button"
                        onClick={() => setCPhoto('')}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        {lang === 'bn' ? 'মুছুন' : 'Remove'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                      {lang === 'bn' ? 'ক্রমিক সিরিয়াল নং:' : 'Serial No:'}
                    </span>
                    <input
                      type="text"
                      value={cSerial}
                      onChange={(e) => setCSerial(e.target.value)}
                      placeholder="1"
                      className="w-24 min-h-[30px] px-2 rounded-lg border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'নাম *' : 'Name *'}</label>
                <input type="text" required value={cName} onChange={(e) => setCName(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'মোবাইল *' : 'Phone *'}</label>
                <input type="tel" required value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="017XXXXXXXX" className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'ঠিকানা (ভাউচারে দেখাবে)' : 'Address (Shown on Voucher)'}</label>
                <input type="text" value={cAddr} onChange={(e) => setCAddr(e.target.value)} placeholder={lang === 'bn' ? 'গ্রাম / মহল্লা / রোড...' : 'Village / Area / Road...'} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              {cMode !== 'cash' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{lang === 'bn' ? 'পরিশোধের তারিখ' : 'Due Date'}</label>
                  <input type="date" value={cDueDate} onChange={(e) => setCDueDate(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm tabular-nums" />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingCustomer(null);
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                  {editingCustomer ? (lang === 'bn' ? 'আপডেট করুন' : 'Update') : lang === 'bn' ? 'সংরক্ষণ' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Capture Modal */}
      {photoModalMode && (
        <CustomerPhotoModal
          lang={lang}
          customerName={
            photoModalMode === 'form'
              ? cName.trim() || (lang === 'bn' ? 'নতুন কাস্টমার' : 'Customer')
              : photoModalMode.customer.name
          }
          initialPhoto={
            photoModalMode === 'form'
              ? cPhoto
              : resolveCustomerIdentity(store.id, photoModalMode.customer, customers).photoUrl
          }
          onSave={(photo) => {
            if (photoModalMode === 'form') {
              setCPhoto(photo);
            } else {
              saveCustomerMetaOverride(store.id, photoModalMode.customer.id, { photoUrl: photo });
              setMetaVersion((v) => v + 1);
              onToast(
                lang === 'bn'
                  ? `${photoModalMode.customer.name}-এর ছবি সেভ হয়েছে`
                  : `Photo saved for ${photoModalMode.customer.name}`
              );
            }
            setPhotoModalMode(null);
          }}
          onClose={() => setPhotoModalMode(null)}
        />
      )}
    </div>
  );
};
