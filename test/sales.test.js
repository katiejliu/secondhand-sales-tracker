import assert from 'node:assert/strict';
import test from 'node:test';
import { purchasesByYear, amountKnown, cents, normalizePlatform, platformLabel, platformEntryLabel, platformForEntry, platformLabelsFor, platformStats, reuseByYear, dateRange, filterPurchases, filterSales, filterSalesByLedgerSearch, listingLink, newestFirst, suggestCategory, totals, trend } from '../src/sales.js';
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

test('NC filter includes only explicitly tagged sales and composes with searches and exports', () => {
  const marked = { ...row, name: 'Jacket', sold_in_nc: true, quantity: 2, ledger: 'resale' };
  const art = { ...row, name: 'Painting', sold_in_nc: true, quantity: null, ledger: 'art', gross: 0, payout: 100, item_cost: 1000 };
  const other = [{ ...marked, sold_in_nc: false }, { ...marked, sold_in_nc: null }, { ...marked, sold_in_nc: undefined }];
  const filters = { currency: 'USD', ncOnly: true, start: '2026-01-01', end: '2026-12-31' };
  assert.deepEqual(filterSales([marked, art, ...other], filters), [marked, art]);
  assert.deepEqual(filterSales([marked, art, ...other], { ...filters, search: 'jacket' }), [marked]);
  assert.deepEqual(filterSales([marked, art], { ...filters, end: '2025-12-31' }), []);
  const exported = filterSalesByLedgerSearch([marked, art, ...other], filters, { resale: 'jacket', art: 'painting' });
  assert.deepEqual(exported, [marked, art]);
  assert.equal(totals(exported).net, -280);
  const nonNcArt = { ...art, sold_in_nc: null };
  assert.deepEqual(filterSalesByLedgerSearch([nonNcArt, ...other], filters, { resale: 'jacket', art: 'painting' }), [nonNcArt]);
});

test('art item filter includes legacy unknowns only when selected and does not filter sales exports', () => {
  const painting = { ...row, ledger: 'art', art_item: 'Painting', name: 'Landscape' };
  const ornament = { ...row, ledger: 'art', art_item: 'Ornament', name: 'Dog' };
  const unknown = { ...row, ledger: 'art', art_item: null, name: 'Old order' };
  const other = { ...row, ledger: 'art', art_item: 'Other', name: 'Cards' };
  const legacy = { ...row, ledger: 'art', art_item: null, name: 'Painting' };
  const sale = { ...row, ledger: 'resale', name: 'Jacket' };
  const filters = { currency: 'USD', artType: 'Painting' };
  assert.deepEqual(filterSales([painting, ornament, unknown, legacy], filters), [painting, legacy]);
  assert.deepEqual(filterSales([painting, ornament, unknown, legacy], { ...filters, artType: 'unknown' }), [unknown]);
  assert.deepEqual(filterSales([other, unknown], { ...filters, artType: 'Other' }), [other]);
  assert.deepEqual(filterSales([painting, ornament, unknown, legacy], { ...filters, artType: '' }), [painting, ornament, unknown, legacy]);
  assert.deepEqual(filterSalesByLedgerSearch([painting, ornament, unknown, sale], filters, { resale: '', art: '' }), [painting, sale]);
  assert.deepEqual(filterSalesByLedgerSearch([painting, sale], { currency: 'USD', platform: 'Other' }, { resale: '', art: '' }), [painting]);
});

test('category suggestions apply clear item keywords without guessing ambiguous listings', () => {
  assert.equal(suggestCategory('Vintage brown leather loafers'), 'Shoes');
  assert.equal(suggestCategory('Estée Lauder mascara'), 'Makeup');
  assert.equal(suggestCategory('Pearl earrings'), 'Accessories');
  assert.equal(suggestCategory('Rubber tree plant'), 'Plants & garden');
  assert.equal(suggestCategory('Brown wool coat'), 'Clothing');
  assert.equal(suggestCategory('Coat and lamp bundle'), null);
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
    [null, 2025, 3, true, 'Misc', 2550, 0, '2025:2'],
    [null, 2025, 1, false, 'Clothing', 2550, 0, '2025:3']
  ]);
  assert.deepEqual(records.map((row) => row.notes), [undefined, 'Quantity assumed 1 (not recorded)']);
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

