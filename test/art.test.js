import test from 'node:test';
import assert from 'node:assert/strict';
import { artItem, artRecord } from '../src/art.js';
import { earnings } from '../src/sales.js';

const fields = { item: 'Ornament', description: 'Blue sky', size: '4 inches', customer: 'Morgan', date: '2026-12-29', price: '25.50' };

test('new artwork retains the six entered fields and contributes its price to totals', () => {
  const saved = artRecord(fields, null, 'USD');
  assert.deepEqual([saved.art_item, saved.description, saved.art_size, saved.customer, saved.sold_on, saved.payout],
    ['Ornament', 'Blue sky', '4 inches', 'Morgan', '2026-12-29', 2550]);
  assert.equal(earnings(saved), 2550);
  assert.equal(artRecord({ ...fields, item: 'Painting' }, saved, 'USD').name, 'Painting');
  assert.throws(() => artRecord({ ...fields, item: '' }, null, 'USD'), /Choose Painting/);
  assert.throws(() => artRecord({ ...fields, date: '' }, null, 'USD'), /date/);
  assert.throws(() => artRecord({ ...fields, price: '' }, null, 'USD'), /price/);
});

test('legacy art edits preserve unexposed fields, unknown date and amount, and existing costs', () => {
  const old = { name: 'Landscape', sale_year: 2014, sale_year_end: 2015, sold_on: null, gross: null, payout: null,
    category: 'Home', platform: 'Local', currency: 'USD', notes: 'Keep', fees: 200, shipping: 100, item_cost: 50, other: 0 };
  assert.equal(artItem(old), '');
  assert.equal(artItem({ name: 'PAINTING' }), 'Painting');
  assert.equal(artItem({ name: 'Painting and ornament' }), '');
  const update = artRecord({ ...fields, item: '', date: '', price: '' }, old, 'USD');
  const saved = { ...old, ...update };
  assert.deepEqual([saved.name, saved.category, saved.platform, saved.notes, saved.sale_year, saved.sale_year_end, saved.gross, saved.payout],
    ['Landscape', 'Home', 'Local', 'Keep', 2014, 2015, null, null]);
  const priced = { ...saved, ...artRecord({ ...fields, item: '', date: '', price: '10' }, old, 'USD') };
  assert.equal(earnings(priced), 650);
  assert.throws(() => artRecord({ ...fields, price: '-1' }, old, 'USD'), /cannot be negative/);
});
