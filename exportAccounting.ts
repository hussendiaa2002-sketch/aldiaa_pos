import * as XLSX from 'xlsx';
import type { DebtRecord, Product, StoreSettings, TaxInvoice } from '../types';
import { downloadCsv } from './csv';

export type ExportFormat = 'xlsx' | 'csv';
export type ExportDataset = 'sales' | 'inventory' | 'all';

interface AccountingExportInput {
  dataset: ExportDataset;
  format: ExportFormat;
  periodLabel: string;
  invoices: TaxInvoice[];
  products: Product[];
  debts?: DebtRecord[];
  settings: StoreSettings;
}

function getDateStamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function applyRtlAndColWidths(
  ws: XLSX.WorkSheet,
  rows: (string | number)[][]
): XLSX.WorkSheet {
  ws['!views'] = [{ rightToLeft: true }];
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const cols: XLSX.ColInfo[] = [];
  for (let c = 0; c < colCount; c++) {
    let maxLen = 10;
    for (const row of rows) {
      const val = String(row[c] ?? '');
      if (val.length > maxLen) maxLen = val.length;
    }
    cols.push({ wch: Math.min(42, maxLen + 4) });
  }
  ws['!cols'] = cols;
  return ws;
}

function buildSalesData(
  invoices: TaxInvoice[],
  settings: StoreSettings
): { headers: string[]; rows: (string | number)[][] } {
  const includeVat = settings.vatRate > 0 || invoices.some((i) => i.vatAmount > 0);
  const headers = [
    'رقم الفاتورة',
    'التاريخ والوقت',
    'الحالة',
    'طريقة الدفع',
    'العميل',
    'الكاشير',
    'عدد الأصناف',
    'إجمالي الخصم',
    ...(includeVat ? ['المبلغ قبل الضريبة', 'الضريبة'] : []),
    'الإجمالي المستحق',
    'المدفوع نقداً',
    'المدفوع شبكة',
    'التكلفة التقديرية',
    'الربح التقديري',
    'العملة',
  ];

  const rows = invoices.map((inv) => {
    const invCost = inv.items.reduce((s, item) => s + item.costPrice * item.quantity, 0);
    const invProfit = inv.subtotalBeforeTax - invCost;
    const payLabel =
      inv.paymentMethod === 'cash'
        ? 'نقدي'
        : inv.paymentMethod === 'card'
          ? 'شبكة'
          : inv.paymentMethod === 'debt'
            ? 'دين / آجل'
            : 'مقسم';
    const statusLabel = inv.status === 'refunded' ? 'مسترجعة' : 'مكتملة';

    return [
      inv.invoiceNumber,
      new Date(inv.createdAt).toLocaleString('ar-IQ'),
      statusLabel,
      payLabel,
      inv.customerName || 'عميل نقدي',
      inv.cashierName,
      inv.items.length,
      Number(inv.discountTotal.toFixed(2)),
      ...(includeVat
        ? [Number(inv.subtotalBeforeTax.toFixed(2)), Number(inv.vatAmount.toFixed(2))]
        : []),
      Number(inv.grandTotal.toFixed(2)),
      Number(Math.max(0, inv.cashPaid - inv.changeDue).toFixed(2)),
      Number(inv.cardPaid.toFixed(2)),
      Number(invCost.toFixed(2)),
      Number(invProfit.toFixed(2)),
      settings.currency,
    ];
  });

  return { headers, rows };
}

function buildProductSalesData(
  invoices: TaxInvoice[],
  settings: StoreSettings
): { headers: string[]; rows: (string | number)[][] } {
  const map = new Map<
    string,
    { barcode: string; name: string; unit: string; qty: number; revenue: number; cost: number }
  >();

  for (const inv of invoices) {
    if (inv.status !== 'completed') continue;
    for (const item of inv.items) {
      const prev = map.get(item.productId) || {
        barcode: item.barcode,
        name: item.name,
        unit: item.unit,
        qty: 0,
        revenue: 0,
        cost: 0,
      };
      prev.qty += item.quantity;
      prev.revenue += item.totalAmount;
      prev.cost += item.costPrice * item.quantity;
      map.set(item.productId, prev);
    }
  }

  const headers = [
    'الباركود',
    'اسم المنتج',
    'الوحدة',
    'الكمية المباعة',
    'إجمالي المبيعات',
    'إجمالي التكلفة',
    'صافي الربح',
    'العملة',
  ];

  const rows = Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue)
    .map((item) => [
      item.barcode,
      item.name,
      item.unit,
      Number(item.qty.toFixed(3)),
      Number(item.revenue.toFixed(2)),
      Number(item.cost.toFixed(2)),
      Number((item.revenue - item.cost).toFixed(2)),
      settings.currency,
    ]);

  return { headers, rows };
}