test('year ranges count once and only when the whole range is in the period', () => {
  const ranged = { sold_on: null, sale_year: 2014, sale_year_end: 2015, platform: 'Facebook', category: 'Misc', currency: 'USD', payout: 1000, gross: 0, fees: 0, shipping: 0, other: 0, item_cost: 0 };
  assert.equal(filterSales([ranged], { start: '2014-01-01', end: '2014-12-31', currency: 'USD' }).length, 0);
  assert.equal(filterSales([ranged], { start: '2014-01-01', end: '2015-12-31', currency: 'USD' }).length, 1);
  assert.deepEqual(trend([ranged]), [['2014–2015-unknown', 1000]]);
  assert.equal(cents('-70', false, true), -7000);
  assert.throws(() => cents('-70'));
});

test('platform averages are per known item and keep clothing separate', () => {
  const base = { platform: 'Depop', currency: 'USD', gross: 0, fees: 0, shipping: 0, other: 0, item_cost: 0 };
  const stats = platformStats([
    { ...base, category: 'Clothing', quantity: 2, payout: 2000 },
    { ...base, category: 'Home', quantity: 1, payout: 1000 },
    { ...base, category: 'Clothing', quantity: null, payout: 500 }
  ]).get('Depop');
  assert.deepEqual({ items: stats.items, itemAmount: stats.itemAmount, clothingItems: stats.clothingItems, clothingAmount: stats.clothingAmount, uncounted: stats.uncounted },
    { items: 3, itemAmount: 3000, clothingItems: 2, clothingAmount: 2000, uncounted: 1 });
});

test('reuseByYear keeps year ranges whole and separates unknown quantities', () => {
  assert.deepEqual(reuseByYear([
    { category: 'Clothing', sale_year: 2025, quantity: 2 },
    { category: 'Clothing', sale_year: 2025, quantity: null },
    { category: 'Home', sale_year: 2025, quantity: 5 },
    { category: 'Clothing', sale_year: 2014, sale_year_end: 2015, quantity: 3 },
    { category: 'Clothing', sale_year: 2026, quantity: 1 }
  ]).map(({ year, items, unknown }) => [year, items, unknown]), [['2026', 1, 0], ['2025', 2, 1], ['2014–2015', 3, 0]]);
});

test('Marketplace platforms are normalized and legacy labels are kept but flagged', () => {
  assert.equal(normalizePlatform(' Marketplace-Local '), 'Facebook Marketplace - local');
  assert.equal(normalizePlatform('marketplace-shipping'), 'Facebook Marketplace - shipping');
  assert.equal(normalizePlatform('Swap meet'), 'Swap meet');
  assert.equal(platformLabel('Facebook Marketplace'), 'Facebook Marketplace (local or shipping not recorded)');
  assert.equal(platformLabel('facebook group'), 'Facebook Group');
});

test('Platform labels capitalize known brands while retaining recorded grouping and custom values', () => {
  for (const [original, label] of [['depop', 'Depop'], ['vinted', 'Vinted'], ['mercari', 'Mercari'], ['crossroads', 'Crossroads'], ['buffalo exchange', 'Buffalo Exchange'], ['offerup', 'OfferUp'], ['Facebook Marketplace - local', 'Facebook Marketplace - Local']]) {
    assert.equal(platformLabel(original), label);
    assert.equal(platformForEntry(label, original, [original]), original);
    assert.equal(platformForEntry(label, null, [original]), original);
  }
  assert.equal(platformLabel('my local Shop'), 'my local Shop');
  assert.equal(platformEntryLabel('facebook marketplace'), 'Facebook Marketplace');
  assert.equal(platformForEntry('Facebook Marketplace', 'facebook marketplace', []), 'facebook marketplace');
  const display = platformLabelsFor(['depop', 'Depop', 'my local Shop']);
  assert.equal(display('depop'), 'Depop (recorded as depop)');
  assert.equal(display('Depop'), 'Depop (recorded as Depop)');
  assert.equal(display('my local Shop'), 'my local Shop');
  assert.equal(platformForEntry('Depop', 'depop', ['depop', 'Depop']), 'depop');
  assert.equal(platformForEntry('Depop', null, ['depop', 'Depop']), 'Depop');
  assert.throws(() => platformForEntry('Depop', null, ['depop', 'DEPOP']), /Multiple recorded platform names/);
});

