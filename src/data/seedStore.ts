import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getTodayISO, maskPhone } from '../i18n';
import { StaffMember } from '../types';
import { STORE_BRAND } from '../constants/storeBranding';
import { bnToEnDigits } from '../utils/numberInput';

interface BranchSeedInput {
  storeId: string;
  uid: string;
  ownerEmail: string;
  branchNumber: 1 | 2 | 3;
  name: string;
  nameEn: string;
  phone: string;
  address: string;
  area: string;
  ownerPin?: string;
  initialCapital: number;
  openingCash: number;
  manager: { id: string; name: string; phone: string; email: string };
  salesmen: { id: string; name: string; phone: string; email: string }[];
  supplier: { id: string; name: string; company: string; phone: string; totalAmount: number; paidAmount: number; items: string };
  customers: { id: string; name: string; phone: string; address: string; due: number; totalPurchased: number; totalPaid: number }[];
  sales: {
    id: string;
    date: string;
    voucherType: 'cash' | 'credit';
    customerId: string;
    customerName: string;
    customerPhone: string;
    paymentMethod: 'cash' | 'mobile' | 'due';
    salesmanName: string;
    salesmanEmail: string;
    items: { productId: string; name: string; unit: string; qty: number; price: number; purchasePrice: number; itemDiscount: number; total: number }[];
    total: number;
    paid: number;
    due: number;
  }[];
  stockMultiplier: number;
}

function getBranchEmailLists(cfg: Pick<BranchSeedInput, 'ownerEmail' | 'manager' | 'salesmen'>) {
  const ownerLower = cfg.ownerEmail.trim().toLowerCase();
  const managerEmails = [cfg.manager.email.trim().toLowerCase()];
  const salesmanEmails = cfg.salesmen.map((s) => s.email.trim().toLowerCase());
  const authorizedEmails = Array.from(new Set([ownerLower, ...managerEmails, ...salesmanEmails]));
  const supManagerEmails = Array.from(new Set([ownerLower, ...managerEmails]));
  return { ownerLower, managerEmails, salesmanEmails, authorizedEmails, supManagerEmails };
}

function addStoreDocToBatch(
  batch: ReturnType<typeof writeBatch>,
  cfg: BranchSeedInput
) {
  const ts = serverTimestamp();
  const { ownerLower, managerEmails, salesmanEmails, authorizedEmails } = getBranchEmailLists(cfg);

  batch.set(doc(db, 'stores', cfg.storeId), {
    ownerUid: cfg.uid,
    ownerEmail: ownerLower,
    branchNumber: cfg.branchNumber,
    name: cfg.name,
    nameEn: cfg.nameEn,
    phone: cfg.phone,
    address: cfg.address,
    ownerPin: cfg.ownerPin || '1234',
    bkashNumber: STORE_BRAND.primaryPhone,
    nagadNumber: STORE_BRAND.secondaryPhone,
    publicPortalEnabled: true,
    seeded: false,
    managerEmails,
    salesmanEmails,
    authorizedEmails,
    createdAt: ts,
    updatedAt: ts,
  });
}