function buildInventoryData(
  products: Product[],
  settings: StoreSettings
): { headers: string[]; rows: (string | number)[][] } {
  const headers = [
    'الباركود',
    'اسم المنتج',
    'التصنيف',
    'الوحدة',
    'سعر التكلفة',
    'سعر البيع',
    'الرصيد المتاح',
    'حد التنبيه',
    'قيمة المخزون بالتكلفة',
    'القيمة البيعية المتوقعة',
    'حالة المخزون',
    'العملة',
  ];

  const rows = products.map((p) => {
    const status = p.stock <= 0 ? 'نافد' : p.stock <= p.minStock ? 'منخفض' : 'متوفر';
    return [
      p.barcode,
      p.name,
      p.category,
      p.unit,
      Number(p.costPrice.toFixed(2)),
      Number(p.price.toFixed(2)),
      Number(p.stock.toFixed(3)),
      p.minStock,
      Number((p.costPrice * p.stock).toFixed(2)),
      Number((p.price * p.stock).toFixed(2)),
      status,
      settings.currency,
    ];
  });

  return { headers, rows };
}

function buildDebtsData(
  debts: DebtRecord[],
  settings: StoreSettings
): { headers: string[]; rows: (string | number)[][] } {
  const headers = [
    'المرجع / الفاتورة',
    'اسم العميل',
    'رقم الهاتف',
    'تاريخ التسجيل',
    'تاريخ الاستحقاق',
    'إجمالي الدين',
    'المبلغ المدفوع',
    'المبلغ المتبقي',
    'الحالة',
    'ملاحظة',
    'العملة',
  ];

  const rows = debts.map((d) => {
    const statusLabel =
      d.status === 'paid'
        ? 'مسدد بالكامل'
        : d.status === 'partial'
          ? 'مسدد جزئياً'
          : d.status === 'cancelled'
            ? 'ملغى'
            : 'غير مسدد';
    return [
      d.invoiceNumber,
      d.customerName,
      d.customerPhone || '—',
      new Date(d.createdAt).toLocaleDateString('ar-IQ'),
      d.dueDate || '—',
      Number(d.totalAmount.toFixed(2)),
      Number(d.paidAmount.toFixed(2)),
      Number(d.remainingAmount.toFixed(2)),
      statusLabel,
      d.note || '',
      settings.currency,
    ];
  });

  return { headers, rows };
}

function buildSummaryData(
  periodLabel: string,
  invoices: TaxInvoice[],
  products: Product[],
  debts: DebtRecord[],
  settings: StoreSettings
): (string | number)[][] {
  const completed = invoices.filter((i) => i.status === 'completed');
  const refunded = invoices.filter((i) => i.status === 'refunded');

  const grossSales = completed.reduce((s, i) => s + i.grandTotal, 0);
  const discountTotal = completed.reduce((s, i) => s + i.discountTotal, 0);
  const vatTotal = completed.reduce((s, i) => s + i.vatAmount, 0);
  const netSales = completed.reduce((s, i) => s + i.subtotalBeforeTax, 0);
  const totalCost = completed.reduce(
    (s, inv) => s + inv.items.reduce((ls, item) => ls + item.costPrice * item.quantity, 0),
    0
  );
  const estimatedProfit = netSales - totalCost;
  const refundedTotal = refunded.reduce((s, i) => s + i.grandTotal, 0);
  const cashTotal = completed.reduce(
    (s, i) =>
      i.paymentMethod === 'cash'
        ? s + i.grandTotal
        : i.paymentMethod === 'split'
          ? s + Math.max(0, i.cashPaid - i.changeDue)
          : i.paymentMethod === 'debt'
            ? s + Math.max(0, i.debtPaidAmount ?? i.cashPaid)
            : s,
    0
  );
  const cardTotal = completed.reduce(
    (s, i) => (i.paymentMethod === 'card' || i.paymentMethod === 'split' ? s + i.cardPaid : s),
    0
  );
  const debtInvoiceRemaining = completed.reduce(
    (s, i) =>
      i.paymentMethod === 'debt'
        ? s + (i.debtRemaining ?? Math.max(0, i.grandTotal - i.cashPaid))
        : s,
    0
  );
  const totalLedgerRemaining = debts
    .filter((d) => d.status !== 'cancelled')
    .reduce((s, d) => s + d.remainingAmount, 0);

  const inventoryCostValue = products.reduce((s, p) => s + p.costPrice * p.stock, 0);
  const inventoryRetailValue = products.reduce((s, p) => s + p.price * p.stock, 0);

  return [
    ['التقرير المحاسبي للمبيعات والمخزون والديون', settings.storeName],
    ['الفرع', settings.branchName],
    ['الفترة', periodLabel],
    ['تاريخ التصدير', new Date().toLocaleString('ar-IQ')],
    ['العملة', settings.currency],
    [],
    ['ملخص المبيعات والأرباح', 'القيمة'],
    ['عدد الفواتير المكتملة', completed.length],
    ['عدد الفواتير المسترجعة', refunded.length],
    ['إجمالي المبيعات', Number(grossSales.toFixed(2))],
    ['إجمالي الخصومات الممنوحة', Number(discountTotal.toFixed(2))],
    ...(settings.vatRate > 0 ? [['إجمالي الضريبة المحصلة', Number(vatTotal.toFixed(2))]] : []),
    ['التحصيل النقدي', Number(cashTotal.toFixed(2))],
    ['التحصيل عبر الشبكة', Number(cardTotal.toFixed(2))],
    ['المبيعات الآجلة المتبقية (فواتير الدين)', Number(debtInvoiceRemaining.toFixed(2))],
    ['إجمالي رصيد سجل الديون المتبقي', Number(totalLedgerRemaining.toFixed(2))],
    ['إجمالي المرتجعات', Number(refundedTotal.toFixed(2))],
    ['تكلفة البضاعة المباعة', Number(totalCost.toFixed(2))],
    ['صافي الربح التقديري', Number(estimatedProfit.toFixed(2))],
    [],
    ['ملخص جرد المخزون الحالي', 'القيمة'],
    ['إجمالي عدد الأصناف', products.length],
    ['قيمة المخزون بالتكلفة', Number(inventoryCostValue.toFixed(2))],
    ['القيمة البيعية للمخزون', Number(inventoryRetailValue.toFixed(2))],
    ['أصناف منخفضة أو نافدة', products.filter((p) => p.stock <= p.minStock).length],
  ];
}

