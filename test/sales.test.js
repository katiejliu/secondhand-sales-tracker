import assert from 'node:assert/strict';
import test from 'node:test';
import { amountKnown, cents, dateRange, filterSales, listingLink, newestFirst, suggestCategory, totals, trend } from '../src/sales.js';
import { mapWorkbookRows } from '../src/workbook.js';

const row = { gross: 3500, fees: 240, shipping: 600, item_cost: 900, other: 150, currency: 'USD',
  sold_on: '2026-03-10', sale_year: 2026, platform: 'Vinted', category: 'Clothing' };

test('money parsing preserves cents and rejects negative, grouped or excess-precision amounts', () => {
  assert.equal(cents('17.09'), 1709);
  assert.equal(cents(' 17,9 '), 1790);
  assert.equal(cents('', true), 0);
  for (const invalid of ['', '-1', '1.009', '1,234.50', '10000000']) assert.throws(() => cents(invalid));
});

test('net uses the linked cost instead of counting both costs, including losses', () => {
  assert.deepEqual(totals([row, { ...row, linked_cost: 5000 }]), { gross: 7000, net: -880, costs: 7880 });
});

test('payout-only rows contribute no gross and subtract remaining costs once', () => {
  const payout = { ...row, gross: 0, payout: 3260, fees: 0 };
  assert.deepEqual(totals([payout]), { gross: 0, net: 1610, costs: 1650 });
});
test('listing links must be explicit HTTPS URLs without embedded credentials', () => {
  assert.equal(listingLink('  https://www.vinted.example/items/123  '), 'https://www.vinted.example/items/123');
  assert.equal(listingLink(''), null);
  for (const invalid of ['javascript:alert(1)', '//example.test', 'http://example.test', 'https://user:pass@example.test', 'https://\\example.test', 'https:///example.test']) {
    assert.throws(() => listingLink(invalid), /HTTPS/);
  }
});
test('whole-year filters include year-only records without assigning a false month', () => {
  const undated = { ...row, sold_on: null };
  const data = [row, undated, { ...row, currency: 'GBP' }];
  const [start, end] = dateRange('year', '', '', new Date(2026, 2, 10));
  assert.deepEqual(filterSales(data, { start, end, currency: 'USD' }), [row, undated]);
  assert.deepEqual(filterSales(data, { start: '2026-03-10', end: '2026-03-10', currency: 'USD' }), [row]);
  assert.deepEqual(trend([row, undated], start, end).filter(([, value]) => value), [['2026-03', 1610], ['2026-unknown', 1610]]);
  assert.deepEqual(dateRange('six', '', '', new Date(2026, 0, 3)), ['2025-08-01', '2026-01-31']);
});

test('category suggestions apply clear item keywords without guessing ambiguous listings', () => {
  assert.equal(suggestCategory('Vintage brown leather loafers'), 'Shoes');
  assert.equal(suggestCategory('Brown wool coat'), 'Clothing');
  assert.equal(suggestCategory('Coat and boots bundle'), null);
  assert.equal(suggestCategory('Like new, brown and white'), null);
});
test('workbook rows retain year, quantity and ownership but do not infer a date or cost', () => {
  const header = { A: 'place', B: 'price', C: 'number of items', D: 'mine', E: 'clothing?' };
  const base = { rowNumber: '2', A: 'Vinted', B: '25.50', C: '3.0', D: 'Yes', E: 'No' };
  const { records, invalid } = mapWorkbookRows([
    header, base, { ...base, rowNumber: '3', C: undefined, E: 'Yes', D: 'No' },
    { ...base, rowNumber: '4', B: '-1.5' }
  ], '2025');
  assert.equal(invalid, 1);
  assert.equal(records.length, 2);
  assert.deepEqual(records.map(({ sold_on, sale_year, quantity, mine, category, gross, item_cost, import_key }) =>
    [sold_on, sale_year, quantity, mine, category, gross, item_cost, import_key]), [
    [null, 2025, 3, true, 'Uncategorized', 2550, 0, '2025:2'],
    [null, 2025, null, false, 'Clothing', 2550, 0, '2025:3']
  ]);
  assert.throws(() => mapWorkbookRows([{ ...header, A: 'different' }, base], '2025'), /header/);
});

test('newestFirst orders by date, then reverse row order within one imported sheet', () => {
  const rows = [
    { name: 'a', sale_year: 2026, sold_on: null, import_key: '2026:3' },
    { name: 'b', sale_year: 2026, sold_on: null, import_key: '2026:10' },
    { name: 'c', sale_year: 2026, sold_on: '2026-02-01', import_key: null },
    { name: 'd', sale_year: 2025, sold_on: null, import_key: '2025:99' },
    { name: 'e', sale_year: 2026, sold_on: null, import_key: null }
  ];
  assert.deepEqual(rows.sort((x, y) => newestFirst(x, y)).map((row) => row.name), ['c', 'e', 'b', 'a', 'd']);
});

test('unknown amounts stay out of totals instead of counting as a known zero', () => {
  const unknown = { payout: null, gross: null, fees: 0, shipping: 0, other: 0, item_cost: 0 };
  const known = { payout: 2500, gross: 0, fees: 0, shipping: 0, other: 0, item_cost: 0 };
  assert.equal(amountKnown(unknown), false);
  assert.equal(amountKnown({ ...known, payout: 0 }), true);
  assert.deepEqual(totals([unknown, known]), { gross: 0, net: 2500, costs: 0 });
});