function addBranchSubcollectionsToBatch(
  batch: ReturnType<typeof writeBatch>,
  cfg: BranchSeedInput
) {
  const ts = serverTimestamp();
  const today = getTodayISO(0);
  const yesterday = getTodayISO(-1);
  const threeDaysAgo = getTodayISO(-3);
  const fiveDaysAgo = getTodayISO(-5);
  const nextWeek = getTodayISO(5);

  const { authorizedEmails, supManagerEmails } = getBranchEmailLists(cfg);

  // Mark store seeded once subcollections commit
  batch.update(doc(db, 'stores', cfg.storeId), {
    seeded: true,
    updatedAt: ts,
  });

  // 2. Public profile
  batch.set(doc(db, 'stores', cfg.storeId, 'publicProfile', 'info'), {
    ownerUid: cfg.uid,
    name: cfg.name,
    nameEn: cfg.nameEn,
    area: cfg.area,
    bkashNumber: STORE_BRAND.primaryPhone,
    nagadNumber: STORE_BRAND.secondaryPhone,
    publicPortalEnabled: true,
    createdAt: ts,
    updatedAt: ts,
  });

  // 3. Private Owner Finance
  batch.set(doc(db, 'stores', cfg.storeId, 'ownerFinance', 'summary'), {
    ownerUid: cfg.uid,
    initialCapital: cfg.initialCapital,
    addedCapital: 20000,
    withdrawnCapital: 0,
    createdAt: ts,
    updatedAt: ts,
  });

  batch.set(doc(db, 'stores', cfg.storeId, 'capitalLogs', 'cap_1'), {
    ownerUid: cfg.uid,
    date: fiveDaysAgo,
    type: 'add',
    amount: 20000,
    note: `${cfg.name} - নতুন স্টকের জন্য পুঁজি যোগ`,
    createdAt: ts,
    updatedAt: ts,
  });

  // 4. Staff Roster (Manager + Salesmen)
  batch.set(doc(db, 'stores', cfg.storeId, 'staff', cfg.manager.id), {
    ownerUid: cfg.uid,
    storeId: cfg.storeId,
    name: cfg.manager.name,
    phone: cfg.manager.phone,
    email: cfg.manager.email.trim().toLowerCase(),
    role: 'manager',
    active: true,
    authorizedEmails,
    createdAt: ts,
    updatedAt: ts,
  });

  cfg.salesmen.forEach((sm) => {
    batch.set(doc(db, 'stores', cfg.storeId, 'staff', sm.id), {
      ownerUid: cfg.uid,
      storeId: cfg.storeId,
      name: sm.name,
      phone: sm.phone,
      email: sm.email.trim().toLowerCase(),
      role: 'salesman',
      active: true,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  // 5. Products (11 categories)
  const baseProducts = [
    { id: 'p1', name: 'মিনিকেট চাল (প্রিমিয়াম)', category: 'rice', unit: 'kg', purchasePrice: 68, sellingPrice: 75, stock: 120, minStock: 25 },
    { id: 'p2', name: 'নাজিরশাইল চাল', category: 'rice', unit: 'kg', purchasePrice: 74, sellingPrice: 82, stock: 22, minStock: 20 },
    { id: 'p3', name: 'দেশি মসুর ডাল', category: 'lentils', unit: 'kg', purchasePrice: 122, sellingPrice: 135, stock: 45, minStock: 10 },
    { id: 'p4', name: 'রূপচাঁদা সয়াবিন তেল (৫ লিটার)', category: 'oil', unit: 'bottle', purchasePrice: 810, sellingPrice: 855, stock: 14, minStock: 5 },
    { id: 'p5', name: 'তীর সয়াবিন তেল (১ লিটার)', category: 'oil', unit: 'litre', purchasePrice: 162, sellingPrice: 172, stock: 6, minStock: 8 },
    { id: 'p6', name: 'লাক্স সাবান (১৫০ গ্রাম)', category: 'soap', unit: 'pcs', purchasePrice: 52, sellingPrice: 60, stock: 36, minStock: 10 },
    { id: 'p7', name: 'সানসিল্ক শ্যাম্পু (১৮০ মি.লি.)', category: 'shampoo', unit: 'bottle', purchasePrice: 175, sellingPrice: 195, stock: 12, minStock: 5 },
    { id: 'p8', name: 'পেপসোডেন্ট টুথপেস্ট (১০০ গ্রাম)', category: 'toothpaste', unit: 'pcs', purchasePrice: 85, sellingPrice: 98, stock: 22, minStock: 6 },
    { id: 'p9', name: 'তীর সাদা চিনি', category: 'sugar', unit: 'kg', purchasePrice: 118, sellingPrice: 128, stock: 60, minStock: 15 },
    { id: 'p10', name: 'এসিআই পিওর লবণ (১ কেজি)', category: 'salt', unit: 'pkt', purchasePrice: 34, sellingPrice: 40, stock: 42, minStock: 10 },
    { id: 'p11', name: 'রাঁধুনি হলুদের গুঁড়া (২০০ গ্রাম)', category: 'spices', unit: 'pkt', purchasePrice: 92, sellingPrice: 105, stock: 4, minStock: 6 },
    { id: 'p12', name: 'অলিম্পিক এনার্জি প্লাস বিস্কুট', category: 'snacks', unit: 'pkt', purchasePrice: 16, sellingPrice: 20, stock: 50, minStock: 12 },
    { id: 'p13', name: 'ইস্পাহানি মির্জাপুর চা পাতা (২০০ গ্রাম)', category: 'others', unit: 'pkt', purchasePrice: 98, sellingPrice: 115, stock: 19, minStock: 5 },
  ];

  baseProducts.forEach((p) => {
    batch.set(doc(db, 'stores', cfg.storeId, 'products', p.id), {
      ownerUid: cfg.uid,
      name: p.name,
      category: p.category,
      unit: p.unit,
      purchasePrice: p.purchasePrice,
      sellingPrice: p.sellingPrice,
      stock: Math.round(p.stock * cfg.stockMultiplier),
      minStock: p.minStock,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  // 6. Customers
  cfg.customers.forEach((c) => {
    batch.set(doc(db, 'stores', cfg.storeId, 'customers', c.id), {
      ownerUid: cfg.uid,
      name: c.name,
      phone: c.phone,
      address: c.address,
      customerType: 'credit',
      isTemporary: false,
      dueDate: nextWeek,
      totalPurchased: c.totalPurchased,
      totalPaid: c.totalPaid,
      due: c.due,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', cfg.storeId, 'publicCustomers', c.id), {
      ownerUid: cfg.uid,
      name: c.name,
      maskedPhone: maskPhone(c.phone),
      customerType: 'credit',
      dueDate: nextWeek,
      totalPurchased: c.totalPurchased,
      totalPaid: c.totalPaid,
      due: c.due,
      portalPublic: true,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  // 7. Sales
  cfg.sales.forEach((s) => {
    batch.set(doc(db, 'stores', cfg.storeId, 'sales', s.id), {
      ownerUid: cfg.uid,
      invoiceNo: s.id,
      date: s.date,
      voucherType: s.voucherType,
      customerId: s.customerId,
      customerName: s.customerName,
      customerPhone: s.customerPhone,
      paymentMethod: s.paymentMethod,
      mobileInfo: '',
      salesmanName: s.salesmanName,
      salesmanEmail: s.salesmanEmail,
      items: s.items,
      subtotal: s.total,
      itemDiscountTotal: 0,
      extraDiscount: 0,
      discount: 0,
      total: s.total,
      paid: s.paid,
      due: s.due,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'stores', cfg.storeId, 'publicVouchers', s.id), {
      ownerUid: cfg.uid,
      invoiceNo: s.id,
      date: s.date,
      voucherType: s.voucherType,
      customerId: s.customerId,
      customerName: s.customerName,
      paymentMethod: s.paymentMethod,
      items: s.items.map((i) => ({
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        price: i.price,
        itemDiscount: i.itemDiscount,
        total: i.total,
      })),
      subtotal: s.total,
      discount: 0,
      total: s.total,
      paid: s.paid,
      due: s.due,
      portalPublic: true,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  // 8. Supplier & Purchase (Owner + Branch Manager only)
  const supDue = Math.max(0, cfg.supplier.totalAmount - cfg.supplier.paidAmount);
  batch.set(doc(db, 'stores', cfg.storeId, 'suppliers', cfg.supplier.id), {
    ownerUid: cfg.uid,
    name: cfg.supplier.name,
    company: cfg.supplier.company,
    phone: cfg.supplier.phone,
    totalAmount: cfg.supplier.totalAmount,
    paidAmount: cfg.supplier.paidAmount,
    dueAmount: supDue,
    managerEmails: supManagerEmails,
    createdAt: ts,
    updatedAt: ts,
  });
  batch.set(doc(db, 'stores', cfg.storeId, 'purchases', 'pur_1'), {
    ownerUid: cfg.uid,
    date: threeDaysAgo,
    supplierId: cfg.supplier.id,
    supplierName: cfg.supplier.name,
    company: cfg.supplier.company,
    phone: cfg.supplier.phone,
    items: cfg.supplier.items,
    totalAmount: cfg.supplier.totalAmount,
    paidAmount: cfg.supplier.paidAmount,
    dueAmount: supDue,
    managerEmails: supManagerEmails,
    createdAt: ts,
    updatedAt: ts,
  });

  // 9. Cashbox
  batch.set(doc(db, 'stores', cfg.storeId, 'cashbox', 'cb_1'), {
    ownerUid: cfg.uid,
    date: today,
    type: 'in',
    category: 'সকালের ক্যাশ ওপেনিং',
    amount: cfg.openingCash,
    note: `${cfg.name} - দৈনিক ক্যাশ বক্স`,
    authorizedEmails,
    createdAt: ts,
    updatedAt: ts,
  });
  batch.set(doc(db, 'stores', cfg.storeId, 'cashbox', 'cb_2'), {
    ownerUid: cfg.uid,
    date: yesterday,
    type: 'out',
    category: 'দোকান খরচ',
    amount: 350,
    note: 'চা-নাস্তা ও পলিথিন ব্যাগ',
    authorizedEmails,
    createdAt: ts,
    updatedAt: ts,
  });

  // 10. Notes
  batch.set(doc(db, 'stores', cfg.storeId, 'notes', 'note_1'), {
    ownerUid: cfg.uid,
    title: `${cfg.name} - মাল অর্ডার ফর্দ`,
    content: 'মিনিকেট চাল ৩ বস্তা, তীর সয়াবিন ১ লিটার ২ কার্টন, হলুদ গুঁড়া ২০ পিস।',
    date: today,
    done: false,
    authorizedEmails,
    createdAt: ts,
    updatedAt: ts,
  });
}

export async function ensureMultiBranchSeeded(
  uid: string,
  rawEmail: string,
  customOwnerPin?: string
): Promise<void> {
  const email = (rawEmail || '').trim().toLowerCase();
  if (!uid || !email) return;
  const cleanPin = bnToEnDigits((customOwnerPin || '').trim());
  const resolvedPin = cleanPin.length >= 4 && cleanPin.length <= 12 ? cleanPin : '1234';

  const branch1Id = `branch_1_${uid}`;
  const branch2Id = `branch_2_${uid}`;

  let b1DocData: Record<string, unknown> | undefined;
  let b2DocData: Record<string, unknown> | undefined;
  let b1Exists = false;
  let b2Exists = false;

  // Check if user already owns branches or is assigned as manager/salesman
  try {
    const [ownedSnap, staffSnap] = await Promise.all([
      getDocs(query(collection(db, 'stores'), where('ownerUid', '==', uid))),
      getDocs(query(collection(db, 'stores'), where('authorizedEmails', 'array-contains', email))),
    ]);

    const ownedBranchedDocs = ownedSnap.docs.filter((d) => typeof d.data().branchNumber === 'number');
    const b1Doc = ownedBranchedDocs.find((d) => d.id === branch1Id);
    const b2Doc = ownedBranchedDocs.find((d) => d.id === branch2Id);

    b1Exists = Boolean(b1Doc);
    b2Exists = Boolean(b2Doc);
    b1DocData = b1Doc?.data();
    b2DocData = b2Doc?.data();

    const b1Done = b1Exists && b1DocData?.seeded === true;
    const b2Done = b2Exists && b2DocData?.seeded === true;
    if (b1Done && b2Done) {
      // Safe auto-migration if branches still have older template branding or address
      const migrateBatch = writeBatch(db);
      let hasRename = false;
      const renameTs = serverTimestamp();
      const oldB1Names = ['বিসমিল্লাহ মুদি স্টোর — শাখা ১', 'মোস্তফা মুদি স্টোর — শাখা ১'];
      const oldB2Names = ['বিসমিল্লাহ মুদি স্টোর — শাখা ২', 'মোস্তফা মুদি স্টোর — শাখা ২'];
      const b1NeedsUpgrade =
        b1Doc &&
        b1DocData?.ownerUid === uid &&
        (oldB1Names.includes(String(b1DocData?.name || '')) ||
          b1DocData?.address === 'কলেজ রোড, মিরপুর-১০, ঢাকা');
      const b2NeedsUpgrade =
        b2Doc &&
        b2DocData?.ownerUid === uid &&
        (oldB2Names.includes(String(b2DocData?.name || '')) ||
          b2DocData?.address === 'সেক্টর-৭, উত্তরা, ঢাকা');

      if (b1NeedsUpgrade && b1Doc) {
        migrateBatch.update(b1Doc.ref, {
          name: `${STORE_BRAND.nameBn} — শাখা ১`,
          nameEn: `${STORE_BRAND.nameEn} — Branch 1`,
          phone: STORE_BRAND.phonesShort,
          address: STORE_BRAND.addressBn,
          bkashNumber: STORE_BRAND.primaryPhone,
          nagadNumber: STORE_BRAND.secondaryPhone,
          updatedAt: renameTs,
        });
        migrateBatch.update(doc(db, 'stores', branch1Id, 'publicProfile', 'info'), {
          name: `${STORE_BRAND.nameBn} — শাখা ১`,
          nameEn: `${STORE_BRAND.nameEn} — Branch 1`,
          area: 'কাশিমপুর, গাজীপুর সিটি',
          bkashNumber: STORE_BRAND.primaryPhone,
          nagadNumber: STORE_BRAND.secondaryPhone,
          updatedAt: renameTs,
        });
        hasRename = true;
      }
      if (b2NeedsUpgrade && b2Doc) {
        migrateBatch.update(b2Doc.ref, {
          name: `${STORE_BRAND.nameBn} — শাখা ২`,
          nameEn: `${STORE_BRAND.nameEn} — Branch 2`,
          phone: STORE_BRAND.phonesShort,
          address: STORE_BRAND.addressBn,
          bkashNumber: STORE_BRAND.primaryPhone,
          nagadNumber: STORE_BRAND.secondaryPhone,
          updatedAt: renameTs,
        });
        migrateBatch.update(doc(db, 'stores', branch2Id, 'publicProfile', 'info'), {
          name: `${STORE_BRAND.nameBn} — শাখা ২`,
          nameEn: `${STORE_BRAND.nameEn} — Branch 2`,
          area: 'কাশিমপুর, গাজীপুর সিটি',
          bkashNumber: STORE_BRAND.primaryPhone,
          nagadNumber: STORE_BRAND.secondaryPhone,
          updatedAt: renameTs,
        });
        hasRename = true;
      }
      if (hasRename) {
        try {
          await migrateBatch.commit();
        } catch (migErr) {
          console.warn('Store branding migration skipped/deferred:', migErr);
        }
      }
      return;
    }

    // If user doesn't own branches yet AND is already assigned as Manager/Salesman on someone else's branch, do not seed owner branches!
    const isAssignedStaff = staffSnap.docs.some((d) => d.data().ownerUid !== uid);
    if (isAssignedStaff && ownedBranchedDocs.length === 0) {
      return;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'stores');
  }

  const today = getTodayISO(0);
  const yesterday = getTodayISO(-1);
  const threeDaysAgo = getTodayISO(-3);

  const b1Salesmen = [
    { id: 'sm_1_1', name: 'সেলিম মিয়া', phone: '01711-101001', email: 'sales1.branch1@gmail.com' },
    { id: 'sm_1_2', name: 'রফিকুল ইসলাম', phone: '01711-101002', email: 'sales2.branch1@gmail.com' },
    { id: 'sm_1_3', name: 'জাহিদ হাসান', phone: '01711-101003', email: 'sales3.branch1@gmail.com' },
    { id: 'sm_1_4', name: 'কামরুল শেখ', phone: '01711-101004', email: 'sales4.branch1@gmail.com' },
    { id: 'sm_1_5', name: 'আরিফুল হক', phone: '01711-101005', email: 'sales5.branch1@gmail.com' },
    { id: 'sm_1_6', name: 'সুমন আহমেদ', phone: '01711-101006', email: 'sales6.branch1@gmail.com' },
    { id: 'sm_1_7', name: 'নজরুল ইসলাম', phone: '01711-101007', email: 'sales7.branch1@gmail.com' },
    { id: 'sm_1_8', name: 'মামুনুর রশীদ', phone: '01711-101008', email: 'sales8.branch1@gmail.com' },
  ];

  const b1Cfg: BranchSeedInput = {
    storeId: branch1Id,
    uid,
    ownerEmail: email,
    branchNumber: 1,
    name: `${STORE_BRAND.nameBn} — শাখা ১`,
    nameEn: `${STORE_BRAND.nameEn} — Branch 1`,
    phone: STORE_BRAND.phonesShort,
    address: STORE_BRAND.addressBn,
    area: 'কাশিমপুর, গাজীপুর সিটি',
    ownerPin: resolvedPin,
    initialCapital: 180000,
    openingCash: 6500,
    manager: {
      id: 'mgr_1',
      name: 'মোঃ তারিকুল ইসলাম (ম্যানেজার-১)',
      phone: '01711-900001',
      email: 'manager1.store@gmail.com',
    },
    salesmen: b1Salesmen,
    supplier: {
      id: 'sup_1',
      name: 'আব্দুল করিম',
      company: 'সিটি গ্রুপ ডিলার (তীর) - মিরপুর',
      phone: '01755-443322',
      totalAmount: 22500,
      paidAmount: 18000,
      items: 'মিনিকেট চাল ৩ বস্তা, তীর সয়াবিন তেল ২ কার্টন, চিনি ৫০ কেজি',
    },
    customers: [
      { id: 'c1', name: 'মোঃ রহিম উদ্দিন', phone: '01712345678', address: 'ব্লক-বি, মিরপুর-১০', totalPurchased: 1020, totalPaid: 320, due: 700 },
      { id: 'c2', name: 'সালমা বেগম', phone: '01819876543', address: 'সেনপাড়া পর্বতা', totalPurchased: 980, totalPaid: 500, due: 480 },
    ],
    sales: [
      {
        id: 'INV-1001',
        date: today,
        voucherType: 'cash',
        customerId: 'cash_walkin',
        customerName: 'নগদ কাস্টমার',
        customerPhone: '',
        paymentMethod: 'cash',
        salesmanName: b1Salesmen[0].name,
        salesmanEmail: b1Salesmen[0].email,
        items: [
          { productId: 'p1', name: 'মিনিকেট চাল (প্রিমিয়াম)', unit: 'kg', qty: 5, price: 75, purchasePrice: 68, itemDiscount: 0, total: 375 },
          { productId: 'p4', name: 'রূপচাঁদা সয়াবিন তেল (৫ লিটার)', unit: 'bottle', qty: 1, price: 855, purchasePrice: 810, itemDiscount: 0, total: 855 },
        ],
        total: 1230,
        paid: 1230,
        due: 0,
      },
      {
        id: 'INV-1002',
        date: threeDaysAgo,
        voucherType: 'credit',
        customerId: 'c1',
        customerName: 'মোঃ রহিম উদ্দিন',
        customerPhone: '01712345678',
        paymentMethod: 'due',
        salesmanName: b1Salesmen[1].name,
        salesmanEmail: b1Salesmen[1].email,
        items: [
          { productId: 'p1', name: 'মিনিকেট চাল (প্রিমিয়াম)', unit: 'kg', qty: 10, price: 75, purchasePrice: 68, itemDiscount: 0, total: 750 },
          { productId: 'p3', name: 'দেশি মসুর ডাল', unit: 'kg', qty: 2, price: 135, purchasePrice: 122, itemDiscount: 0, total: 270 },
        ],
        total: 1020,
        paid: 320,
        due: 700,
      },
      {
        id: 'INV-1003',
        date: yesterday,
        voucherType: 'credit',
        customerId: 'c2',
        customerName: 'সালমা বেগম',
        customerPhone: '01819876543',
        paymentMethod: 'due',
        salesmanName: b1Salesmen[0].name,
        salesmanEmail: b1Salesmen[0].email,
        items: [
          { productId: 'p4', name: 'রূপচাঁদা সয়াবিন তেল (৫ লিটার)', unit: 'bottle', qty: 1, price: 855, purchasePrice: 810, itemDiscount: 0, total: 855 },
          { productId: 'p10', name: 'এসিআই পিওর লবণ (১ কেজি)', unit: 'pkt', qty: 3, price: 42, purchasePrice: 36, itemDiscount: 1, total: 125 },
        ],
        total: 980,
        paid: 500,
        due: 480,
      },
    ],
    stockMultiplier: 1,
  };

  const b2Salesmen = [
    { id: 'sm_2_1', name: 'শহীদুল ইসলাম', phone: '01811-202001', email: 'sales1.branch2@gmail.com' },
    { id: 'sm_2_2', name: 'ফয়সাল মাহমুদ', phone: '01811-202002', email: 'sales2.branch2@gmail.com' },
    { id: 'sm_2_3', name: 'তানভীর আহমেদ', phone: '01811-202003', email: 'sales3.branch2@gmail.com' },
    { id: 'sm_2_4', name: 'মাসুদ রানা', phone: '01811-202004', email: 'sales4.branch2@gmail.com' },
    { id: 'sm_2_5', name: 'হাসিবুল হক', phone: '01811-202005', email: 'sales5.branch2@gmail.com' },
    { id: 'sm_2_6', name: 'ইব্রাহিম খলিল', phone: '01811-202006', email: 'sales6.branch2@gmail.com' },
    { id: 'sm_2_7', name: 'সোহেল রানা', phone: '01811-202007', email: 'sales7.branch2@gmail.com' },
  ];

  const b2Cfg: BranchSeedInput = {
    storeId: branch2Id,
    uid,
    ownerEmail: email,
    branchNumber: 2,
    name: `${STORE_BRAND.nameBn} — শাখা ২`,
    nameEn: `${STORE_BRAND.nameEn} — Branch 2`,
    phone: STORE_BRAND.phonesShort,
    address: STORE_BRAND.addressBn,
    area: 'কাশিমপুর, গাজীপুর সিটি',
    ownerPin: resolvedPin,
    initialCapital: 140000,
    openingCash: 4800,
    manager: {
      id: 'mgr_2',
      name: 'মোঃ কামাল হোসেন (ম্যানেজার-২)',
      phone: '01811-900002',
      email: 'manager2.store@gmail.com',
    },
    salesmen: b2Salesmen,
    supplier: {
      id: 'sup_2',
      name: 'হাবিবুর রহমান',
      company: 'মেঘনা গ্রুপ ডিলার (ফ্রেশ) - উত্তরা',
      phone: '01855-778899',
      totalAmount: 16400,
      paidAmount: 12400,
      items: 'নাজিরশাইল চাল ২ বস্তা, ফ্রেশ চিনি ৪০ কেজি, লাক্স সাবান ও শ্যাম্পু',
    },
    customers: [
      { id: 'c2_1', name: 'আনোয়ার হোসেন', phone: '01912556677', address: 'রোড-১২, সেক্টর-৭', totalPurchased: 742, totalPaid: 200, due: 542 },
    ],
    sales: [
      {
        id: 'INV-2001',
        date: today,
        voucherType: 'cash',
        customerId: 'cash_walkin',
        customerName: 'নগদ কাস্টমার',
        customerPhone: '',
        paymentMethod: 'cash',
        salesmanName: b2Salesmen[0].name,
        salesmanEmail: b2Salesmen[0].email,
        items: [
          { productId: 'p2', name: 'নাজিরশাইল চাল', unit: 'kg', qty: 10, price: 82, purchasePrice: 74, itemDiscount: 0, total: 820 },
          { productId: 'p6', name: 'লাক্স সাবান (১৫০ গ্রাম)', unit: 'pcs', qty: 3, price: 60, purchasePrice: 52, itemDiscount: 0, total: 180 },
        ],
        total: 1000,
        paid: 1000,
        due: 0,
      },
      {
        id: 'INV-2002',
        date: yesterday,
        voucherType: 'credit',
        customerId: 'c2_1',
        customerName: 'আনোয়ার হোসেন',
        customerPhone: '01912556677',
        paymentMethod: 'due',
        salesmanName: b2Salesmen[2].name,
        salesmanEmail: b2Salesmen[2].email,
        items: [
          { productId: 'p9', name: 'তীর সাদা চিনি', unit: 'kg', qty: 4, price: 128, purchasePrice: 118, itemDiscount: 0, total: 512 },
          { productId: 'p13', name: 'ইস্পাহানি মির্জাপুর চা পাতা (২০০ গ্রাম)', unit: 'pkt', qty: 2, price: 115, purchasePrice: 98, itemDiscount: 0, total: 230 },
        ],
        total: 742,
        paid: 200,
        due: 542,
      },
    ],
    stockMultiplier: 0.75,
  };

  try {
    // Step 1: Create missing parent store docs FIRST so isStoreOwner(storeId) rules can read them
    if (!b1Exists || !b2Exists) {
      const storeBatch = writeBatch(db);
      if (!b1Exists) addStoreDocToBatch(storeBatch, b1Cfg);
      if (!b2Exists) addStoreDocToBatch(storeBatch, b2Cfg);
      await storeBatch.commit();
    }

    // Step 2: Populate subcollections for any branch not yet marked seeded
    const needB1Sub = !b1Exists || b1DocData?.seeded !== true;
    const needB2Sub = !b2Exists || b2DocData?.seeded !== true;
    if (needB1Sub || needB2Sub) {
      const subBatch = writeBatch(db);
      if (needB1Sub) addBranchSubcollectionsToBatch(subBatch, b1Cfg);
      if (needB2Sub) addBranchSubcollectionsToBatch(subBatch, b2Cfg);
      await subBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'stores/seedMultiBranch');
  }
}

export async function createThirdBranch(
  uid: string,
  ownerEmail: string,
  name: string,
  nameEn: string,
  phone: string,
  address: string
): Promise<string> {
  const storeId = `branch_3_${uid}`;
  const cfg: BranchSeedInput = {
    storeId,
    uid,
    ownerEmail,
    branchNumber: 3,
    name: name.trim() || `${STORE_BRAND.nameBn} — শাখা ৩`,
    nameEn: nameEn.trim() || `${STORE_BRAND.nameEn} — Branch 3`,
    phone: phone.trim() || STORE_BRAND.phonesShort,
    address: address.trim() || STORE_BRAND.addressBn,
    area: address.trim() || 'কাশিমপুর, গাজীপুর সিটি',
    initialCapital: 100000,
    openingCash: 3000,
    manager: {
      id: 'mgr_3',
      name: 'ম্যানেজার — শাখা ৩',
      phone: '01911-900003',
      email: 'manager3.store@gmail.com',
    },
    salesmen: [],
    supplier: {
      id: 'sup_3',
      name: 'সাপ্লায়ার — শাখা ৩',
      company: 'প্রাথমিক ডিলার',
      phone: '01955-112233',
      totalAmount: 10000,
      paidAmount: 10000,
      items: 'প্রারম্ভিক চাল, ডাল ও তেল স্টক',
    },
    customers: [],
    sales: [],
    stockMultiplier: 0.5,
  };

  try {
    // Step 1: Create parent store doc first so isStoreOwner(storeId) succeeds for subcollections
    const storeBatch = writeBatch(db);
    addStoreDocToBatch(storeBatch, cfg);
    await storeBatch.commit();

    // Step 2: Populate subcollections and mark seeded: true
    const subBatch = writeBatch(db);
    addBranchSubcollectionsToBatch(subBatch, cfg);
    await subBatch.commit();

    return storeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${storeId}`);
  }
}

export async function syncBranchAccessLists(
  storeId: string,
  ownerUid: string,
  ownerEmail: string,
  staffList: StaffMember[]
): Promise<void> {
  const ownerLower = ownerEmail.trim().toLowerCase();
  const activeStaff = staffList.filter((s) => s.active);
  const managerEmails = Array.from(
    new Set(activeStaff.filter((s) => s.role === 'manager').map((s) => s.email.trim().toLowerCase()))
  ).slice(0, 5);
  const salesmanEmails = Array.from(
    new Set(activeStaff.filter((s) => s.role === 'salesman').map((s) => s.email.trim().toLowerCase()))
  ).slice(0, 25);
  const authorizedEmails = Array.from(new Set([ownerLower, ...managerEmails, ...salesmanEmails])).slice(0, 30);
  const supManagerEmails = Array.from(new Set([ownerLower, ...managerEmails])).slice(0, 10);

  const ts = serverTimestamp();
  const batch = writeBatch(db);

  batch.update(doc(db, 'stores', storeId), {
    managerEmails,
    salesmanEmails,
    authorizedEmails,
    updatedAt: ts,
  });

  const authCols = ['staff', 'products', 'customers', 'customerPayments', 'publicCustomers', 'sales', 'publicVouchers', 'cashbox', 'notes'];
  const mgrCols = ['suppliers', 'purchases'];

  await Promise.all([
    ...authCols.map(async (colName) => {
      const snap = await getDocs(
        query(collection(db, 'stores', storeId, colName), where('ownerUid', '==', ownerUid))
      );
      snap.docs.forEach((d) => {
        batch.update(d.ref, { authorizedEmails, updatedAt: ts });
      });
    }),
    ...mgrCols.map(async (colName) => {
      const snap = await getDocs(
        query(collection(db, 'stores', storeId, colName), where('ownerUid', '==', ownerUid))
      );
      snap.docs.forEach((d) => {
        batch.update(d.ref, { managerEmails: supManagerEmails, updatedAt: ts });
      });
    }),
  ]);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/syncAccess`);
  }
}
