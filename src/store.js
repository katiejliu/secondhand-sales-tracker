import { createAuthSession } from './auth-session.js';
import { localDate } from './sales.js';
import { artMappingGuardFields, conditionalArtUpdate } from './art-reconcile.js';

const demoKey = 'secondhand-fictional-demo-v1';
const purchaseKey = 'secondhand-fictional-purchases-v1';
const fields = 'id,name,description,platform,category,sold_on,listing_url,sale_year,sale_year_end,quantity,mine,sold_in_nc,currency,gross,payout,needs_review,ledger,customer,art_item,art_size,notes,import_key,fees,shipping,item_cost,purchase_id,other,has_photo';
const pageSize = 250;

function demoSales() {
  const now = new Date();
  const samples = [
    ['Linen blazer', 'Vinted', 'Clothing', 0, 12, 6400, 0, 450, 1800],
    ['Oak side table', 'Facebook Marketplace', 'Home', 0, 7, 9500, 0, 0, 2300],
    ['Canvas sneakers', 'Depop', 'Shoes', 1, 21, 4800, 410, 600, 1100],
    ['Wool coat', 'Vinted', 'Clothing', 1, 10, 11200, 0, 500, 3000],
    ['Ceramic lamp', 'Facebook Marketplace', 'Home', 2, 14, 8200, 0, 0, 2400],
    ['Silk scarf', 'Depop', 'Accessories', 3, 5, 5500, 350, 350, 1000],
    ['Pleated skirt', 'Vinted', 'Clothing', 3, 19, 4500, 0, 375, 700],
    ['Leather tote', 'Depop', 'Accessories', 4, 17, 5700, 500, 525, 1400],
    ['Vintage denim', 'Vinted', 'Clothing', 5, 9, 3700, 0, 500, 1200]
  ];
  return samples.map(([name, platform, category, monthsAgo, day, gross, fees, shipping, item_cost], i) => ({
    id: `sample-${i}`, name, platform, category, gross, fees, shipping, item_cost, other: 0,
    sold_on: localDate(new Date(now.getFullYear(), now.getMonth() - monthsAgo, monthsAgo ? day : Math.min(day, now.getDate()))),
    sale_year: new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1).getFullYear(),
    currency: 'USD', photo: null, quantity: 1, mine: true,
    ...(i === 0 ? { purchase_id: 'demo-purchase-1', item_cost: 0 } : {})
  }));
}

