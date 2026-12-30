import assert from 'node:assert/strict';
import test from 'node:test';
import { artMappingGuardFields, conditionalArtUpdate, planArtMapping, proposeArtMapping } from '../src/art-reconcile.js';
import { openStore } from '../src/store.js';

const painting = {
  id: 'one', ledger: 'art', platform: 'Paintings', name: '9x12 house',
  description: 'From Paintings, row 42', notes: 'Original notes', art_item: null, art_size: null,
  customer: 'Sample customer', sold_on: null, sale_year: 2022, payout: 3500
};

test('proposes only evidence-backed fields without discarding provenance or existing edits', () => {
  assert.deepEqual(proposeArtMapping(painting).patch, {
    art_item: 'Painting', art_size: '9x12', description: '9x12 house · From Paintings, row 42'
  });
  assert.deepEqual(proposeArtMapping({ ...painting, art_item: 'Ornament', art_size: 'custom' }).patch,
    { description: '9x12 house · From Paintings, row 42' });
  assert.equal(proposeArtMapping({ ...painting, description: 'My edited description' }), null);
  assert.equal(proposeArtMapping({ ...painting, ledger: 'resale' }), null);
  assert.equal(proposeArtMapping({ ...painting, platform: 'Other' }), null);
  assert.equal(proposeArtMapping({ ...painting, description: 'From Paintings, row 42 · my note' }), null);
  assert.equal(proposeArtMapping({ ...painting, name: 'Paintings row 118' }), null);
  assert.deepEqual(proposeArtMapping({ ...painting, name: 'Paintings row 42', notes: 'Column B (item or customer unclear): dog painting · Status: Paid' }).patch,
    { art_item: 'Painting', description: 'dog painting · From Paintings, row 42' });
  assert.deepEqual(proposeArtMapping({ ...painting, name: 'Paintings row 42', notes: 'Column B (item or customer unclear): pointe shoe reindeer · Status: Paid' }).patch,
    { description: 'pointe shoe reindeer · From Paintings, row 42' });
  const mixed = proposeArtMapping({ ...painting, name: 'pottery, cards and bags' }).patch;
  assert.deepEqual(mixed, { description: 'pottery, cards and bags · From Paintings, row 42' });
  assert.equal(proposeArtMapping({ ...painting, name: 'Painting and ornament' }).patch.art_item, undefined);
  assert.equal(proposeArtMapping({ ...painting, name: 'Dog', platform: 'Ornament orders', description: 'From Ornament Sales, row 3' }).patch.art_item, 'Ornament');
  assert.equal(proposeArtMapping({ ...painting, name: '3 paintings', platform: 'Lew Wilson', description: 'From Lew Wilson, row 7' }).patch.art_item, 'Painting');
  assert.deepEqual(proposeArtMapping({ ...painting, name: 'Drawing of a pet', description: 'From Paintings, row 131 · Listed under the "2014-15" heading in row 130 (sold sometime in 2014–2015)' }).patch,
    { description: 'Drawing of a pet · From Paintings, row 131 · Listed under the "2014-15" heading in row 130 (sold sometime in 2014–2015)' });
});

test('conditional application skips concurrent edits, preserves other fields, and is repeatable', async () => {
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: (key) => state.get(key) ?? null, setItem: (key, value) => state.set(key, value) }
  });

  const store = openStore('', '', true);
  await store.save(null, painting);
  const [before] = await store.list();
  const proposal = proposeArtMapping(before);
  const update = await store.prepareArtMapping();
  await store.save(before.id, { notes: 'User edited notes' });
  assert.equal(await update(proposal.expected, proposal.patch), false);
  assert.equal((await store.list())[0].art_item, null);
  const edited = (await store.list())[0];
  const current = proposeArtMapping(edited);
  assert.equal(await update(current.expected, current.patch), true);
  const [after] = await store.list();
  assert.equal(after.customer, painting.customer);
  assert.equal(after.payout, painting.payout);
  assert.equal(after.sold_on, null);
  assert.equal(after.sale_year, 2022);
  assert.equal(after.notes, 'User edited notes');
  assert.equal(after.description, '9x12 house · From Paintings, row 42');
  assert.equal(proposeArtMapping(after), null);
  assert.equal(planArtMapping([after]).proposals.length, 0);
});

test('authenticated update scopes owner and guards every input used in the proposal', () => {
  const operations = [];
  const query = {
    update(value) { operations.push(['update', value]); return this; },
    eq(key, value) { operations.push(['eq', key, value]); return this; },
    is(key, value) { operations.push(['is', key, value]); return this; },
    select(value) { operations.push(['select', value]); return this; }
  };
  const client = { from(table) { operations.push(['from', table]); return query; } };
  const proposal = proposeArtMapping(painting);
  conditionalArtUpdate(client, 'account-id', proposal.expected, proposal.patch);
  assert.deepEqual(operations.slice(0, 4), [
    ['from', 'sales'], ['update', proposal.patch], ['eq', 'id', 'one'], ['eq', 'owner_id', 'account-id']
  ]);
  for (const key of artMappingGuardFields) {
    const value = proposal.expected[key];
    assert.ok(operations.some((operation) => operation[0] === (value === null ? 'is' : 'eq') && operation[1] === key && operation[2] === value));
  }
});
