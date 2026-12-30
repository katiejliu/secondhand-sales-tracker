import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('database keeps records and photos private and prevents double-linking purchases', async () => {
  const db = new PGlite();
  const a = '10000000-0000-0000-0000-000000000001';
  const b = '10000000-0000-0000-0000-000000000002';
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      insert into auth.users values ('${a}'), ('${b}');
    `);
    await db.exec(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
    const as = async (id) => {
      await db.exec('reset role; set role authenticated;');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    };
    const addSale = (purchase, currency = 'USD', itemCost = 0) => db.query(`
      insert into public.sales (name, platform, category, sale_year, quantity, currency, gross, item_cost, purchase_id, photo)
      values ('Coat', 'Depop', 'Clothing', 2025, 1, $1, 2000, $2, $3, 'data:image/jpeg;base64,AAAA')
      returning id`, [currency, itemCost, purchase]);

    await as(a);
    const { rows: [{ id: purchase }] } = await db.query(`
      insert into public.purchases (name, category, source, bought_on, purchase_year, currency, cost)
      values ('Coat','Clothing','Thrift shop','2025-01-03',2025,'USD',800) returning id`);
    await as(b);
    await assert.rejects(() => addSale(purchase), { code: '23503' });
    await as(a);
    await assert.rejects(() => addSale(purchase, 'GBP'), { code: '23503' });
    await assert.rejects(() => addSale(purchase, 'USD', 800), { code: '23514' });
    const { rows: [{ id: sale }] } = await addSale(purchase);
    await assert.rejects(() => addSale(purchase), { code: '23505' });
    await assert.rejects(() => db.query('delete from public.purchases where id = $1', [purchase]), { code: '23503' });
    assert.deepEqual((await db.query('select photo, has_photo from public.sales')).rows,
      [{ photo: 'data:image/jpeg;base64,AAAA', has_photo: true }]);
    const importSale = () => db.query(`
      insert into public.sales (name, platform, category, sale_year, currency, gross, import_key)
      values ('Imported sale', 'Vinted', 'Clothing', 2025, 'USD', 1000, '2025:2')
      on conflict (owner_id, import_key) do nothing returning id`);
    assert.equal((await importSale()).rows.length, 1);
    assert.equal((await importSale()).rows.length, 0);
    const yearOnly = () => db.query(`insert into public.purchases (name, category, source, purchase_year, currency, cost, needs_review, import_key)
      values ('Scarf','Clothing','Market',2019,'USD',500,true,'map:0123456789abcdef:7') on conflict (owner_id, import_key) do nothing returning id`);
    assert.equal((await yearOnly()).rows.length, 1);
    assert.equal((await yearOnly()).rows.length, 0);
    await assert.rejects(() => db.query("insert into public.purchases (name, category, source, bought_on, purchase_year, currency, cost) values ('x','x','x','2020-01-01',2021,'USD',1)"), { code: '23514' });
    await db.query("insert into public.workbook_archives (filename, checksum, contents) values ('Fictional.xlsx', repeat('a',64), 'AAAA')");

    await db.exec("reset role; alter table public.sales drop constraint sales_art_item_check, add constraint sales_art_item_check check (art_item in ('Painting', 'Ornament'));");
    await as(a);
    const addArt = (item) => db.query(`insert into public.sales (name, platform, category, sale_year, currency, ledger, art_item)
      values ('Sample','Unspecified','Art',2026,'USD','art',$1) returning id`, [item]);
    await assert.rejects(() => addArt('Other'), { code: '23514' });
    const originalArt = await addArt('Painting');
    await db.exec('reset role');
    await db.exec(await readFile(new URL('../scripts/art-other-migration.sql', import.meta.url), 'utf8'));
    await as(a);
    assert.equal((await addArt('Other')).rows.length, 1);
    assert.equal((await addArt(null)).rows.length, 1);
    await assert.rejects(() => addArt('Invalid'), { code: '23514' });
    assert.deepEqual((await db.query('select art_item from public.sales where id = $1', [originalArt.rows[0].id])).rows,
      [{ art_item: 'Painting' }]);

    await as(b);
    assert.deepEqual((await db.query('select photo from public.sales')).rows, []);
    assert.deepEqual((await db.query('select id from public.purchases')).rows, []);
    assert.deepEqual((await db.query('select contents from public.workbook_archives')).rows, []);
    assert.deepEqual((await db.query('update public.sales set gross = 0 where id = $1 returning id', [sale])).rows, []);
    assert.equal((await importSale()).rows.length, 1);
    await db.exec('reset role; set role anon;');
    await assert.rejects(() => db.query('select photo from public.sales'), { code: '42501' });
  } finally {
    await db.close();
  }
});
