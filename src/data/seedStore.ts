import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { getTodayISO } from '../i18n';
import { StaffMember, StoreConfig, UserRole } from '../types';
import { STORE_BRAND } from '../constants/storeBranding';
import { bnToEnDigits } from '../utils/numberInput';
import {
  ARCHIVE_NOTE_PREFIX,
  CASHBOX_CLOSE_NOTE_PREFIX,
  SYS_CLEAN_START_PREFIX,
  SYS_COOWNER_PREFIX,
  SYS_DEMO_TEMP_PREFIX,
  SYS_PUR_FEED_PREFIX,
} from '../utils/customerArchive';

export function getStoreEmailLists(
  store: Pick<
    StoreConfig,
    'ownerEmail' | 'coOwnerEmails' | 'managerEmails' | 'salesmanEmails' | 'authorizedEmails'
  >
) {
  const ownerLower = (store.ownerEmail || '').trim().toLowerCase();
  const coOwnerEmails = Array.from(
    new Set((store.coOwnerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean))
  ).slice(0, 5);
  const rawManagers = Array.from(
    new Set((store.managerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean))
  );
  const managerEmails = Array.from(new Set([...coOwnerEmails, ...rawManagers])).slice(0, 10);
  const salesmanEmails = Array.from(
    new Set((store.salesmanEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean))
  ).slice(0, 25);
  const authorizedEmails = Array.from(
    new Set(
      [
        ownerLower,
        ...coOwnerEmails,
        ...managerEmails,
        ...salesmanEmails,
        ...(store.authorizedEmails || []).map((e) => (e || '').trim().toLowerCase()),
      ].filter(Boolean)
    )
  ).slice(0, 30);
  const supManagerEmails = Array.from(
    new Set([ownerLower, ...coOwnerEmails, ...managerEmails].filter(Boolean))
  ).slice(0, 10);
  const ownerEmails = Array.from(new Set([ownerLower, ...coOwnerEmails].filter(Boolean))).slice(0, 10);
  return {
    ownerLower,
    coOwnerEmails,
    managerEmails,
    salesmanEmails,
    authorizedEmails,
    supManagerEmails,
    ownerEmails,
  };
}

export function isDummySeedStaffEmail(email: string): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  if (clean === 'manager1.store@gmail.com' || clean === 'manager2.store@gmail.com') return true;
  if (/^sales\d+\.branch\d+@gmail\.com$/.test(clean)) return true;
  return false;
}

export function isDummySeedStaffId(id: string): boolean {
  return id === 'mgr_1' || id === 'mgr_2' || /^sm_[12]_\d+$/.test(id);
}

interface CleanBranchSeedInput {
  storeId: string;
  uid: string;
  ownerEmail: string;
  branchNumber: 1 | 2;
  name: string;
  nameEn: string;
  phone: string;
  address: string;
  area: string;
  ownerPin?: string;
}

const CLEAN_START_VERSION = 'v2';
const CLEAN_START_DOC_ID = `__sys_clean_start_${CLEAN_START_VERSION}`;
const CLEAN_START_STORAGE_PREFIX = `mudi_clean_start_${CLEAN_START_VERSION}_`;

