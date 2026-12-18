export type Language = 'bn' | 'en';

export type UserRole = 'owner' | 'co_owner' | 'manager' | 'salesman';

export type TabId =
  | 'dashboard'
  | 'pos'
  | 'customers'
  | 'cashbox'
  | 'inventory'
  | 'purchases'
  | 'notes'
  | 'qr'
  | 'expenses'
  | 'owner'
  | 'staff'
  | 'reports';

export interface StoreConfig {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  branchNumber: 1 | 2;
  name: string;
  nameEn?: string;
  phone: string;
  address: string;
  ownerPin: string;
  bkashNumber?: string;
  nagadNumber?: string;
  publicPortalEnabled: boolean;
  seeded?: boolean;
  coOwnerEmails?: string[];
  managerEmails: string[];
  salesmanEmails: string[];
  authorizedEmails: string[];
}

export interface StaffMember {
  id: string;
  ownerUid: string;
  storeId: string;
  name: string;
  phone: string;
  email: string;
  role: 'manager' | 'salesman';
  active: boolean;
  authorizedEmails: string[];
}

export interface UserProfile {
  uid: string;
  name: string;
  phone: string;
  email: string;
  role: UserRole;
  branchNumber?: 1 | 2;
  ownerEmail?: string;
  approved: boolean;
}

export interface ApprovalRequest {
  id: string;
  uid: string;
  name: string;
  phone: string;
  email: string;
  role: 'co_owner' | 'manager' | 'salesman';
  branchNumber: 1 | 2;
  ownerEmail: string;
  ownerUid: string;
  storeId: string;
  status: 'pending' | 'approved' | 'rejected';
  approvalCode: string;
  codeVerified: boolean;
}

export interface PublicProfile {
  ownerUid: string;
  name: string;
  nameEn?: string;
  area?: string;
  bkashNumber?: string;
  nagadNumber?: string;
  publicPortalEnabled: boolean;
}

export interface OwnerFinance {
  ownerUid: string;
  initialCapital: number;
  addedCapital: number;
  withdrawnCapital: number;
  ownerEmails?: string[];
}

export interface CapitalLog {
  id: string;
  ownerUid: string;
  date: string;
  type: 'add' | 'withdraw';
  amount: number;
  note?: string;
  ownerEmails?: string[];
}

export interface Product {
  id: string;
  ownerUid: string;
  name: string;
  category: string;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
  stock: number;
  minStock: number;
  authorizedEmails?: string[];
}

export interface Customer {
  id: string;
  ownerUid: string;
  name: string;
  phone: string;
  address?: string;
  serialNo?: string;
  photoUrl?: string;
  customerType: 'cash' | 'credit';
  isTemporary: boolean;
  dueDate?: string;
  totalPurchased: number;
  totalPaid: number;
  due: number;
  authorizedEmails?: string[];
}

export interface PublicCustomer {
  id: string;
  ownerUid: string;
  name: string;
  maskedPhone: string;
  customerType: 'cash' | 'credit';
  dueDate?: string;
  totalPurchased: number;
  totalPaid: number;
  due: number;
  portalPublic: boolean;
  authorizedEmails?: string[];
}

export interface CustomerPayment {
  id: string;
  ownerUid: string;
  customerId: string;
  customerName: string;
  date: string;
  amount: number;
  paymentType: 'lump' | 'partial';
  method: string;
  note?: string;
  authorizedEmails?: string[];
}

export interface SaleItem {
  productId: string;
  name: string;
  unit: string;
  qty: number;
  price: number;
  purchasePrice: number;
  itemDiscount: number;
  total: number;
}

export interface Sale {
  id: string;
  ownerUid: string;
  invoiceNo: string;
  date: string;
  voucherType: 'cash' | 'credit';
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerSerialNo?: string;
  paymentMethod: 'cash' | 'mobile' | 'due';
  mobileInfo?: string;
  salesmanName?: string;
  salesmanEmail?: string;
  items: SaleItem[];
  subtotal: number;
  itemDiscountTotal: number;
  extraDiscount: number;
  discount: number;
  total: number;
  paid: number;
  due: number;
  authorizedEmails?: string[];
}

export interface PublicVoucher {
  id: string;
  ownerUid: string;
  invoiceNo: string;
  date: string;
  voucherType: 'cash' | 'credit';
  customerId: string;
  customerName: string;
  paymentMethod: 'cash' | 'mobile' | 'due';
  items: {
    name: string;
    unit: string;
    qty: number;
    price: number;
    itemDiscount: number;
    total: number;
  }[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  due: number;
  portalPublic: boolean;
  authorizedEmails?: string[];
}

export interface Supplier {
  id: string;
  ownerUid: string;
  name: string;
  company: string;
  phone: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  managerEmails?: string[];
}

export interface Purchase {
  id: string;
  ownerUid: string;
  date: string;
  supplierId: string;
  supplierName: string;
  company: string;
  phone: string;
  items: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  managerEmails?: string[];
}

export interface CashboxEntry {
  id: string;
  ownerUid: string;
  date: string;
  type: 'in' | 'out';
  category: string;
  amount: number;
  note?: string;
  authorizedEmails?: string[];
}

export interface BusinessNote {
  id: string;
  ownerUid: string;
  title: string;
  content: string;
  date: string;
  done: boolean;
  authorizedEmails?: string[];
}

export interface BranchSnapshot {
  store: StoreConfig;
  staff: StaffMember[];
  products: Product[];
  customers: Customer[];
  payments: CustomerPayment[];
  sales: Sale[];
  suppliers: Supplier[];
  purchases: Purchase[];
  cashbox: CashboxEntry[];
  notes: BusinessNote[];
  ownerFinance: OwnerFinance | null;
  capitalLogs: CapitalLog[];
}
