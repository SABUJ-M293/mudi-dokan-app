import { BranchSnapshot } from '../types';
import { getTodayISO } from '../i18n';

export type CashboxOutKind = 'daily_expense' | 'monthly_expense' | 'capital_out';

export function classifyCashboxOutKind(category: string): CashboxOutKind {
  const rawCat = (category || '').trim();
  if (rawCat.startsWith('[মাসিক খরচ]')) return 'monthly_expense';
  if (rawCat.startsWith('[মূলধন আউট]') || rawCat.startsWith('[ক্যাশ আউট]')) return 'capital_out';
  if (rawCat.startsWith('[দৈনিক খরচ]')) return 'daily_expense';
  if (rawCat.includes('মূলধন') || rawCat.includes('ক্যাশ আউট') || rawCat.includes('উত্তোলন')) {
    return 'capital_out';
  }
  return 'daily_expense';
}

export interface BranchFinancialSummary {
  todaySalesTotal: number;
  todaySalesCash: number;
  todaySalesDue: number;
  todaySalesCount: number;
  totalSales: number;
  totalSalesCash: number;
  totalSalesDue: number;
  totalPurchases: number;
  totalPurchasePaid: number;
  totalPurchaseDue: number;
  totalCOGS: number;
  grossProfit: number;
  dailyExpenses: number;
  monthlyExpenses: number;
  totalShopExpenses: number;
  capitalOutTotal: number;
  netProfit: number;
  salesCash: number;
  dueCollections: number;
  manualCashIn: number;
  manualCashOut: number;
  cashBalance: number;
  inventoryCostValue: number;
  inventoryRetailValue: number;
  totalStockUnits: number;
  totalProductCount: number;
  lowStockCount: number;
  customerReceivable: number;
  dueCustomerCount: number;
  supplierPayable: number;
  initialCapital: number;
  addedCapital: number;
  withdrawnCapital: number;
  netInvestedCapital: number;
  netBusinessEquity: number;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export function computeBranchFinancials(
  b: Pick<
    BranchSnapshot,
    'products' | 'customers' | 'sales' | 'payments' | 'suppliers' | 'purchases' | 'cashbox' | 'ownerFinance'
  >,
  todayISO?: string
): BranchFinancialSummary {
  const today = todayISO || getTodayISO(0);

  const todaySalesList = b.sales.filter((s) => s.date === today);
  const todaySalesTotal = round2(todaySalesList.reduce((a, s) => a + (Number(s.total) || 0), 0));
  const todaySalesCash = round2(todaySalesList.reduce((a, s) => a + (Number(s.paid) || 0), 0));
  const todaySalesDue = round2(todaySalesList.reduce((a, s) => a + (Number(s.due) || 0), 0));
  const todaySalesCount = todaySalesList.length;

  const totalSales = round2(b.sales.reduce((a, s) => a + (Number(s.total) || 0), 0));
  const totalSalesCash = round2(b.sales.reduce((a, s) => a + (Number(s.paid) || 0), 0));
  const totalSalesDue = round2(b.sales.reduce((a, s) => a + (Number(s.due) || 0), 0));

  const totalPurchases = round2(b.purchases.reduce((a, p) => a + (Number(p.totalAmount) || 0), 0));
  const totalPurchasePaid = round2(b.purchases.reduce((a, p) => a + (Number(p.paidAmount) || 0), 0));
  const totalPurchaseDue = round2(b.purchases.reduce((a, p) => a + (Number(p.dueAmount) || 0), 0));

  const prodMap = new Map(b.products.map((p) => [p.id, p]));
  const totalCOGS = round2(
    b.sales.reduce(
      (sum, s) =>
        sum +
        s.items.reduce((itemSum, item) => {
          const itemCost =
            Number(item.purchasePrice) > 0
              ? Number(item.purchasePrice)
              : Number(prodMap.get(item.productId)?.purchasePrice) || 0;
          return itemSum + itemCost * (Number(item.qty) || 0);
        }, 0),
      0
    )
  );
  const grossProfit = round2(totalSales - totalCOGS);

  let dailyExpenses = 0;
  let monthlyExpenses = 0;
  let capitalOutTotal = 0;
  let manualCashIn = 0;
  let manualCashOut = 0;

  b.cashbox.forEach((entry) => {
    const amt = Number(entry.amount) || 0;
    if (entry.type === 'in') {
      manualCashIn += amt;
    } else if (entry.type === 'out') {
      manualCashOut += amt;
      const kind = classifyCashboxOutKind(entry.category || '');
      if (kind === 'monthly_expense') monthlyExpenses += amt;
      else if (kind === 'capital_out') capitalOutTotal += amt;
      else dailyExpenses += amt;
    }
  });

  dailyExpenses = round2(dailyExpenses);
  monthlyExpenses = round2(monthlyExpenses);
  capitalOutTotal = round2(capitalOutTotal);
  manualCashIn = round2(manualCashIn);
  manualCashOut = round2(manualCashOut);

  const totalShopExpenses = round2(dailyExpenses + monthlyExpenses);
  const netProfit = round2(grossProfit - totalShopExpenses);

  const salesCash = totalSalesCash;
  const dueCollections = round2(b.payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const cashBalance = round2(salesCash + dueCollections + manualCashIn - manualCashOut);

  const inventoryCostValue = round2(
    b.products.reduce(
      (a, p) => a + Math.max(0, Number(p.stock) || 0) * Math.max(0, Number(p.purchasePrice) || 0),
      0
    )
  );
  const inventoryRetailValue = round2(
    b.products.reduce(
      (a, p) => a + Math.max(0, Number(p.stock) || 0) * Math.max(0, Number(p.sellingPrice) || 0),
      0
    )
  );
  const totalStockUnits = round2(b.products.reduce((a, p) => a + Math.max(0, Number(p.stock) || 0), 0));
  const totalProductCount = b.products.length;
  const lowStockCount = b.products.filter((p) => p.stock > 0 && p.stock <= p.minStock).length;

  const customerReceivable = round2(b.customers.reduce((a, c) => a + Math.max(0, Number(c.due) || 0), 0));
  const dueCustomerCount = b.customers.filter((c) => c.due > 0).length;
  const supplierPayable = round2(b.suppliers.reduce((a, s) => a + Math.max(0, Number(s.dueAmount) || 0), 0));

  const initialCapital = round2(b.ownerFinance?.initialCapital || 0);
  const addedCapital = round2(b.ownerFinance?.addedCapital || 0);
  const withdrawnCapital = round2(b.ownerFinance?.withdrawnCapital || 0);
  const netInvestedCapital = round2(initialCapital + addedCapital - withdrawnCapital);

  const netBusinessEquity = round2(cashBalance + inventoryCostValue + customerReceivable - supplierPayable);

  return {
    todaySalesTotal,
    todaySalesCash,
    todaySalesDue,
    todaySalesCount,
    totalSales,
    totalSalesCash,
    totalSalesDue,
    totalPurchases,
    totalPurchasePaid,
    totalPurchaseDue,
    totalCOGS,
    grossProfit,
    dailyExpenses,
    monthlyExpenses,
    totalShopExpenses,
    capitalOutTotal,
    netProfit,
    salesCash,
    dueCollections,
    manualCashIn,
    manualCashOut,
    cashBalance,
    inventoryCostValue,
    inventoryRetailValue,
    totalStockUnits,
    totalProductCount,
    lowStockCount,
    customerReceivable,
    dueCustomerCount,
    supplierPayable,
    initialCapital,
    addedCapital,
    withdrawnCapital,
    netInvestedCapital,
    netBusinessEquity,
  };
}

export function combineBranchFinancials(summaries: BranchFinancialSummary[]): BranchFinancialSummary {
  const zero: BranchFinancialSummary = {
    todaySalesTotal: 0,
    todaySalesCash: 0,
    todaySalesDue: 0,
    todaySalesCount: 0,
    totalSales: 0,
    totalSalesCash: 0,
    totalSalesDue: 0,
    totalPurchases: 0,
    totalPurchasePaid: 0,
    totalPurchaseDue: 0,
    totalCOGS: 0,
    grossProfit: 0,
    dailyExpenses: 0,
    monthlyExpenses: 0,
    totalShopExpenses: 0,
    capitalOutTotal: 0,
    netProfit: 0,
    salesCash: 0,
    dueCollections: 0,
    manualCashIn: 0,
    manualCashOut: 0,
    cashBalance: 0,
    inventoryCostValue: 0,
    inventoryRetailValue: 0,
    totalStockUnits: 0,
    totalProductCount: 0,
    lowStockCount: 0,
    customerReceivable: 0,
    dueCustomerCount: 0,
    supplierPayable: 0,
    initialCapital: 0,
    addedCapital: 0,
    withdrawnCapital: 0,
    netInvestedCapital: 0,
    netBusinessEquity: 0,
  };

  return summaries.reduce(
    (acc, s) => ({
      todaySalesTotal: round2(acc.todaySalesTotal + s.todaySalesTotal),
      todaySalesCash: round2(acc.todaySalesCash + s.todaySalesCash),
      todaySalesDue: round2(acc.todaySalesDue + s.todaySalesDue),
      todaySalesCount: acc.todaySalesCount + s.todaySalesCount,
      totalSales: round2(acc.totalSales + s.totalSales),
      totalSalesCash: round2(acc.totalSalesCash + s.totalSalesCash),
      totalSalesDue: round2(acc.totalSalesDue + s.totalSalesDue),
      totalPurchases: round2(acc.totalPurchases + s.totalPurchases),
      totalPurchasePaid: round2(acc.totalPurchasePaid + s.totalPurchasePaid),
      totalPurchaseDue: round2(acc.totalPurchaseDue + s.totalPurchaseDue),
      totalCOGS: round2(acc.totalCOGS + s.totalCOGS),
      grossProfit: round2(acc.grossProfit + s.grossProfit),
      dailyExpenses: round2(acc.dailyExpenses + s.dailyExpenses),
      monthlyExpenses: round2(acc.monthlyExpenses + s.monthlyExpenses),
      totalShopExpenses: round2(acc.totalShopExpenses + s.totalShopExpenses),
      capitalOutTotal: round2(acc.capitalOutTotal + s.capitalOutTotal),
      netProfit: round2(acc.netProfit + s.netProfit),
      salesCash: round2(acc.salesCash + s.salesCash),
      dueCollections: round2(acc.dueCollections + s.dueCollections),
      manualCashIn: round2(acc.manualCashIn + s.manualCashIn),
      manualCashOut: round2(acc.manualCashOut + s.manualCashOut),
      cashBalance: round2(acc.cashBalance + s.cashBalance),
      inventoryCostValue: round2(acc.inventoryCostValue + s.inventoryCostValue),
      inventoryRetailValue: round2(acc.inventoryRetailValue + s.inventoryRetailValue),
      totalStockUnits: round2(acc.totalStockUnits + s.totalStockUnits),
      totalProductCount: acc.totalProductCount + s.totalProductCount,
      lowStockCount: acc.lowStockCount + s.lowStockCount,
      customerReceivable: round2(acc.customerReceivable + s.customerReceivable),
      dueCustomerCount: acc.dueCustomerCount + s.dueCustomerCount,
      supplierPayable: round2(acc.supplierPayable + s.supplierPayable),
      initialCapital: round2(acc.initialCapital + s.initialCapital),
      addedCapital: round2(acc.addedCapital + s.addedCapital),
      withdrawnCapital: round2(acc.withdrawnCapital + s.withdrawnCapital),
      netInvestedCapital: round2(acc.netInvestedCapital + s.netInvestedCapital),
      netBusinessEquity: round2(acc.netBusinessEquity + s.netBusinessEquity),
    }),
    zero
  );
}
