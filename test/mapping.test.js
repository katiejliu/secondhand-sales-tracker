import assert from 'node:assert/strict';
import test from 'node:test';
import { excelDate, mapSheet, suggestMappings } from '../src/mapping.js';
import { migrate } from '../src/migrate.js';
import { browserLedger, openStore } from '../src/store.js';

const cell = (key, value, formula) => ({ key, value, formula, error: false });
const sheet = {
  name: 'Market 2019',
  rawRows: [
    { rowNumber: '1', cells: [cell('A', 'Lamp'), cell('B', '12'), cell('D', 'total'), cell('E', '30.5', 'sum(B:B)')] },
    { rowNumber: '2', cells: [cell('A', 'Two mugs'), cell('B', '8.5')] },
    { rowNumber: '3', cells: [cell('A', 'Total so far'), cell('B', '20.5')] },
    { rowNumber: '4', cells: [cell('A', 'Refund'), cell('B', '-3')] },
    { rowNumber: '5', cells: [cell('A', 'Chair'), cell('B', '10')] },
    { rowNumber: '6', cells: [cell('A', 'Free box'), cell('B', '0')] }
  ]
};
const workbook = { kind: 'xlsx', date1904: false, sheets: [sheet] };

test('suggestions come from the sheet’s own whole-column SUM and year in its name', () => {
  assert.deepEqual(suggestMappings(sheet), [{ amount: 'B', desc: 'A', totalCell: 'E1', sheetTotal: 3050, year: 2019, yearCol: '' }]);
});

test('mapping skips totals, negatives and zeros, flags rows for review and is stable on re-import', () => {
  const mapping = { sheet: 'Market 2019', type: 'sale', amount: 'B', desc: 'A', year: 2019, amountKind: 'payout', skipZero: true };
  const first = mapSheet(workbook, mapping);
  assert.deepEqual(first.records.map((r) => [r.name, r.payout, r.gross, r.sale_year, r.needs_review]),
    [['Lamp', 1200, 0, 2019, true], ['Two mugs', 850, 0, 2019, true], ['Chair', 1000, 0, 2019, true]]);
  assert.deepEqual(first.skipped.map((r) => [r.row, r.reason]), [[3, 'looks like a total'], [4, 'negative amount'], [6, 'zero amount']]);
  assert.equal(first.mappedTotal, 3050);
  assert.deepEqual(mapSheet(workbook, mapping).records.map((r) => r.import_key), first.records.map((r) => r.import_key));
  const purchases = mapSheet(workbook, { ...mapping, type: 'purchase', startRow: 2, endRow: 2 }).records;
  assert.deepEqual(purchases.map((r) => [r.cost, r.purchase_year, r.bought_on]), [[850, 2019, null]]);
  assert.throws(() => mapSheet(workbook, { ...mapping, year: null }), /year/);
});

test('a blank quantity cell becomes one item with a visible note, and no category means Misc', () => {
  const sheet = { name: 'Qty', rawRows: [
    { rowNumber: '1', cells: [cell('A', 'Lamp'), cell('B', '12'), cell('C', '2')] },
    { rowNumber: '2', cells: [cell('A', 'Mug'), cell('B', '5')] }
  ] };
  const rows = mapSheet({ sheets: [sheet] }, { sheet: 'Qty', type: 'sale', amount: 'B', desc: 'A', year: 2024, quantityCol: 'C', amountKind: 'payout' }).records;
  assert.deepEqual(rows.map((r) => [r.quantity, r.notes, r.category]), [[2, undefined, 'Misc'], [1, 'Quantity assumed 1 (not recorded)', 'Misc']]);
});

test('year headings and Excel date serials set the year per row', () => {
  const dated = { name: 'Art', rawRows: [
    { rowNumber: '1', cells: [cell('A', '2022')] },
    { rowNumber: '2', cells: [cell('A', '44716'), cell('C', 'Portrait'), cell('D', '40')] },
    { rowNumber: '3', cells: [cell('A', '2021')] },
    { rowNumber: '4', cells: [cell('C', 'Sketch'), cell('D', '15')] }
  ] };
  const rows = mapSheet({ sheets: [dated] }, { sheet: 'Art', type: 'sale', amount: 'D', desc: 'C', yearCol: 'A', dateCol: 'A' }).records;
  assert.deepEqual(rows.map((r) => [r.sold_on, r.sale_year]), [['2022-06-04', 2022], [null, 2021]]);
  assert.equal(excelDate(1, true), '1904-01-02');
});

test('browser records migrate into another store once, keeping purchase links', async () => {
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => state.get(key) ?? null, setItem: (key, value) => state.set(key, value) } });
  const local = browserLedger();
  await local.savePurchase(null, { name: 'Coat', source: 'Shop', category: 'Clothing', bought_on: '2024-02-01', purchase_year: 2024, currency: 'USD', cost: 900 });
  const [purchase] = await local.listPurchases();
  await local.save(null, { name: 'Coat', platform: 'Depop', category: 'Clothing', sold_on: '2024-05-01', sale_year: 2024, currency: 'USD',
    gross: 3000, fees: 0, shipping: 0, item_cost: 0, other: 0, quantity: 1, purchase_id: purchase.id });
  const backup = await local.exportBackup();
  const target = { sales: [], purchases: [], archives: [],
    async importPurchases(rows) {
      const ids = new Map(); let added = 0;
      for (const row of rows) {
        let found = this.purchases.find((p) => p.import_key === row.import_key);
        if (!found) { found = { ...row, id: `p${this.purchases.length}` }; this.purchases.push(found); added++; }
        ids.set(row.import_key, found.id);
      }
      return { ids, added };
    },
    async import(rows) {
      const fresh = rows.filter((row) => !this.sales.some((s) => s.import_key === row.import_key));
      this.sales.push(...fresh); return fresh.length;
    },
    async saveArchive() { return false; } };
  const first = await migrate(target, backup);
  assert.deepEqual([first.salesAdded, first.purchasesAdded], [1, 1]);
  assert.equal(target.sales[0].purchase_id, 'p0');
  const again = await migrate(target, backup);
  assert.deepEqual([again.salesAdded, again.purchasesAdded, again.salesSkipped], [0, 0, 1]);
  assert.equal((await openStore('', '', true).list()).length, 1);
});
