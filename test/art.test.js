import test from 'node:test';
import assert from 'node:assert/strict';
import { artItem, artRecord } from '../src/art.js';
import { earnings } from '../src/sales.js';
import { openStore } from '../src/store.js';
import { compressPhoto } from '../src/photo.js';

const fields = { item: 'Ornament', description: 'Blue sky', size: '4 inches', customer: 'Morgan', date: '2026-12-29', price: '25.50' };

test('new artwork retains the six entered fields and contributes its price to totals', () => {
  const saved = artRecord(fields, null, 'USD');
  assert.deepEqual([saved.art_item, saved.description, saved.art_size, saved.customer, saved.sold_on, saved.payout],
    ['Ornament', 'Blue sky', '4 inches', 'Morgan', '2026-12-29', 2550]);
  assert.equal(earnings(saved), 2550);
  assert.equal(artRecord({ ...fields, item: 'Painting' }, saved, 'USD').name, 'Painting');
  assert.equal(artRecord({ ...fields, item: 'Other' }, null, 'USD').art_item, 'Other');
  assert.equal(artItem({ art_item: 'Other', name: 'Cards' }), 'Other');
  assert.equal(artItem({ art_item: null, name: 'Other' }), '');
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

test('art photos can be added, preserved, replaced and explicitly removed', async () => {
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: (key) => state.get(key) ?? null, setItem: (key, value) => state.set(key, value) }
  });
  const store = openStore('', '', true);
  const first = 'data:image/jpeg;base64,AAAA';
  const second = 'data:image/jpeg;base64,BBBB';
  await store.save(null, artRecord(fields, null, 'USD', first));
  const [created] = await store.list();
  assert.equal(created.has_photo, true);
  assert.equal(await store.photo(created.id), first);
  const edit = artRecord(fields, created, 'USD');
  assert.equal(Object.hasOwn(edit, 'photo'), false);
  await store.save(created.id, edit);
  assert.equal(await store.photo(created.id), first);
  await store.save(created.id, artRecord(fields, created, 'USD', second));
  assert.equal(await store.photo(created.id), second);
  await store.save(created.id, artRecord(fields, created, 'USD', null));
  assert.equal(await store.photo(created.id), null);
  assert.equal((await store.list())[0].has_photo, false);
});

test('photo preparation reports invalid and unreadable images', async () => {
  await assert.rejects(() => compressPhoto({ type: 'text/plain', size: 10 }), /Choose a photo/);
  await assert.rejects(() => compressPhoto({ type: 'image/png', size: 21 * 1024 * 1024 }), /20 MB/);
  const originalImage = globalThis.Image;
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  let revoked = false;
  try {
    globalThis.Image = class { async decode() { throw new Error('invalid image'); } };
    URL.createObjectURL = () => 'blob:fictional';
    URL.revokeObjectURL = () => { revoked = true; };
    await assert.rejects(() => compressPhoto({ type: 'image/png', size: 10 }), /could not open/);
    assert.equal(revoked, true);
  } finally {
    globalThis.Image = originalImage;
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});
