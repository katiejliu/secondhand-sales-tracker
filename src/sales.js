export const currencies = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD'];
export const platforms = ['Vinted', 'Facebook Marketplace - Local', 'Facebook Marketplace - Shipping', 'Facebook Group', 'Depop', 'eBay', 'Poshmark', 'Mercari', "Plato's Closet", 'Other'];
// Older entries recorded only "Facebook Marketplace"; they are kept as recorded but no longer offered for new entries.
export const legacyPlatforms = { 'Facebook Marketplace': 'Facebook Marketplace (local or shipping not recorded)' };
const platformBrands = [
  ...platforms, 'Crossroads', 'Buffalo Exchange', 'OfferUp',
  'Facebook Marketplace (local or shipping not recorded)'
];
const platformLabels = new Map(platformBrands.map((name) => [name.toLowerCase(), name]));
platformLabels.set('facebook marketplace', legacyPlatforms['Facebook Marketplace']);
export const platformLabel = (platform) => platformLabels.get(platform.toLowerCase()) ?? platform;
export const platformEntryLabel = (platform) => platform.toLowerCase() === 'facebook marketplace'
  ? 'Facebook Marketplace'
  : platformLabel(platform);

// Different recorded values remain separate even when their display names coincide.
export function platformLabelsFor(values) {
  const distinct = [...new Set(values)];
  const counts = new Map();
  for (const value of distinct) counts.set(platformLabel(value), (counts.get(platformLabel(value)) ?? 0) + 1);
  return (value) => counts.get(platformLabel(value)) > 1
    ? `${platformLabel(value)} (recorded as ${value})`
    : platformLabel(value);
}

export function platformForEntry(value, original, recorded) {
  if (original != null && value === platformEntryLabel(original)) return original;
  const matches = [...new Set(recorded)].filter((name) => platformEntryLabel(name) === value);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1 && !matches.includes(value)) {
    throw new Error('Multiple recorded platform names match. Enter the exact recorded name to choose one.');
  }
  return normalizePlatform(value);
}
const platformAliases = { 'marketplace-local': 'Facebook Marketplace - local', 'marketplace-shipping': 'Facebook Marketplace - shipping' };
export const normalizePlatform = (platform) => platformAliases[platform.trim().toLowerCase()] ?? platform.trim();
// Unknown quantities default to one item; this note keeps that assumption visible.
export const quantityAssumed = 'Quantity assumed 1 (not recorded)';
export const categories = ['Clothing', 'Shoes', 'Accessories', 'Makeup', 'Home', 'Plants & garden', 'Electronics', 'Books, toys & hobbies', 'Sports & outdoors', 'Art', 'Misc'];
// Used when no category is given or suggested.
export const fallbackCategory = 'Misc';
// Shoes are worn items, so they count with clothing in reuse counts and clothing averages.
export const isClothing = (category) => ['clothing', 'shoes'].includes(category?.toLowerCase());
export const costs = ['fees', 'shipping', 'item_cost', 'other'];

const categoryWords = {
  Clothing: /\b(shirts?|t[\s-]?shirts?|tees?|tops?|skirts?|dress(es)?|blouses?|blazers?|coats?|jackets?|jeans|pants|trousers|shorts|sweaters?|cardigans?|hoodies?|leggings)\b/i,
  Shoes: /\b(shoes?|sneakers?|boots?|booties|sandals?|loafers?|heels?|clogs?|flats|jordans|converse)\b/i,
  Accessories: /\b(handbags?|bags?|totes?|necklaces?|earrings?|bracelets?|jewelry|belts?|scarves|scarfs?|sunglasses|purses?|wallets?|hats?|beanies?|chokers?|headbands?|bandanas?|clutch(es)?)\b/i,
  Makeup: /\b(lipsticks?|lip ?gloss(es)?|lip ?liners?|mascara|makeup|eyeshadows?|eye ?liners?|blush|bronzers?|foundation|concealer)\b/i,
  Home: /\b(lamps?|vases?|curtains?|rugs?|cushions?|dinnerware|plates?|mugs?|candles?|mirrors?|tables?|chairs?|sofas?|dressers?|desks?|bookcases?|shel(f|ves)|stools?|cabinets?|blenders?|heaters?|blankets?|decor)\b/i,
  'Plants & garden': /\b(plants?|succulents?|pots?|planters?|philodendrons?|ferns?|cuttings?|seeds?)\b/i,
  Electronics: /\b(laptops?|macbook|phones?|tablets?|monitors?|headphones?|earpods|speakers?|keyboards?|chargers?|cameras?|tvs?|routers?)\b/i,
  'Books, toys & hobbies': /\b(books?|paperbacks?|hardcovers?|novels?|cookbooks?|textbooks?|workbooks?|puzzles?|games?|toys?|yarn|fabric|beads|collectibles?|figurines?|trading cards?|posters?|prints?)\b/i,
  'Sports & outdoors': /\b(dumbbells?|weights?|bicycles?|bikes?|skateboards?|tennis rackets?|yoga mats?|golf clubs?|helmets?|coolers?|camping)\b/i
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

export function cents(value, optional = false, allowNegative = false) {
  const text = value.trim().replace(',', '.');
  if (!text && optional) return 0;
  const match = (allowNegative ? /^(-?)(\d{1,7})(?:\.(\d{1,2}))?$/ : /^()(\d{1,7})(?:\.(\d{1,2}))?$/).exec(text);
  if (!match) throw new Error(allowNegative
    ? 'Enter an amount from -9,999,999.99 to 9,999,999.99 with up to two decimal places. Do not use thousands separators.'
    : 'Enter amounts from 0 to 9,999,999.99 with up to two decimal places. Do not use thousands separators.');
  const amount = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] && amount ? -amount : amount;
}