const DEFAULT_ZERO_STOCK_PRODUCTS = [
  { id: 'p1', name: 'মিনিকেট চাল (প্রিমিয়াম)', category: 'rice', unit: 'kg', purchasePrice: 68, sellingPrice: 75, minStock: 25 },
  { id: 'p2', name: 'নাজিরশাইল চাল', category: 'rice', unit: 'kg', purchasePrice: 74, sellingPrice: 82, minStock: 20 },
  { id: 'p3', name: 'দেশি মসুর ডাল', category: 'lentils', unit: 'kg', purchasePrice: 122, sellingPrice: 135, minStock: 10 },
  { id: 'p4', name: 'রূপচাঁদা সয়াবিন তেল (৫ লিটার)', category: 'oil', unit: 'bottle', purchasePrice: 810, sellingPrice: 855, minStock: 5 },
  { id: 'p5', name: 'তীর সয়াবিন তেল (১ লিটার)', category: 'oil', unit: 'litre', purchasePrice: 162, sellingPrice: 172, minStock: 8 },
  { id: 'p6', name: 'লাক্স সাবান (১৫০ গ্রাম)', category: 'soap', unit: 'pcs', purchasePrice: 52, sellingPrice: 60, minStock: 10 },
  { id: 'p7', name: 'সানসিল্ক শ্যাম্পু (১৮০ মি.লি.)', category: 'shampoo', unit: 'bottle', purchasePrice: 175, sellingPrice: 195, minStock: 5 },
  { id: 'p8', name: 'পেপসোডেন্ট টুথপেস্ট (১০০ গ্রাম)', category: 'toothpaste', unit: 'pcs', purchasePrice: 85, sellingPrice: 98, minStock: 6 },
  { id: 'p9', name: 'তীর সাদা চিনি', category: 'sugar', unit: 'kg', purchasePrice: 118, sellingPrice: 128, minStock: 15 },
  { id: 'p10', name: 'এসিআই পিওর লবণ (১ কেজি)', category: 'salt', unit: 'pkt', purchasePrice: 34, sellingPrice: 40, minStock: 10 },
  { id: 'p11', name: 'রাঁধুনি হলুদের গুঁড়া (২০০ গ্রাম)', category: 'spices', unit: 'pkt', purchasePrice: 92, sellingPrice: 105, minStock: 6 },
  { id: 'p12', name: 'অলিম্পিক এনার্জি প্লাস বিস্কুট', category: 'snacks', unit: 'pkt', purchasePrice: 16, sellingPrice: 20, minStock: 12 },
  { id: 'p13', name: 'ইস্পাহানি মির্জাপুর চা পাতা (২০০ গ্রাম)', category: 'others', unit: 'pkt', purchasePrice: 98, sellingPrice: 115, minStock: 5 },
];

function addStoreDocToBatch(
  batch: ReturnType<typeof writeBatch>,
  cfg: CleanBranchSeedInput
) {
  const ts = serverTimestamp();
  const ownerLower = cfg.ownerEmail.trim().toLowerCase();

  batch.set(doc(db, 'stores', cfg.storeId), {
    ownerUid: cfg.uid,
    ownerEmail: ownerLower,
    branchNumber: cfg.branchNumber,
    name: cfg.name,
    nameEn: cfg.nameEn,
    phone: cfg.phone,
    address: cfg.address,
    ownerPin: cfg.ownerPin || '',
    bkashNumber: STORE_BRAND.primaryPhone,
    nagadNumber: STORE_BRAND.secondaryPhone,
    publicPortalEnabled: true,
    seeded: false,
    coOwnerEmails: [],
    managerEmails: [],
    salesmanEmails: [],
    authorizedEmails: [ownerLower],
    createdAt: ts,
    updatedAt: ts,
  });
}

function addCleanBranchSubcollectionsToBatch(
  batch: ReturnType<typeof writeBatch>,
  cfg: CleanBranchSeedInput
) {
  const ts = serverTimestamp();
  const today = getTodayISO(0);
  const ownerLower = cfg.ownerEmail.trim().toLowerCase();
  const authorizedEmails = [ownerLower];

  // Mark store seeded once subcollections commit
  batch.update(doc(db, 'stores', cfg.storeId), {
    seeded: true,
    updatedAt: ts,
  });

  // Public profile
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

  // Private Owner Finance (clean zero starting balance)
  batch.set(doc(db, 'stores', cfg.storeId, 'ownerFinance', 'summary'), {
    ownerUid: cfg.uid,
    ownerEmails: [ownerLower],
    initialCapital: 0,
    addedCapital: 0,
    withdrawnCapital: 0,
    createdAt: ts,
    updatedAt: ts,
  });

  // Product names preserved with stock = 0 (zero dummy stock value)
  DEFAULT_ZERO_STOCK_PRODUCTS.forEach((p) => {
    batch.set(doc(db, 'stores', cfg.storeId, 'products', p.id), {
      ownerUid: cfg.uid,
      name: p.name,
      category: p.category,
      unit: p.unit,
      purchasePrice: p.purchasePrice,
      sellingPrice: p.sellingPrice,
      stock: 0,
      minStock: p.minStock,
      authorizedEmails,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  // Clean-start sentinel note so future visits know this branch was initialized cleanly
  batch.set(doc(db, 'stores', cfg.storeId, 'notes', CLEAN_START_DOC_ID), {
    ownerUid: cfg.uid,
    title: `${SYS_CLEAN_START_PREFIX}${CLEAN_START_VERSION}`,
    content: 'Clean start initialized (zero dummy data, zero-stock product names preserved)',
    date: today,
    done: true,
    authorizedEmails,
    createdAt: ts,
    updatedAt: ts,
  });
}

async function commitOpsSafely(
  ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }>
): Promise<void> {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const slice = ops.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      slice.forEach((op) => batch.update(op.ref, op.data));
      await batch.commit();
    } catch {
      await Promise.allSettled(slice.map((op) => updateDoc(op.ref, op.data)));
    }
  }
}

async function deleteRefsSafely(refs: Array<ReturnType<typeof doc>>): Promise<void> {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const slice = refs.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      slice.forEach((ref) => batch.delete(ref));
      await batch.commit();
    } catch {
      await Promise.allSettled(slice.map((ref) => deleteDoc(ref)));
    }
  }
}

