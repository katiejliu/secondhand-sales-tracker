import assert from 'node:assert/strict';
import test from 'node:test';
import { openStore } from '../src/store.js';

test('the private browser ledger starts blank and persists independently from the demo', async () => {
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: {
      getItem: (key) => state.get(key) ?? null,
      setItem: (key, value) => state.set(key, value)
    }
  });
  const local = openStore('', '', true);
  assert.deepEqual(await local.list(), []);
  await local.import([{ name: 'Fictional imported payout', gross: 0, payout: 900, needs_review: true, import_key: '2025:2' }]);
  const archive = { filename: 'Fictional.xlsx', checksum: 'a'.repeat(64), contents: 'AAAA' };
  assert.equal(await local.saveArchive(archive), true);
  const reopened = openStore('', '', true);
  assert.equal((await reopened.list())[0].payout, 900);
  assert.equal(await reopened.saveArchive(archive), false);
  const [{ id }] = await reopened.listArchives();
  assert.equal((await reopened.readArchive(id)).contents, 'AAAA');
  const demo = openStore('', '');
  assert.equal((await demo.list()).some((sale) => sale.needs_review), false);
  await assert.rejects(() => demo.listArchives(), /disabled/);
});
