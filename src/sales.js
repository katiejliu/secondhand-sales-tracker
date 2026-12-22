export const currencies = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD'];
export const platforms = ['Vinted', 'Facebook Marketplace', 'Depop', 'eBay', 'Poshmark', 'Mercari', 'Other'];
export const categories = ['Clothing', 'Shoes', 'Accessories', 'Electronics', 'Home & decor', 'Furniture', 'Books', 'Art', 'Collectibles', 'Beauty', 'Sporting goods', 'Other', 'Uncategorized'];
export const costs = ['fees', 'shipping', 'item_cost', 'other'];

const categoryWords = {
  Clothing: /\b(shirts?|t[\s-]?shirts?|tees?|skirts?|dresses?|blouses?|blazers?|coats?|jackets?|jeans|trousers|shorts|sweaters?|cardigans?|hoodies?|leggings)\b/i,
  Shoes: /\b(shoes?|sneakers?|trainers?|boots?|sandals?|loafers?|heels?|slippers?)\b/i,
  Accessories: /\b(handbags?|totes?|necklaces?|earrings?|bracelets?|belts?|scarves|scarfs?|sunglasses|purses?|wallets?|hats?)\b/i,
  Electronics: /\b(laptops?|phones?|tablets?|monitors?|headphones?|speakers?|keyboards?|chargers?|cameras?)\b/i,
  'Home & decor': /\b(lamps?|vases?|curtains?|rugs?|cushions?|dinnerware|mugs?|candles?)\b/i,
  Furniture: /\b(tables?|chairs?|sofas?|dressers?|desks?|bookcases?|stools?|cabinets?)\b/i,
  Books: /\b(books?|paperbacks?|hardcovers?|novels?|cookbooks?|textbooks?)\b/i,
  Art: /\b(paintings?|watercolou?rs?|etchings?|lithographs?|sculptures?)\b/i,
  Collectibles: /\b(collectibles?|figurines?|trading cards?|action figures?)\b/i,
  Beauty: /\b(perfumes?|lipsticks?|makeup|skincare|eyeshadows?|serums?)\b/i,
  'Sporting goods': /\b(dumbbells?|bicycles?|skateboards?|tennis rackets?|yoga mats?|golf clubs?)\b/i
};

const sourceRow = (key) => {
  const match = /^(20\d\d|map:[a-f0-9]{16}|csv:[a-f0-9]{64}):(\d{1,6})$/.exec(key ?? '');
  return match ? { source: match[1], row: Number(match[2]) } : null;
};

// Newest first: by date, then year; rows from the same imported sheet keep reverse spreadsheet order.
export function newestFirst(a, b, year = 'sale_year', date = 'sold_on') {
  const left = sourceRow(a.import_key);
  const right = sourceRow(b.import_key);
  return (b[year] ?? 0) - (a[year] ?? 0) || (b[date] ?? '').localeCompare(a[date] ?? '') ||
    Number(Boolean(left)) - Number(Boolean(right)) ||
    (left && right ? left.source.localeCompare(right.source) || right.row - left.row : 0) ||
    a.name.localeCompare(b.name);
}

export function suggestCategory(description) {
  const matches = Object.entries(categoryWords).filter(([, words]) => words.test(description));
  return matches.length === 1 ? matches[0][0] : null;
}

export function listingLink(value) {
  const text = value?.trim();
  if (!text) return null;
  const invalid = 'Paste a full HTTPS listing link without embedded credentials.';
  if (!/^https:\/\/[^/?#\\\s]+/i.test(text) || /[\u0000-\u001f\u007f\\]/.test(text)) throw new Error(invalid);
  let url;
  try {
    url = new URL(text);
  } catch (error) {
    throw new Error(invalid, { cause: error });
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) {
    throw new Error(invalid);
  }
  return url.href;
}

export function cents(value, optional = false) {
  const text = value.trim().replace(',', '.');
  if (!text && optional) return 0;
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error('Enter amounts from 0 to 9,999,999.99 with up to two decimal places. Do not use thousands separators.');
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export const totalCost = (sale) => sale.fees + sale.shipping + sale.other + (sale.linked_cost ?? sale.item_cost);
export const amountKnown = (sale) => sale.payout != null || sale.gross != null;
export const earnings = (sale) => (sale.payout ?? sale.gross ?? 0) - totalCost(sale);

export function totals(sales) {
  return sales.reduce((result, sale) => ({
    gross: result.gross + (sale.gross ?? 0),
    net: result.net + earnings(sale),
    costs: result.costs + totalCost(sale)
  }), { gross: 0, net: 0, costs: 0 });
}

export function money(value, currency) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value / 100);
}

export function localDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

export function dateRange(period, start, end, today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth();
  if (period === 'custom') return [start, end];
  if (period === 'all') return ['', ''];
  return [
    localDate(new Date(year, period === 'year' ? 0 : month - (period === 'six' ? 5 : 0), 1)),
    localDate(new Date(year, period === 'year' ? 12 : month + 1, 0))
  ];
}

export function filterSales(sales, { start, end, platform, category, currency }) {
  return sales.filter((sale) =>
    ((!start && !end) || (sale.sold_on
      ? (!start || sale.sold_on >= start) && (!end || sale.sold_on <= end)
      : (!start || `${sale.sale_year}-01-01` >= start) && (!end || `${sale.sale_year}-12-31` <= end))) &&
    (!platform || sale.platform === platform) &&
    (!category || sale.category === category) &&
    sale.currency === currency);
}

export function trend(sales, start, end) {
  const months = new Map();
  if (start && end) {
    const [y, m] = start.split('-').map(Number);
    const [lastY, lastM] = end.split('-').map(Number);
    const first = y * 12 + m - 1;
    const last = lastY * 12 + lastM - 1;
    if (last - first < 12) {
      for (let i = first; i <= last; i++) {
        months.set(`${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`, 0);
      }
    }
  }
  for (const sale of sales) {
    const key = sale.sold_on?.slice(0, 7) ?? `${sale.sale_year}-unknown`;
    months.set(key, (months.get(key) ?? 0) + earnings(sale));
  }
  return [...months].sort(([a], [b]) => a.localeCompare(b));
}