export async function purgeDummyDataOnceForBranch(
  store: StoreConfig,
  ownerUid: string
): Promise<void> {
  if (!store?.id || !ownerUid || store.ownerUid !== ownerUid) return;

  const storageKey = `${CLEAN_START_STORAGE_PREFIX}${store.id}`;
  try {
    if (localStorage.getItem(storageKey) === '1') return;
  } catch {
    // ignore storage errors
  }

  try {
    const sentinelRef = doc(db, 'stores', store.id, 'notes', CLEAN_START_DOC_ID);
    const sentinelSnap = await getDoc(sentinelRef);
    if (sentinelSnap.exists()) {
      try {
        localStorage.setItem(storageKey, '1');
      } catch {
        // ignore
      }
      return;
    }

    const ts = serverTimestamp();
    const today = getTodayISO(0);

    // 1. Delete all dummy transactional records across branch subcollections
    const collectionsToWipe = [
      'purchases',
      'suppliers',
      'sales',
      'publicVouchers',
      'customers',
      'publicCustomers',
      'customerPayments',
      'cashbox',
      'capitalLogs',
    ];

    const deleteRefs: Array<ReturnType<typeof doc>> = [];
    await Promise.all(
      collectionsToWipe.map(async (colName) => {
        try {
          const snap = await getDocs(
            query(collection(db, 'stores', store.id, colName), where('ownerUid', '==', ownerUid))
          );
          snap.docs.forEach((d) => deleteRefs.push(d.ref));
        } catch {
          // skip unreadable collection
        }
      })
    );

    // 2. Delete dummy seeded staff (keep any real staff member the owner granted access to)
    let remainingRealStaff: StaffMember[] = [];
    try {
      const staffSnap = await getDocs(
        query(collection(db, 'stores', store.id, 'staff'), where('ownerUid', '==', ownerUid))
      );
      staffSnap.docs.forEach((d) => {
        const data = d.data() as Partial<StaffMember>;
        if (isDummySeedStaffId(d.id) || isDummySeedStaffEmail(data.email || '')) {
          deleteRefs.push(d.ref);
        } else {
          remainingRealStaff.push({ id: d.id, ...(data as Omit<StaffMember, 'id'>) });
        }
      });
    } catch {
      // ignore
    }

    // 3. Delete dummy & archived transactional notes (preserve system meta/category/co-owner notes)
    try {
      const notesSnap = await getDocs(
        query(collection(db, 'stores', store.id, 'notes'), where('ownerUid', '==', ownerUid))
      );
      notesSnap.docs.forEach((d) => {
        const title = String(d.data().title || '');
        const isDummyNote =
          d.id === 'note_1' ||
          d.id === '__sys_demo_temp_v1' ||
          title.startsWith(SYS_DEMO_TEMP_PREFIX) ||
          title.startsWith(SYS_PUR_FEED_PREFIX) ||
          title.startsWith(ARCHIVE_NOTE_PREFIX) ||
          title.startsWith(CASHBOX_CLOSE_NOTE_PREFIX) ||
          !title.startsWith('__');
        if (isDummyNote) {
          deleteRefs.push(d.ref);
        }
      });
    } catch {
      // ignore
    }

    if (deleteRefs.length > 0) {
      await deleteRefsSafely(deleteRefs);
    }

    // 4. Reset stock = 0 on ALL existing products while keeping every product name intact
    try {
      const prodSnap = await getDocs(
        query(collection(db, 'stores', store.id, 'products'), where('ownerUid', '==', ownerUid))
      );
      const stockZeroOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
      prodSnap.docs.forEach((d) => {
        const currentStock = Number(d.data().stock) || 0;
        if (currentStock !== 0) {
          stockZeroOps.push({
            ref: d.ref,
            data: { stock: 0, updatedAt: ts },
          });
        }
      });
      if (stockZeroOps.length > 0) {
        await commitOpsSafely(stockZeroOps);
      }
    } catch {
      // ignore
    }

    // 5. Reset ownerFinance/summary to clean zero values
    try {
      const ownerLower = (store.ownerEmail || '').trim().toLowerCase();
      const ownerEmails = Array.from(
        new Set([ownerLower, ...(store.coOwnerEmails || []).map((e) => e.trim().toLowerCase())].filter(Boolean))
      ).slice(0, 10);
      await setDoc(
        doc(db, 'stores', store.id, 'ownerFinance', 'summary'),
        {
          ownerUid,
          ownerEmails,
          initialCapital: 0,
          addedCapital: 0,
          withdrawnCapital: 0,
          createdAt: ts,
          updatedAt: ts,
        },
        { merge: true }
      );
    } catch {
      // ignore
    }

    // 6. Clean dummy seeded manager/salesman emails out of parent store doc & subcollections
    const hadDummyEmails =
      (store.managerEmails || []).some(isDummySeedStaffEmail) ||
      (store.salesmanEmails || []).some(isDummySeedStaffEmail) ||
      (store.authorizedEmails || []).some(isDummySeedStaffEmail);

    if (hadDummyEmails) {
      const cleanCoOwners = (store.coOwnerEmails || [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && !isDummySeedStaffEmail(e));
      await syncBranchAccessLists(store.id, ownerUid, store.ownerEmail || '', remainingRealStaff, cleanCoOwners).catch(
        () => {}
      );
    }

    // 7. Clear stale local browser archive caches for this store
    try {
      const keysToClear = [
        `mudi_cust_archive_v1_${store.id}`,
        `mudi_tx_archive_v1_${store.id}`,
        `mudi_cashbox_cycles_v1_${store.id}`,
      ];
      keysToClear.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }

    // 8. Persist clean-start v2 sentinel so future real entries are NEVER wiped
    const cleanAuthEmails = getStoreEmailLists({
      ownerEmail: store.ownerEmail,
      coOwnerEmails: (store.coOwnerEmails || []).filter((e) => !isDummySeedStaffEmail(e)),
      managerEmails: (store.managerEmails || []).filter((e) => !isDummySeedStaffEmail(e)),
      salesmanEmails: (store.salesmanEmails || []).filter((e) => !isDummySeedStaffEmail(e)),
      authorizedEmails: (store.authorizedEmails || []).filter((e) => !isDummySeedStaffEmail(e)),
    }).authorizedEmails;

    await setDoc(sentinelRef, {
      ownerUid,
      title: `${SYS_CLEAN_START_PREFIX}${CLEAN_START_VERSION}`,
      content: 'Dummy data & dummy staff purged once; zero-stock product names preserved',
      date: today,
      done: true,
      authorizedEmails: cleanAuthEmails,
      createdAt: ts,
      updatedAt: ts,
    });

    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore
    }
  } catch (err) {
    console.warn(`Clean start v2 skipped for ${store.id}:`, err);
  }
}

