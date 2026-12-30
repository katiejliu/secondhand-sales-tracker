const saleFields = ['name', 'description', 'platform', 'category', 'sold_on', 'listing_url', 'sale_year', 'sale_year_end', 'quantity', 'mine', 'sold_in_nc',
  'currency', 'gross', 'payout', 'needs_review', 'ledger', 'customer', 'art_item', 'art_size', 'notes', 'fees', 'shipping', 'item_cost', 'other', 'photo'];
const purchaseFields = ['name', 'description', 'source', 'category', 'bought_on', 'purchase_year', 'currency', 'cost', 'needs_review'];
const pick = (row, fields) => Object.fromEntries(fields.filter((key) => row[key] !== undefined).map((key) => [key, row[key]]));
const keyOf = (row) => row.import_key || `local:${row.id}`;

export function readBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error('This is not a Secondhand backup file.', { cause: error });
  }
  if (data?.format !== 'secondhand-backup' || data.version !== 1 || !Array.isArray(data.sales) ||
      !Array.isArray(data.purchases) || !Array.isArray(data.archives)) {
    throw new Error('This is not a supported Secondhand backup file.');
  }
  return data;
}

export function summarizeBackup(data) {
  return {
    sales: data.sales.length, purchases: data.purchases.length, archives: data.archives.length,
    review: data.sales.filter((row) => row.needs_review).length + data.purchases.filter((row) => row.needs_review).length
  };
}

// Stable keys make re-running a migration skip records that already moved, so nothing is duplicated.
export async function migrate(store, data) {
  const purchases = data.purchases.map((row) => ({
    ...pick(row, purchaseFields),
    purchase_year: row.purchase_year ?? Number(row.bought_on?.slice(0, 4)),
    needs_review: Boolean(row.needs_review), import_key: keyOf(row)
  }));
  const { ids, added: purchasesAdded } = purchases.length ? await store.importPurchases(purchases) : { ids: new Map(), added: 0 };
  const purchaseKeys = new Map(data.purchases.map((row) => [row.id, keyOf(row)]));
  const sales = data.sales.map((row) => ({
    ...pick(row, saleFields),
    sale_year: row.sale_year ?? Number(row.sold_on?.slice(0, 4)),
    needs_review: Boolean(row.needs_review), photo: row.photo ?? null,
    purchase_id: row.purchase_id ? ids.get(purchaseKeys.get(row.purchase_id)) ?? null : null,
    import_key: keyOf(row)
  }));
  const salesAdded = sales.length ? await store.import(sales) : 0;
  let archivesAdded = 0;
  for (const archive of data.archives) {
    if (await store.saveArchive({ filename: archive.filename, checksum: archive.checksum, contents: archive.contents })) archivesAdded++;
  }
  return {
    salesAdded, salesSkipped: sales.length - salesAdded,
    purchasesAdded, purchasesSkipped: purchases.length - purchasesAdded,
    archivesAdded, archivesSkipped: data.archives.length - archivesAdded
  };
}