export function exportAccountingReport(input: AccountingExportInput): string {
  const stamp = getDateStamp();
  const { dataset, format, periodLabel, invoices, products, debts = [], settings } = input;

  if (format === 'csv') {
    if (dataset === 'sales') {
      const { headers, rows } = buildSalesData(invoices, settings);
      const filename = `sales-invoices-${stamp}.csv`;
      downloadCsv(filename, headers, rows);
      return filename;
    }

    if (dataset === 'inventory') {
      const { headers, rows } = buildInventoryData(products, settings);
      const filename = `inventory-stock-${stamp}.csv`;
      downloadCsv(filename, headers, rows);
      return filename;
    }

    // Combined comprehensive CSV
    const summaryRows = buildSummaryData(periodLabel, invoices, products, debts, settings);
    const sales = buildSalesData(invoices, settings);
    const inv = buildInventoryData(products, settings);
    const debtData = buildDebtsData(debts, settings);
    const combinedRows: (string | number)[][] = [
      ...summaryRows,
      [],
      ['--- سجل المبيعات والفواتير ---'],
      sales.headers,
      ...sales.rows,
      [],
      ['--- سجل الديون ---'],
      debtData.headers,
      ...debtData.rows,
      [],
      ['--- جرد المخزون الحالي ---'],
      inv.headers,
      ...inv.rows,
    ];
    const filename = `accounting-report-full-${stamp}.csv`;
    downloadCsv(filename, ['البند / العمود', 'القيمة / التفاصيل'], combinedRows);
    return filename;
  }

  // Native Excel (.xlsx) Workbook
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  if (dataset === 'sales' || dataset === 'all') {
    if (dataset === 'all') {
      const summaryRows = buildSummaryData(periodLabel, invoices, products, debts, settings);
      const wsSummary = applyRtlAndColWidths(XLSX.utils.aoa_to_sheet(summaryRows), summaryRows);
      XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص المحاسبة');
    }

    const sales = buildSalesData(invoices, settings);
    const salesAoa = [sales.headers, ...sales.rows];
    const wsSales = applyRtlAndColWidths(XLSX.utils.aoa_to_sheet(salesAoa), salesAoa);
    XLSX.utils.book_append_sheet(wb, wsSales, 'سجل الفواتير');

    const prodSales = buildProductSalesData(invoices, settings);
    const prodSalesAoa = [prodSales.headers, ...prodSales.rows];
    const wsProdSales = applyRtlAndColWidths(
      XLSX.utils.aoa_to_sheet(prodSalesAoa),
      prodSalesAoa
    );
    XLSX.utils.book_append_sheet(wb, wsProdSales, 'مبيعات الأصناف');
  }

  if (dataset === 'all') {
    const debtData = buildDebtsData(debts, settings);
    const debtsAoa = [debtData.headers, ...debtData.rows];
    const wsDebts = applyRtlAndColWidths(XLSX.utils.aoa_to_sheet(debtsAoa), debtsAoa);
    XLSX.utils.book_append_sheet(wb, wsDebts, 'سجل الديون');
  }

  if (dataset === 'inventory' || dataset === 'all') {
    const inv = buildInventoryData(products, settings);
    const invAoa = [inv.headers, ...inv.rows];
    const wsInv = applyRtlAndColWidths(XLSX.utils.aoa_to_sheet(invAoa), invAoa);
    XLSX.utils.book_append_sheet(wb, wsInv, 'جرد المخزون');
  }

  const filename =
    dataset === 'sales'
      ? `sales-report-${stamp}.xlsx`
      : dataset === 'inventory'
        ? `inventory-report-${stamp}.xlsx`
        : `accounting-report-full-${stamp}.xlsx`;

  XLSX.writeFile(wb, filename);
  return filename;
}