export async function ensureCleanStartForOwnedBranches(
  ownedStores: StoreConfig[],
  ownerUid: string
): Promise<void> {
  if (!ownerUid || ownedStores.length === 0) return;
  await Promise.all(ownedStores.map((st) => purgeDummyDataOnceForBranch(st, ownerUid)));
}

export async function ensureMultiBranchSeeded(
  uid: string,
  rawEmail: string,
  customOwnerPin?: string,
  userRole?: UserRole
): Promise<void> {
  const email = (rawEmail || '').trim().toLowerCase();
  if (!uid || !email) return;
  const cleanPin = bnToEnDigits((customOwnerPin || '').trim());
  const resolvedPin = cleanPin.length >= 4 && cleanPin.length <= 12 ? cleanPin : '';

  const branch1Id = `branch_1_${uid}`;
  const branch2Id = `branch_2_${uid}`;

  let b1DocData: Record<string, unknown> | undefined;
  let b2DocData: Record<string, unknown> | undefined;
  let b1Exists = false;
  let b2Exists = false;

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

      const existingOwned: StoreConfig[] = ownedBranchedDocs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StoreConfig, 'id'>),
      }));
      await ensureCleanStartForOwnedBranches(existingOwned, uid);
      return;
    }

    const isAssignedStaff = staffSnap.docs.some((d) => d.data().ownerUid !== uid);
    if ((isAssignedStaff || userRole === 'co_owner') && ownedBranchedDocs.length === 0) {
      return;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'stores');
  }

  const b1Cfg: CleanBranchSeedInput = {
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
  };

  const b2Cfg: CleanBranchSeedInput = {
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
  };

  try {
    if (!b1Exists || !b2Exists) {
      const storeBatch = writeBatch(db);
      if (!b1Exists) addStoreDocToBatch(storeBatch, b1Cfg);
      if (!b2Exists) addStoreDocToBatch(storeBatch, b2Cfg);
      await storeBatch.commit();
    }

    const needB1Sub = !b1Exists || b1DocData?.seeded !== true;
    const needB2Sub = !b2Exists || b2DocData?.seeded !== true;
    if (needB1Sub || needB2Sub) {
      const subBatch = writeBatch(db);
      if (needB1Sub) addCleanBranchSubcollectionsToBatch(subBatch, b1Cfg);
      if (needB2Sub) addCleanBranchSubcollectionsToBatch(subBatch, b2Cfg);
      await subBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'stores/seedMultiBranch');
  }
}