test('Search matches item details and art customers case-insensitively alongside existing filters', () => {
  const filters = { start: '', end: '', platform: '', category: '', currency: 'USD' };
  const sale = { ...row, name: 'Linen jacket', description: 'Blue velvet lining', customer: null, notes: null };
  const art = { ...row, name: 'Pet portrait', ledger: 'art', sold_on: null, description: null, customer: 'Morgan Smith', notes: '' };
  assert.deepEqual(filterSales([sale, art], { ...filters, search: '  VELVET  ' }), [sale]);
  assert.deepEqual(filterSales([sale, art], { ...filters, search: 'morgan' }), [art]);
  const [start, end] = dateRange('year', '', '', new Date(2026, 2, 10));
  assert.deepEqual(filterSales([sale, art], { ...filters, start, end, search: 'morgan' }), [art]);
  assert.deepEqual(filterSales([sale, art], { ...filters, search: 'morgan', category: 'Home' }), []);
  assert.deepEqual(filterSales([sale, art], { ...filters, search: '  ' }), [sale, art]);
  assert.deepEqual(filterSalesByLedgerSearch([sale, art], filters, { resale: 'jacket', art: 'smith' }), [sale, art]);
  assert.deepEqual(filterSalesByLedgerSearch([sale, art], filters, { resale: 'smith', art: 'jacket' }), []);
});

test('Purchase search handles name, description, source and blank fields', () => {
  const purchase = { name: 'Coat', description: null, source: 'Little Shop', category: 'Clothing' };
  const second = { name: 'Shoes', description: 'Blue leather', source: null, category: 'Shoes' };
  assert.deepEqual(filterPurchases([purchase, second], 'SHOP'), [purchase]);
  assert.deepEqual(filterPurchases([purchase, second], ' leather '), [second]);
  assert.deepEqual(filterPurchases([purchase, second], 'unknown'), []);
  assert.deepEqual(filterPurchases([purchase, second], ''), [purchase, second]);
});

test('trend by year merges dated months and undated rows into one row per year', () => {
  assert.deepEqual(trend([
    { sold_on: '2025-12-03', sale_year: 2025, payout: 1000, gross: 0, fees: 0, shipping: 0, item_cost: 0, other: 0 },
    { sold_on: null, sale_year: 2025, payout: 500, gross: 0, fees: 0, shipping: 0, item_cost: 0, other: 0 },
    { sold_on: '2026-01-05', sale_year: 2026, payout: 200, gross: 0, fees: 0, shipping: 0, item_cost: 0, other: 0 },
    { sold_on: null, sale_year: 2014, sale_year_end: 2015, payout: 300, gross: 0, fees: 0, shipping: 0, item_cost: 0, other: 0 }
  ], undefined, undefined, true), [['2026-year', 200], ['2025-year', 1500], ['2014–2015-year', 300]]);
});

test('purchasesByYear totals known costs per year, newest first, and counts unknown costs', () => {
  const result = purchasesByYear([
    { purchase_year: 2025, currency: 'USD', cost: 500 },
    { purchase_year: 2026, currency: 'USD', cost: 1200 },
    { purchase_year: 2025, currency: 'USD', cost: null },
    { purchase_year: 2025, currency: 'USD', cost: 300 }
  ]);
  assert.deepEqual(result.map((y) => [y.year, y.rows.length, Object.fromEntries(y.totals), y.unknown]),
    [[2026, 1, { USD: 1200 }, 0], [2025, 3, { USD: 800 }, 1]]);
});