function openLocal(privateMode) {
  const salesKey = privateMode ? 'secondhand-private-local-sales-v1' : demoKey;
  const purchasesKey = privateMode ? 'secondhand-private-local-purchases-v1' : purchaseKey;
  const archivesKey = 'secondhand-private-local-workbooks-v1';
  const read = () => {
    const stored = localStorage.getItem(salesKey);
    return stored === null ? privateMode ? [] : demoSales() : JSON.parse(stored);
  };
  const write = (rows) => localStorage.setItem(salesKey, JSON.stringify(rows));
  const readPurchases = () => {
    const stored = localStorage.getItem(purchasesKey);
    if (stored !== null) return JSON.parse(stored);
    if (privateMode) return [];
    return [
      { id: 'demo-purchase-1', name: 'Linen blazer', source: 'Sample thrift shop', category: 'Clothing', bought_on: localDate(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)), purchase_year: new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).getFullYear(), currency: 'USD', cost: 1800 },
      { id: 'demo-purchase-2', name: 'Striped cotton shirt', source: 'Sample vintage market', category: 'Clothing', bought_on: localDate(), purchase_year: new Date().getFullYear(), currency: 'USD', cost: 2400 }
    ];
  };
  const writePurchases = (rows) => localStorage.setItem(purchasesKey, JSON.stringify(rows));
  const readArchives = () => {
    if (!privateMode) throw new Error('Workbook archives are disabled in the shared demo.');
    return JSON.parse(localStorage.getItem(archivesKey) ?? '[]');
  };
  return {
    local: true,
    demo: !privateMode,
    async list() {
      return read().map(({ photo, ...row }) => ({ ...row, has_photo: Boolean(photo) }));
    },
    async photo(id) {
      const row = read().find((sale) => sale.id === id);
      if (!row) throw new Error('This sale no longer exists. Refresh and try again.');
      return row.photo;
    },
    async save(id, values) {
      const rows = read();
      const index = rows.findIndex((sale) => sale.id === id);
      if (id && index < 0) throw new Error('This sale no longer exists. Refresh and try again.');
      if (values.purchase_id) {
        const purchase = readPurchases().find((row) => row.id === values.purchase_id);
        if (!purchase || purchase.currency !== values.currency || values.quantity !== 1 || values.item_cost !== 0 ||
            rows.some((row) => row.purchase_id === values.purchase_id && row.id !== id)) {
          throw new Error('Select an unlinked purchase in the sale currency and set quantity to one.');
        }
      }
      if (id) rows[index] = { ...rows[index], ...values };
      else rows.push({ id: crypto.randomUUID(), photo: null, ...values });
      write(rows);
    },
    async prepareArtMapping() {
      return async (expected, patch) => {
        const rows = read();
        const index = rows.findIndex((row) => row.id === expected.id);
        if (index < 0 || artMappingGuardFields.some((key) => (rows[index][key] ?? null) !== expected[key])) return false;
        rows[index] = { ...rows[index], ...patch };
        write(rows);
        return true;
      };
    },
    async import(rows) {
      const current = read();
      const keys = new Set(current.map((sale) => sale.import_key));
      const added = rows.filter((sale) => !keys.has(sale.import_key));
      write([...current, ...added.map((sale) => ({ id: crypto.randomUUID(), photo: null, ...sale }))]);
      return added.length;
    },
    async remove(id) {
      const rows = read();
      const remaining = rows.filter((sale) => sale.id !== id);
      if (rows.length === remaining.length) throw new Error('This sale no longer exists. Refresh and try again.');
      write(remaining);
    },
    async listPurchases() {
      return readPurchases();
    },
    async savePurchase(id, values) {
      const current = readPurchases();
      const index = current.findIndex((purchase) => purchase.id === id);
      if (id && index < 0) throw new Error('This purchase no longer exists.');
      if (id && current[index].currency !== values.currency && read().some((sale) => sale.purchase_id === id)) {
        throw new Error('Unlink the resale before changing the purchase currency.');
      }
      if (id) current[index] = { ...current[index], ...values };
      else current.push({ id: crypto.randomUUID(), ...values });
      writePurchases(current);
    },
    async removePurchase(id) {
      if (read().some((sale) => sale.purchase_id === id)) throw new Error('Unlink the resale before deleting this purchase.');
      const current = readPurchases();
      const remaining = current.filter((purchase) => purchase.id !== id);
      if (current.length === remaining.length) throw new Error('This purchase no longer exists.');
      writePurchases(remaining);
    },
    async importPurchases(rows) {
      const current = readPurchases();
      const ids = new Map(current.filter((row) => row.import_key).map((row) => [row.import_key, row.id]));
      let added = 0;
      for (const row of rows) {
        if (ids.has(row.import_key)) continue;
        const id = crypto.randomUUID();
        current.push({ ...row, id });
        ids.set(row.import_key, id);
        added++;
      }
      writePurchases(current);
      return { ids, added };
    },
    async markReviewed(kind, ids) {
      const wanted = new Set(ids);
      if (kind === 'sale') write(read().map((row) => wanted.has(row.id) ? { ...row, needs_review: false } : row));
      else writePurchases(readPurchases().map((row) => wanted.has(row.id) ? { ...row, needs_review: false } : row));
    },
    async exportBackup() {
      if (!privateMode) throw new Error('The demo has no personal data to export.');
      return { format: 'secondhand-backup', version: 1, exported_at: new Date().toISOString(),
        sales: read(), purchases: readPurchases(), archives: readArchives() };
    },
    async listArchives() {
      return readArchives().map(({ id, filename, created_at }) => ({ id, filename, created_at }));
    },
    async saveArchive(record) {
      const current = readArchives();
      if (current.some((item) => item.checksum === record.checksum)) return false;
      try {
        localStorage.setItem(archivesKey, JSON.stringify([
          { ...record, id: crypto.randomUUID(), created_at: new Date().toISOString() }, ...current
        ]));
      } catch (error) {
        throw new Error('Could not save an archive in this browser. Check storage limits and keep the original file.', { cause: error });
      }
      return true;
    },
    async readArchive(id) {
      const row = readArchives().find((archive) => archive.id === id);
      if (!row) throw new Error('This archive is no longer available.');
      return row;
    },
    async removeArchive(id) {
      localStorage.setItem(archivesKey, JSON.stringify(readArchives().filter((archive) => archive.id !== id)));
    }
  };
}