export async function syncBranchAccessLists(
  storeId: string,
  ownerUid: string,
  ownerEmail: string,
  staffList: StaffMember[],
  explicitCoOwnerEmails?: string[]
): Promise<{ usedLegacyFallback: boolean }> {
  const ownerLower = ownerEmail.trim().toLowerCase();
  const activeStaff = staffList.filter((s) => s.active);
  const coOwnerEmails = Array.from(
    new Set((explicitCoOwnerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean))
  ).slice(0, 5);
  const staffManagers = activeStaff
    .filter((s) => s.role === 'manager')
    .map((s) => s.email.trim().toLowerCase())
    .filter(Boolean);
  const managerEmails = Array.from(new Set([...coOwnerEmails, ...staffManagers])).slice(0, 10);
  const salesmanEmails = Array.from(
    new Set(activeStaff.filter((s) => s.role === 'salesman').map((s) => s.email.trim().toLowerCase()))
  ).slice(0, 25);
  const authorizedEmails = Array.from(
    new Set([ownerLower, ...coOwnerEmails, ...managerEmails, ...salesmanEmails].filter(Boolean))
  ).slice(0, 30);
  const supManagerEmails = Array.from(new Set([ownerLower, ...coOwnerEmails, ...managerEmails])).slice(0, 10);
  const ownerEmails = Array.from(new Set([ownerLower, ...coOwnerEmails])).slice(0, 10);

  const ts = serverTimestamp();
  let usedLegacyFallback = false;

  try {
    await updateDoc(doc(db, 'stores', storeId), {
      coOwnerEmails,
      managerEmails,
      salesmanEmails,
      authorizedEmails,
      updatedAt: ts,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      usedLegacyFallback = true;
      await updateDoc(doc(db, 'stores', storeId), {
        managerEmails: managerEmails.slice(0, 5),
        salesmanEmails: salesmanEmails.slice(0, 25),
        authorizedEmails: authorizedEmails.slice(0, 30),
        updatedAt: ts,
      });
    } else {
      handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}/syncAccess`);
    }
  }

  try {
    await setDoc(
      doc(db, 'stores', storeId, 'notes', '__sys_coowners'),
      {
        ownerUid,
        title: SYS_COOWNER_PREFIX,
        content: JSON.stringify({ emails: coOwnerEmails }).slice(0, 990),
        date: getTodayISO(0),
        done: true,
        authorizedEmails,
        createdAt: ts,
        updatedAt: ts,
      },
      { merge: true }
    );
  } catch {
    // non-fatal system marker write
  }

  const authCols = [
    'staff',
    'products',
    'customers',
    'customerPayments',
    'publicCustomers',
    'sales',
    'publicVouchers',
    'cashbox',
    'notes',
  ];
  const mgrCols = ['suppliers', 'purchases'];
  const callerUid = auth.currentUser?.uid || '';
  const callerEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const isPrimaryCaller = !callerUid || callerUid === ownerUid;

  await Promise.all([
    ...authCols.map(async (colName) => {
      try {
        const qRef = isPrimaryCaller
          ? query(collection(db, 'stores', storeId, colName), where('ownerUid', '==', ownerUid))
          : query(
              collection(db, 'stores', storeId, colName),
              where('authorizedEmails', 'array-contains', callerEmail)
            );
        const snap = await getDocs(qRef);
        const colOps = snap.docs.map((d) => ({
          ref: d.ref,
          data: { authorizedEmails, updatedAt: ts },
        }));
        if (colOps.length > 0) await commitOpsSafely(colOps);
      } catch {
        // skip unreadable collection
      }
    }),
    ...mgrCols.map(async (colName) => {
      try {
        const qRef = isPrimaryCaller
          ? query(collection(db, 'stores', storeId, colName), where('ownerUid', '==', ownerUid))
          : query(
              collection(db, 'stores', storeId, colName),
              where('managerEmails', 'array-contains', callerEmail)
            );
        const snap = await getDocs(qRef);
        const colOps = snap.docs.map((d) => ({
          ref: d.ref,
          data: { managerEmails: supManagerEmails, updatedAt: ts },
        }));
        if (colOps.length > 0) await commitOpsSafely(colOps);
      } catch {
        // skip unreadable collection
      }
    }),
  ]);

  try {
    const ownerOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [
      {
        ref: doc(db, 'stores', storeId, 'ownerFinance', 'summary'),
        data: { ownerEmails, updatedAt: ts },
      },
    ];
    const capQ = isPrimaryCaller
      ? query(collection(db, 'stores', storeId, 'capitalLogs'), where('ownerUid', '==', ownerUid))
      : query(
          collection(db, 'stores', storeId, 'capitalLogs'),
          where('ownerEmails', 'array-contains', callerEmail)
        );
    const capSnap = await getDocs(capQ);
    capSnap.docs.forEach((d) => {
      ownerOps.push({ ref: d.ref, data: { ownerEmails, updatedAt: ts } });
    });
    await commitOpsSafely(ownerOps);
  } catch {
    usedLegacyFallback = true;
  }

  return { usedLegacyFallback };
}

export async function manageBranchCoOwner(params: {
  store: StoreConfig;
  staffList: StaffMember[];
  currentCoOwners: string[];
  targetEmail: string;
  action: 'add' | 'remove';
}): Promise<{ usedLegacyFallback: boolean; nextCoOwners: string[] }> {
  const cleanTarget = params.targetEmail.trim().toLowerCase();
  const base = Array.from(
    new Set(params.currentCoOwners.map((e) => e.trim().toLowerCase()).filter(Boolean))
  );
  const nextCoOwners =
    params.action === 'add'
      ? Array.from(new Set([...base, cleanTarget])).slice(0, 5)
      : base.filter((e) => e !== cleanTarget);

  const res = await syncBranchAccessLists(
    params.store.id,
    params.store.ownerUid,
    params.store.ownerEmail,
    params.staffList,
    nextCoOwners
  );

  return { usedLegacyFallback: res.usedLegacyFallback, nextCoOwners };
}

export async function purgeDummyStaffFromBranch(
  store: StoreConfig,
  staffList: StaffMember[],
  coOwners: string[]
): Promise<void> {
  const dummyRefs = staffList
    .filter((s) => isDummySeedStaffId(s.id) || isDummySeedStaffEmail(s.email))
    .map((s) => doc(db, 'stores', store.id, 'staff', s.id));
  if (dummyRefs.length > 0) {
    await deleteRefsSafely(dummyRefs).catch(() => {});
  }
  const realStaff = staffList.filter(
    (s) => !isDummySeedStaffId(s.id) && !isDummySeedStaffEmail(s.email)
  );
  const cleanCoOwners = Array.from(
    new Set(coOwners.map((e) => e.trim().toLowerCase()).filter((e) => e && !isDummySeedStaffEmail(e)))
  );
  await syncBranchAccessLists(
    store.id,
    store.ownerUid,
    store.ownerEmail || '',
    realStaff,
    cleanCoOwners
  ).catch(() => {});
}