export const yearSpan = (sale) => sale.sale_year_end ? `${sale.sale_year}–${sale.sale_year_end}` : String(sale.sale_year);

// Item-weighted averages per platform. Sales without a known quantity or amount are counted separately, not guessed.
// Clothing items resold per year (or year range), newest first; ranges are never split across years.
export function reuseByYear(sales) {
  const years = new Map();
  for (const sale of sales) {
    if (!isClothing(sale.category)) continue;
    const key = yearSpan(sale);
    const row = years.get(key) ?? { year: key, sort: sale.sale_year_end ?? sale.sale_year, items: 0, unknown: 0 };
    if (sale.quantity === null || sale.quantity === undefined) row.unknown++;
    else row.items += sale.quantity;
    years.set(key, row);
  }
  return [...years.values()].sort((a, b) => b.sort - a.sort || b.year.localeCompare(a.year));
}

// Purchases grouped by purchase year, newest first; unknown costs are counted but not added.
export function purchasesByYear(rows) {
  const years = new Map();
  for (const row of rows) {
    const entry = years.get(row.purchase_year) ?? { year: row.purchase_year, rows: [], totals: new Map(), unknown: 0 };
    entry.rows.push(row);
    if (row.cost == null) entry.unknown++;
    else entry.totals.set(row.currency, (entry.totals.get(row.currency) ?? 0) + row.cost);
    years.set(row.purchase_year, entry);
  }
  return [...years.values()].sort((a, b) => b.year - a.year);
}

export function platformStats(sales) {
  const stats = new Map();
  for (const sale of sales) {
    const row = stats.get(sale.platform) ?? { total: 0, sales: 0, items: 0, itemAmount: 0, clothingItems: 0, clothingAmount: 0, uncounted: 0 };
    row.total += earnings(sale);
    row.sales++;
    if (sale.quantity == null || !amountKnown(sale)) row.uncounted++;
    else {
      row.items += sale.quantity;
      row.itemAmount += earnings(sale);
      if (isClothing(sale.category)) {
        row.clothingItems += sale.quantity;
        row.clothingAmount += earnings(sale);
      }
    }
    stats.set(sale.platform, row);
  }
  return stats;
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

function matchesSearch(row, search, fields) {
  const query = search.trim().toLowerCase();
  return !query || fields.some((field) => typeof row[field] === 'string' && row[field].toLowerCase().includes(query));
}

export function filterPurchases(purchases, search = '') {
  return purchases.filter((purchase) => matchesSearch(purchase, search, ['name', 'description', 'source', 'category']));
}

function matchesSaleSearch(sale, search) {
  return matchesSearch({ ...sale, platform: platformLabel(sale.platform) }, search,
    ['name', 'description', 'customer', 'art_item', 'art_size', 'platform', 'category', 'notes']);
}

export function artItem(row) {
  if (row?.art_item === 'Painting' || row?.art_item === 'Ornament' || row?.art_item === 'Other') return row.art_item;
  const name = row?.name?.trim().toLowerCase();
  return name === 'painting' ? 'Painting' : name === 'ornament' ? 'Ornament' : '';
}

export function filterSales(sales, { start, end, platform, category, currency, search = '', ncOnly = false, artType = '' }) {
  return sales.filter((sale) =>
    ((!start && !end) || (sale.sold_on
      ? (!start || sale.sold_on >= start) && (!end || sale.sold_on <= end)
      : (!start || `${sale.sale_year}-01-01` >= start) && (!end || `${sale.sale_year_end ?? sale.sale_year}-12-31` <= end))) &&
    (!platform || sale.platform === platform) &&
    (!category || sale.category === category) &&
    sale.currency === currency && (!ncOnly || sale.sold_in_nc === true) &&
    (!artType || (artItem(sale) || 'unknown') === artType) && matchesSaleSearch(sale, search));
}

export function filterSalesByLedgerSearch(sales, filters, searches) {
  return sales.filter((sale) => {
    const art = sale.ledger === 'art';
    const ledgerFilters = art
      ? { ...filters, platform: '', category: '', ncOnly: false }
      : { ...filters, artType: '' };
    return filterSales([sale], { ...ledgerFilters, search: searches[art ? 'art' : 'resale'] ?? '' }).length > 0;
  });
}

export const trendKey = (sale, byYear = false) => byYear ? `${yearSpan(sale)}-year` : sale.sold_on?.slice(0, 7) ?? `${yearSpan(sale)}-unknown`;

// byYear groups dated and undated rows under one row per year (or year range).
export function trend(sales, start, end, byYear = false) {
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
    const key = trendKey(sale, byYear);
    months.set(key, (months.get(key) ?? 0) + earnings(sale));
  }
  // Newest first; a year's undated total sits below that year's dated months.
  const order = (key) => key.replace(/-(unknown|year)$/, '-00');
  return [...months].sort(([a], [b]) => order(b).localeCompare(order(a)));
}
