import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectCsv } from '../src/csv.js';

test('CSV import accepts quoted values and mixed currencies while reporting invalid rows', async () => {
  const file = new File([
    'name,platform,sold_on,currency,gross,category,quantity,shipping,listing_url\r\n' +
    '"Shirt, ""mint""",Vinted,2026-03-15,USD,19.50,Clothing,2,2.50,https://example.test/1\r\n' +
    'Lamp,Depop,2026-03-01,GBP,10,,,,\r\n' +
    'Invalid,Vinted,2026-02-31,USD,4,,,,\r\n'
  ], 'Fictional.csv');
  const result = await inspectCsv(file);
  assert.equal(result.invalid, 1);
  assert.match(result.invalidRows[0], /Record 4.*date/);
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map(({ currency, gross, quantity }) => [currency, gross, quantity]),
    [['USD', 1950, 2], ['GBP', 1000, 1]]);
  assert.equal(result.records[0].name, 'Shirt, "mint"');
  assert.match(result.records[0].import_key, /^csv:[a-f0-9]{64}:2$/);
});
