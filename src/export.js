import { amountKnown, earnings, platformLabelsFor, totalCost, yearSpan } from './sales.js';

const amount = (value) => (value == null ? null : value / 100);
const yesNo = (value) => (value == null ? null : value ? 'Yes' : 'No');

const saleColumns = (art) => [
  { header: 'Item', key: 'name', width: 30 },
  { header: 'Description', key: 'description', width: 30 },
  ...(art ? [{ header: 'Art item type', key: 'art_item', width: 16 }, { header: 'Size', key: 'art_size', width: 16 }] : []),
  { header: 'Platform', key: 'platform', width: 22 },
  { header: 'Category', key: 'category', width: 18 },
  { header: 'Date sold', key: 'sold_on', type: 'date', width: 12 },
  { header: 'Year', key: 'year', width: 11 },
  { header: 'Quantity', key: 'quantity', type: 'number', width: 9 },
  { header: 'Currency', key: 'currency', width: 9 },
  { header: 'Amount entered', key: 'entered', type: 'money' },
  { header: 'Costs subtracted', key: 'costs', type: 'money' },
  { header: 'Amount made', key: 'made', type: 'money' },
  ...(art ? [{ header: 'Customer', key: 'customer', width: 20 }] : []),
  { header: 'Sold from NC', key: 'nc', width: 12 },
  { header: 'Ownership', key: 'mine', width: 11 },
  { header: 'Linked purchase', key: 'purchase', width: 24 },
  { header: 'Listing link', key: 'listing_url', width: 30 },
  { header: 'Notes', key: 'notes', width: 30 },
  { header: 'Needs review', key: 'review', width: 12 },
  { header: 'Has photo', key: 'photo', width: 10 }
];

function saleRow(sale, purchaseFor, displayPlatform) {
  const linked = purchaseFor(sale.purchase_id);
  const withLink = { ...sale, linked_cost: linked?.cost };
  const known = amountKnown(sale);
  return {
    ...sale,
    platform: displayPlatform(sale.platform),
    year: yearSpan(sale),
    entered: amount(sale.payout ?? sale.gross),
    costs: totalCost(withLink) ? amount(totalCost(withLink)) : null,
    made: known ? amount(earnings(withLink)) : null,
    nc: yesNo(sale.sold_in_nc),
    mine: sale.mine == null ? null : sale.mine ? 'Mine' : 'Not mine',
    purchase: linked?.name ?? null,
    review: sale.needs_review ? 'Yes' : null,
    photo: sale.has_photo || sale.photo ? 'Yes' : null
  };
}

const purchaseColumns = [
  { header: 'Item', key: 'name', width: 30 },
  { header: 'Description', key: 'description', width: 30 },
  { header: 'Where bought', key: 'source', width: 20 },
  { header: 'Category', key: 'category', width: 16 },
  { header: 'Date bought', key: 'bought_on', type: 'date', width: 12 },
  { header: 'Year', key: 'purchase_year', type: 'number', width: 8 },
  { header: 'Currency', key: 'currency', width: 9 },
  { header: 'Cost', key: 'cost', type: 'money' },
  { header: 'Resold', key: 'resold', width: 9 },
  { header: 'Needs review', key: 'review', width: 12 }
];

// scope: { label, filtered } describes what was exported, for the About sheet.
// only: 'resale', 'art' or 'purchases' keeps just that sheet (plus About).
export function exportSheets({ sales, purchases, scope, exportedOn, only, allPurchases = purchases, allSales = sales }) {
  const purchaseFor = (id) => allPurchases.find((row) => row.id === id);
  const resold = new Set(allSales.map((sale) => sale.purchase_id).filter(Boolean));
  const displayPlatform = platformLabelsFor(allSales.map((sale) => sale.platform));
  const ledger = (name) => sales.filter((sale) => (sale.ledger ?? 'resale') === name).map((sale) => saleRow(sale, purchaseFor, displayPlatform));
  const about = [
    ['Exported', exportedOn],
    ['What is included', scope],
    ['Amount entered', 'The amount you recorded for the sale. Blank means the amount was not recorded (not zero).'],
    ['Costs subtracted', 'Fees, shipping, item or linked purchase costs recorded on older entries. Blank means none.'],
    ['Amount made', 'Amount entered minus costs subtracted. Negative values are kept as recorded.'],
    ['Year', 'Year of the sale; a range such as 2014–2015 means the sale was recorded for that whole range.'],
    ['Sold from NC', 'Blank means not recorded.'],
    ['Photos', 'Photos are not included in this file. "Has photo" shows which entries have one in the app.'],
    ['Privacy', 'This file was created in your browser and contains your private records. Store and share it carefully.']
  ].map(([topic, detail]) => ({ topic, detail }));
  const sheets = [
    { key: 'resale', name: 'Sales', columns: saleColumns(false), rows: ledger('resale') },
    { key: 'art', name: 'Paintings & ornaments', columns: saleColumns(true), rows: ledger('art') },
    {
      key: 'purchases', name: 'Clothing purchases', columns: purchaseColumns,
      rows: purchases.map((row) => ({ ...row, cost: amount(row.cost), resold: resold.has(row.id) ? 'Yes' : 'No', review: row.needs_review ? 'Yes' : null }))
    },
    { name: 'About', columns: [{ header: 'Topic', key: 'topic', width: 18 }, { header: 'Details', key: 'detail', width: 90 }], rows: about }
  ];
  return only ? sheets.filter((sheet) => sheet.key === only || sheet.name === 'About') : sheets;
}
