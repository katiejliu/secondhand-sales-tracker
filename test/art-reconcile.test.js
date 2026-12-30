import assert from 'node:assert/strict';
import test from 'node:test';
import { artMappingGuardFields, conditionalArtUpdate, planArtCustomers, planArtMapping, planArtMonthDates, proposeArtMapping } from '../src/art-reconcile.js';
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

test('customer suggestions use clear person and marketplace notes, never replace an existing customer', async () => {
  const rows = [
    { ...painting, id: 'a', customer: null, notes: 'Sold via: Ada - FB Marketplace · Status: Paid' },
    { ...painting, id: 'b', customer: '', notes: 'Sold via: FB Marketplace - Bea · Status: Paid' },
    { ...painting, id: 'c', customer: 'Edited name', notes: 'Sold via: Cara - FB Marketplace' },
    { ...painting, id: 'd', customer: null, notes: 'Sold via: Facebook Marketplace' },
    { ...painting, id: 'e', customer: null, notes: 'Sold via: Craft Fair' },
    { ...painting, id: 'f', customer: null, ledger: 'resale', notes: 'Sold via: Ada - FB Marketplace' }
  ];
  const plan = planArtCustomers(rows);
  assert.deepEqual(plan.proposals.map(({ patch }) => patch.customer), ['Ada', 'Bea']);
  assert.equal(plan.existing, 1);
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: (key) => state.get(key) ?? null, setItem: (key, value) => state.set(key, value) }
  });

  const store = openStore('', '', true);
  await store.save(null, rows[0]);
  const before = (await store.list())[0];
  const proposal = planArtCustomers([before]).proposals[0];
  const update = await store.prepareArtMapping();
  await store.save(before.id, { customer: 'Different name' });
  assert.equal(await update(proposal.expected, proposal.patch), false);
  assert.equal((await store.list())[0].customer, 'Different name');
  await store.save(before.id, { customer: null });
  assert.equal(await update(proposal.expected, proposal.patch), true);
  const after = (await store.list())[0];
  assert.equal(after.customer, 'Ada');
  assert.equal(after.notes, rows[0].notes);
  assert.equal(planArtCustomers([after]).proposals.length, 0);
});

test('recorded months map to day one without changing dates, ranges, or ambiguous sources', async () => {
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const rows = months.map((month, i) => ({ ...painting, id: String(i), sale_year: 2026,
      description: `Example · Month: ${month} · From Paintings, row ${i + 1}` }));
    const plan = planArtMonthDates([...rows,
      { ...rows[0], id: 'existing', sold_on: '2026-01-19' },
      { ...rows[0], id: 'range', sale_year_end: 2027 },
      { ...rows[0], id: 'ambiguous', description: 'Month: May · Month: June · From Paintings, row 1' },
      { ...rows[0], id: 'invalid', sale_year: null },
      { ...rows[0], id: 'other-platform', platform: 'Other' },
      { ...rows[0], id: 'no-month', description: 'From Paintings, row 1' },
      { ...rows[0], id: 'sale', ledger: 'resale' }
    ]);
    assert.deepEqual(plan.proposals.map(({ patch }) => patch.sold_on),
      months.map((_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`));
    assert.deepEqual(plan.skipped, { noMonth: 1, dated: 1, range: 1, unclear: 3 });
    const state = new Map();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: (key) => state.get(key) ?? null, setItem: (key, value) => state.set(key, value) }
    });
    const store = openStore('', '', true);
    await store.save(null, rows[0]);
    const before = (await store.list())[0];
    const proposal = planArtMonthDates([before]).proposals[0];
    const update = await store.prepareArtMapping();
    await store.save(before.id, { sold_on: '2026-01-19' });
    assert.equal(await update(proposal.expected, proposal.patch), false);
    await store.save(before.id, { sold_on: null, sale_year: 2025 });
    assert.equal(await update(proposal.expected, proposal.patch), false);
    await store.save(before.id, { sale_year: 2026 });
    assert.equal(await update(proposal.expected, proposal.patch), true);
    const after = (await store.list())[0];
    assert.equal(after.sold_on, '2026-01-01');
    assert.equal(after.description, rows[0].description);
    assert.equal(after.notes, rows[0].notes);
    assert.equal(after.payout, rows[0].payout);
    assert.equal(planArtMonthDates([after]).proposals.length, 0);
});
