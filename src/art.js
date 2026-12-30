import { amountKnown, cents } from './sales.js';

export function artItem(row) {
  if (row?.art_item === 'Painting' || row?.art_item === 'Ornament') return row.art_item;
  const name = row?.name?.trim().toLowerCase();
  return name === 'painting' ? 'Painting' : name === 'ornament' ? 'Ornament' : '';
}

export function artRecord(values, existing, currency) {
  const item = values.item;
  if (item !== 'Painting' && item !== 'Ornament' && !(existing && item === '')) {
    throw new Error('Choose Painting or Ornament.');
  }
  const date = values.date || null;
  if (!date && (!existing || existing.sold_on)) throw new Error('Choose a date.');
  const price = values.price.trim();
  if (!price && (!existing || amountKnown(existing))) throw new Error('Enter a price.');
  const record = {
    art_item: item || null,
    art_size: values.size.trim() || null,
    description: values.description.trim() || null,
    customer: values.customer.trim() || null,
    sold_on: date,
    sale_year: date ? Number(date.slice(0, 4)) : existing.sale_year,
    sale_year_end: date ? null : existing?.sale_year_end ?? null
  };
  if (existing?.art_item && existing.name === existing.art_item && item) record.name = item;
  if (price) {
    const amount = cents(price, false, true);
    if (existing && existing.payout == null) {
      if (amount < 0) throw new Error('This older price before fees cannot be negative.');
      record.gross = amount;
    } else {
      record.payout = amount;
      if (!existing) record.gross = 0;
    }
  }
  if (!existing) Object.assign(record, {
    name: item, platform: 'Unspecified', category: 'Art', currency,
    quantity: 1, mine: true, ledger: 'art',
    fees: 0, shipping: 0, item_cost: 0, other: 0, needs_review: false
  });
  return record;
}
