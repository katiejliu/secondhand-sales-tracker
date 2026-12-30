import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { exportSheets } from '../src/export.js';
import { buildXlsx } from '../src/xlsx.js';

const sale = { id: 's1', name: '=HYPERLINK("http://x")', description: 'A & B <c>', platform: 'vinted', category: 'Clothing',
  sold_on: '2026-03-10', sale_year: 2026, quantity: 2, currency: 'USD', gross: -700, payout: null, fees: 0, shipping: 0,
  item_cost: 0, other: 0, ledger: 'resale', sold_in_nc: null, mine: true, purchase_id: 'p1', has_photo: true };
const undated = { ...sale, id: 's2', name: 'Lamp', sold_on: null, sale_year: 2014, sale_year_end: 2015, gross: null, ledger: 'art', art_item: 'Painting', art_size: '8 x 10', customer: 'Fictional', has_photo: false, purchase_id: null };
const purchase = { id: 'p1', name: 'Jacket', purchase_year: 2025, bought_on: null, currency: 'USD', cost: 1250 };

test('Excel export keeps text as plain strings, unknowns blank and negatives intact', () => {
  const files = unzipSync(buildXlsx(exportSheets({ sales: [sale, undated], purchases: [purchase], scope: 'All', exportedOn: '2026-12-22' })));
  const sheet = (n) => strFromU8(files[`xl/worksheets/sheet${n}.xml`]);
  assert.match(strFromU8(files['xl/workbook.xml']), /name="Sales".*name="Paintings &amp; ornaments".*name="Clothing purchases".*name="About"/);
  const sales = sheet(1);
  assert.doesNotMatch(sales, /<f>/);
  assert.match(sales, /t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;http:\/\/x&quot;\)<\/t>/);
  assert.match(sales, /A &amp; B &lt;c&gt;/);
  assert.match(sales, /<c r="E2" s="3"><v>46091<\/v>/); // 2026-03-10 as an Excel date
  assert.match(sales, /<c r="I2" s="2"><v>-7<\/v>/);
  assert.match(sales, /Linked purchase.*Jacket/s);
  const art = sheet(2);
  assert.match(art, /2014–2015/);
  assert.doesNotMatch(art, /r="K2"/); // unknown amount left blank, not 0
  assert.match(art, /Fictional/);
  assert.match(art, /Painting/);
  assert.match(art, /8 x 10/);
  assert.match(sheet(3), /<c r="H2" s="2"><v>12.5<\/v>.*Yes/s);
});

test('A single-tab export keeps only that sheet plus About', () => {
  const sheets = exportSheets({ sales: [], purchases: [purchase], allSales: [sale], scope: '2025', exportedOn: '2026-12-22', only: 'purchases' });
  assert.deepEqual(sheets.map((sheet) => sheet.name), ['Clothing purchases', 'About']);
  assert.equal(sheets[0].rows[0].resold, 'Yes'); // resold status still comes from every sale
});

test('art export preserves Other separately from an unrecorded type', () => {
  const art = exportSheets({
    sales: [{ ...undated, art_item: 'Other' }, { ...undated, id: 's3', art_item: null }],
    purchases: [], scope: 'All', exportedOn: '2026-12-22'
  }).find((sheet) => sheet.name === 'Paintings & ornaments');
  assert.deepEqual(art.rows.map((row) => row.art_item), ['Other', null]);
});

test('Excel exports capitalize platforms without collapsing different recorded groups', () => {
  const rows = exportSheets({
    sales: [sale, { ...sale, id: 's3', platform: 'Vinted' }],
    purchases: [], scope: 'All', exportedOn: '2026-12-22'
  })[0].rows;
  assert.deepEqual(rows.map((row) => row.platform), ['Vinted (recorded as vinted)', 'Vinted (recorded as Vinted)']);
});