function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export function openStore(url, key, privateMode = false) {
  if (!url && !key) return openLocal(privateMode);
  if (privateMode) throw new Error('Choose private local mode or Supabase sync, not both.');
  if (!url || !key) throw new Error('Configure both the Supabase URL and publishable key, or clear both for demo mode.');
  if (!key.startsWith('sb_publishable_')) throw new Error('Use a Supabase publishable key (sb_publishable_), never a secret or service-role key.');
  const auth = createAuthSession(url, key);
  const sales = () => auth.client.from('sales');
  const purchases = () => auth.client.from('purchases');
  const archives = () => auth.client.from('workbook_archives');
  async function allPages(startQuery) {
    const records = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = unwrap(await startQuery().order('id', { ascending: false }).range(offset, offset + pageSize - 1));
      records.push(...page);
      if (page.length < pageSize) return records;
    }
  }
  return {
    local: false,
    demo: false,
    onAuthChange(callback) {
      auth.onAuthChange(callback);
    },
    async signIn(email, password, captchaToken, remember) {
      await auth.signIn(email, password, captchaToken, remember);
    },
    async signUp(email, password, captchaToken, emailRedirectTo, remember) {
      return auth.signUp(email, password, captchaToken, emailRedirectTo, remember);
    },
    async resetEmail(email, captchaToken, redirectTo) {
      unwrap(await auth.client.auth.resetPasswordForEmail(email, { captchaToken, redirectTo }));
    },
    async updatePassword(password) {
      unwrap(await auth.client.auth.updateUser({ password }));
    },
    async signOut() {
      await auth.signOut();
    },
    async list() {
      return allPages(() => sales().select(fields)
          .order('sale_year', { ascending: false }).order('sold_on', { ascending: false, nullsFirst: false })
      );
    },
    async photo(id) {
      const row = unwrap(await sales().select('photo').eq('id', id).single());
      return row.photo;
    },
    async save(id, values) {
      const query = id ? sales().update(values).eq('id', id) : sales().insert(values);
      unwrap(await query.select('id').single());
    },
    async prepareArtMapping(owner) {
      const client = auth.client;
      const { data: { user }, error } = await client.auth.getUser();
      if (error) throw new Error(error.message);
      if (!user || user.id !== owner) throw new Error('The signed-in account changed. Refresh the preview.');
      return async (expected, patch) => unwrap(await conditionalArtUpdate(client, owner, expected, patch)).length === 1;
    },
    async import(rows) {
      let added = 0;
      for (let i = 0; i < rows.length; i += 25) {
        added += unwrap(await sales().upsert(rows.slice(i, i + 25), {
          onConflict: 'owner_id,import_key', ignoreDuplicates: true
        }).select('id')).length;
      }
      return added;
    },
    async remove(id) {
      unwrap(await sales().delete().eq('id', id).select('id').single());
    },
    async listPurchases() {
      return allPages(() => purchases().select('id,name,description,source,category,bought_on,purchase_year,currency,cost,needs_review')
        .order('purchase_year', { ascending: false }).order('bought_on', { ascending: false, nullsFirst: false }));
    },
    async importPurchases(rows) {
      let added = 0;
      const ids = new Map();
      for (let i = 0; i < rows.length; i += 100) {
        const chunk = rows.slice(i, i + 100);
        added += unwrap(await purchases().upsert(chunk, { onConflict: 'owner_id,import_key', ignoreDuplicates: true })
          .select('id')).length;
        for (const row of unwrap(await purchases().select('id,import_key').in('import_key', chunk.map((item) => item.import_key)))) {
          ids.set(row.import_key, row.id);
        }
      }
      return { ids, added };
    },
    async markReviewed(kind, ids) {
      const table = kind === 'sale' ? sales : purchases;
      for (let i = 0; i < ids.length; i += 100) {
        unwrap(await table().update({ needs_review: false }).in('id', ids.slice(i, i + 100)).select('id'));
      }
    },
    async savePurchase(id, values) {
      const query = id ? purchases().update(values).eq('id', id) : purchases().insert(values);
      unwrap(await query.select('id').single());
    },
    async removePurchase(id) {
      unwrap(await purchases().delete().eq('id', id).select('id').single());
    },
    async listArchives() {
      return allPages(() => archives().select('id,filename,created_at').order('created_at', { ascending: false }));
    },
    async saveArchive(record) {
      const added = unwrap(await archives().upsert(record, { onConflict: 'owner_id,checksum', ignoreDuplicates: true }).select('id'));
      return added.length > 0;
    },
    async readArchive(id) {
      return unwrap(await archives().select('filename,contents').eq('id', id).single());
    },
    async removeArchive(id) {
      unwrap(await archives().delete().eq('id', id).select('id').single());
    }
  };
}

export const browserLedger = () => openLocal(true);
