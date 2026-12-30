import './style.css';
import { amountKnown, categories, cents, costs, currencies, dateRange, earnings, filterPurchases, filterSales, filterSalesByLedgerSearch, listingLink, localDate, money, newestFirst, platformEntryLabel, platformForEntry, platformLabelsFor, platformStats, platforms, reuseByYear, suggestCategory, fallbackCategory, isClothing, purchasesByYear, totalCost, totals, trend, trendKey, yearSpan } from './sales.js';
import { openStore } from './store.js';
import { compressPhoto } from './photo.js';
import { loadCaptcha } from './captcha.js';
import { browserLedger } from './store.js';
import { artItem, artRecord } from './art.js';
import { planArtCustomers, planArtMapping, planArtMonthDates } from './art-reconcile.js';

const $ = (id) => document.getElementById(id);
const saleForm = $('sale-form');
const artForm = $('art-form');
const purchaseForm = $('purchase-form');
const importForm = $('import-form');
const entry = $('sale-dialog');
const imports = $('import-dialog');
const photoDialog = $('view-photo');
const saleField = (name) => saleForm.elements.namedItem(name);
const artField = (name) => artForm.elements.namedItem(name);
const purchaseField = (name) => purchaseForm.elements.namedItem(name);
const manualCategories = new WeakSet();
let store;
let sales = [];
let allSales = [];
let ledgerView = 'resale';
let purchases = [];
let user;
let snapshot = 0;
let loading = false;
let working = false;
let recovering = false;
let captcha;
const publicSignup = import.meta.env.VITE_PUBLIC_SIGNUP === 'true';
const captchaKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
let editing;
let editingPurchase;
let photoValue;
let photoTask = 0;
let photoBusy = false;
let importTask = 0;
let workbook;
let workbookFile;
let archiveItems = [];
let reviewPage = 0;
let currentTab = 'sales';
const searches = { resale: '', art: '', purchases: '' };
const pageLength = 30;
let salePage = 0;
let purchasePage = 0;
let artMappingPlan;

function node(tag, label, className) {
  const element = document.createElement(tag);
  if (label !== undefined) element.textContent = label;
  if (className) element.className = className;
  return element;
}

function button(text, action, className = 'button subtle') {
  const control = node('button', text, className);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function announce(id, message = '', error = false) {
  const control = $(id);
  control.textContent = message;
  control.hidden = !message;
  control.classList.toggle('error', error);
}

function selectOptions(element, options, value = element.value) {
  element.replaceChildren(...options.map(([key, title]) => new Option(title, key)));
  if (options.some(([key]) => key === value)) element.value = value;
}

const sortLabels = (values) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
const textOptions = (values) => values.map((value) => [value, value]);
const purchaseFor = (id) => purchases.find((purchase) => purchase.id === id);
const saleFor = (id) => allSales.find((sale) => sale.purchase_id === id);
const yearLabel = (record) => `${yearSpan(record)} · date unknown`;
const purchaseDate = (row) => row.bought_on ? dateLabel(row.bought_on) : `${row.purchase_year} · date unknown`;
let shownSales = [];
let shownPurchases = [];
let mapped = null;
const dateLabel = (date) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(year, month - 1, day));
};

function chartRow(label, amount, reference, currency) {
  const bar = node('span', undefined, 'bar');
  bar.setAttribute('aria-hidden', 'true');
  const fill = node('i', undefined, amount < 0 ? 'negative-bar' : '');
  fill.style.width = `${Math.abs(amount) / Math.max(1, reference) * 100}%`;
  bar.append(fill);
  const row = node('div', undefined, 'chart-row');
  const formatted = node('strong', money(amount, currency), amount < 0 ? 'negative' : '');
  row.append(node('span', label, 'row-label'), bar, formatted);
  return row;
}

function drillList(rows, currency) {
  const list = node('ul', undefined, 'drill-list');
  for (const sale of rows.slice(0, 200)) {
    const item = node('li');
    item.append(node('span', `${sale.name} · ${sale.sold_on ? dateLabel(sale.sold_on) : yearSpan(sale)}`),
      node('strong', amountKnown(sale) ? money(earnings(sale), currency) : 'Amount unknown', earnings(sale) < 0 ? 'negative' : ''));
    const edit = button('Edit', () => openSale(sale));
    edit.classList.add('subtle');
    edit.setAttribute('aria-label', `Edit ${sale.name}`);
    item.append(edit);
    list.append(item);
  }
  if (rows.length > 200) list.append(node('li', `…and ${rows.length - 200} more. Use “Show in sales log” to see them all.`, 'fineprint'));
  return list;
}

function drillDown(label, rows, currency, filterId, summaryContent) {
  const details = node('details', undefined, 'drill');
  const summary = node('summary');
  summary.append(summaryContent);
  details.append(summary);
  details.addEventListener('toggle', () => {
    if (!details.open || details.dataset.filled) return;
    details.dataset.filled = 'yes';
    const show = filterId && button('Show in sales log', () => {
      $(filterId).value = label;
      salePage = 0;
      renderSales();
      $('sales').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    details.append(node('p', `${rows.length} sale${rows.length === 1 ? '' : 's'}, newest first`, 'fineprint'), drillList(rows, currency), ...(show ? [show] : []));
  });
  return details;
}

function renderBreakdown(id, values, currency, empty, reports, field, filterId) {
  const max = values.reduce((highest, [, value]) => Math.max(highest, Math.abs(value)), 0);
  $(id).replaceChildren(...(values.length
    ? values.map(([label, amount]) => drillDown(label, reports.filter((sale) => sale[field] === label), currency, filterId,
      chartRow(label, amount, max, currency)))
    : [node('p', empty, 'empty')]));
}

function renderPlatforms(reports, currency) {
  const stats = [...platformStats(reports)].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
  const displayPlatform = platformLabelsFor(allSales.map((sale) => sale.platform));
  const average = (amount, items) => items ? money(Math.round(amount / items), currency) : '—';
  $('platforms-report').replaceChildren(...(stats.length ? stats.map(([platform, row]) => {
    const summary = node('div', undefined, 'platform-row');
    const name = node('span', undefined, 'platform-name');
    name.append(node('strong', displayPlatform(platform)), node('small', `${row.sales} sale${row.sales === 1 ? '' : 's'} · ${money(row.total, currency)} total`));
    summary.append(name,
      node('span', `${average(row.itemAmount, row.items)}`, 'platform-avg'),
      node('span', `${average(row.clothingAmount, row.clothingItems)}`, 'platform-avg'));
    const details = drillDown(platform, reports.filter((sale) => sale.platform === platform), currency, ledgerView === 'resale' ? 'platform-filter' : null, summary);
    if (row.uncounted) details.title = `${row.uncounted} sale${row.uncounted === 1 ? '' : 's'} without a known quantity or amount are not in the averages.`;
    return details;
  }) : [node('p', 'Platform averages appear here as you log sales.', 'empty')]));
  const uncounted = stats.reduce((sum, [, row]) => sum + row.uncounted, 0);
  $('platforms-note').textContent = `Averages are per item: amount made ÷ items sold, using sales with a known quantity and amount. Clothing includes the Clothing and Shoes categories.${uncounted ? ` ${uncounted} sale${uncounted === 1 ? '' : 's'} without a known quantity or amount ${uncounted === 1 ? 'is' : 'are'} left out of the averages.` : ''}`;
}

function renderChoices() {
  const resale = allSales.filter((sale) => (sale.ledger ?? 'resale') === 'resale');
  const platformNames = sortLabels(resale.map((sale) => sale.platform));
  const categoryNames = sortLabels(resale.map((sale) => sale.category));
  const displayPlatform = platformLabelsFor(allSales.map((sale) => sale.platform));
  selectOptions($('platform-filter'), [['', 'All platforms'], ...platformNames.map((value) => [value, displayPlatform(value)])]);
  selectOptions($('category-filter'), [['', 'All categories'], ...textOptions(categoryNames)]);
  const suggestions = [...platformNames, ...platforms]
    .filter((value) => value.toLowerCase() !== 'facebook marketplace')
    .map(platformEntryLabel);
  $('platforms').replaceChildren(...sortLabels(suggestions).map((value) => new Option(value)));
  $('category-options').replaceChildren(...sortLabels([...categories, ...categoryNames, ...purchases.map((row) => row.category)]).map((value) => new Option(value)));
}

const inView = (sale) => (sale.ledger ?? 'resale') === ledgerView;

function showTab(tab) {
  currentTab = tab;
  if (tab !== 'purchases') ledgerView = tab === 'art' ? 'art' : 'resale';
  sales = allSales.filter(inView);
  $('sale-search').value = searches[ledgerView];
  $('sale-search-label').textContent = ledgerView === 'art' ? 'Search paintings & ornaments' : 'Search sales';
  $('sale-search').placeholder = ledgerView === 'art' ? 'Item, customer, description or notes' : 'Item, description, platform or notes';
  $('sales-view').hidden = tab === 'purchases';
  $('purchases-view').hidden = tab !== 'purchases';
  $('average-metric').hidden = ledgerView === 'art';
  $('sales-metrics').classList.toggle('art-metrics', ledgerView === 'art');
  $('category-panel').hidden = ledgerView === 'art';
  $('sales-reports').classList.toggle('art-reports', ledgerView === 'art');
  $('platforms-panel').hidden = ledgerView === 'art';
  $('reuse-panel').hidden = ledgerView === 'art';
  $('nc-filter-label').hidden = ledgerView === 'art';
  $('nc-summary').hidden = ledgerView === 'art';
  $('platform-filter-label').hidden = ledgerView === 'art';
  $('category-filter-label').hidden = ledgerView === 'art';
  $('art-item-filter-label').hidden = ledgerView !== 'art';
  $('art-mapping').hidden = ledgerView !== 'art';
  for (const name of ['sales', 'art', 'purchases']) $(`${name}-tab`).setAttribute('aria-pressed', String(tab === name));
  $('export-ledger').textContent = `Export ${ledgerView === 'art' ? 'Paintings & ornaments' : 'Sales'} to Excel`;
  announce('export-ledger-status');
  $('import-workbook').hidden = tab === 'purchases';
}

function ledgerRow(title, details, amount, actions, negative = false) {
  const identity = node('div', undefined, 'item-identity');
  identity.append(node('strong', title), node('small', details));
  const controls = node('div', undefined, 'row-actions');
  controls.append(...actions);
  const row = node('article', undefined, 'ledger-row');
  row.append(identity, node('strong', amount, negative ? 'negative' : ''), controls);
  return row;
}

function showPage(target, rows, page, setPage, render, empty, buildRow) {
  if (!rows.length) {
    target.replaceChildren(node('p', empty, 'empty'));
    return;
  }
  const pages = Math.ceil(rows.length / pageLength);
  const index = Math.min(page, pages - 1);
  setPage(index);
  target.replaceChildren(...rows.slice(index * pageLength, (index + 1) * pageLength).map(buildRow));
  if (pages <= 1) return;
  const nav = node('div', undefined, 'pagination');
  const move = (offset, id) => {
    setPage(index + offset);
    render();
    target.querySelector(`[data-page="${id}"]:not(:disabled)`)?.focus();
    if (!target.contains(document.activeElement)) target.querySelector('button:not(:disabled)')?.focus();
  };
  const previous = button('Previous', () => move(-1, 'previous'));
  const next = button('Next', () => move(1, 'next'));
  previous.dataset.page = 'previous';
  next.dataset.page = 'next';
  previous.disabled = index === 0;
  next.disabled = index + 1 === pages;
  nav.append(previous, node('span', `Page ${index + 1} of ${pages}`), next);
  target.append(nav);
}

function describeFilters(filters) {
  const period = $('period').selectedOptions[0].textContent;
  const displayPlatform = platformLabelsFor(allSales.map((sale) => sale.platform));
  const specific = ledgerView === 'art'
    ? `item: ${filters.artType === 'unknown' ? 'not recorded' : filters.artType || 'all items'}`
    : `${filters.platform ? displayPlatform(filters.platform) : 'all platforms'}, ${filters.category || 'all categories'}${filters.ncOnly ? ', sold from NC only' : ''}`;
  return `${period}${filters.start || filters.end ? ` (${filters.start ?? '…'} to ${filters.end ?? '…'})` : ''}, ${specific}, ${filters.currency}${filters.search?.trim() ? `, search: ${filters.search.trim()}` : ''}`;
}

async function downloadXlsx({ sales: chosenSales, purchases: chosenPurchases, scope, only }, filename) {
  const [{ buildXlsx }, { exportSheets }] = await Promise.all([import('./xlsx.js'), import('./export.js')]);
  const file = buildXlsx(exportSheets({
    sales: [...chosenSales].sort((a, b) => newestFirst(a, b)),
    purchases: [...chosenPurchases].sort((a, b) => newestFirst(a, b, 'purchase_year', 'bought_on')),
    allSales, allPurchases: purchases, scope, only, exportedOn: localDate()
  }));
  const url = URL.createObjectURL(new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = node('a');
  link.href = url;
  link.download = `${filename}-${localDate()}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function currentFilters() {
  const [start, end] = dateRange($('period').value, $('from').value, $('through').value);
  return { start, end, platform: ledgerView === 'resale' ? $('platform-filter').value : '', category: ledgerView === 'resale' ? $('category-filter').value : '', currency: $('currency-filter').value, search: searches[ledgerView], ncOnly: ledgerView === 'resale' && $('nc-filter').value === 'nc', artType: ledgerView === 'art' ? $('art-item-filter').value : '' };
}

function renderSales() {
  const period = $('period').value;
  const currency = $('currency-filter').value;
  const [start, end] = dateRange(period, $('from').value, $('through').value);
  $('date-filters').hidden = period !== 'custom';
  const invalid = start && end && start > end;
  announce('filter-note', invalid ? 'The start date must be on or before the end date.'
    : period === 'custom' ? 'Dates are inclusive. Year-only rows count only when the full year is included.'
      : 'Amounts are shown in one currency at a time. Year-only imports appear in full-year or all-time reports.', invalid);
  const matching = invalid ? [] : filterSales(sales, currentFilters())
    .map((sale) => ({ ...sale, linked_cost: purchaseFor(sale.purchase_id)?.cost }))
    .sort((a, b) => newestFirst(a, b));
  const review = matching.filter((sale) => sale.needs_review);
  const reports = $('include-unreviewed').checked ? matching : matching.filter((sale) => !sale.needs_review);
  const visible = $('review-only').checked ? review : matching;
  const result = totals(reports);
  const unknown = reports.filter((sale) => sale.quantity === null).length;
  const excluded = matching.length - reports.length;
  const known = reports.filter(amountKnown).length;
  $('average').textContent = invalid || !known ? '—' : money(Math.round(result.net / known), currency);
  $('net').textContent = invalid ? '—' : money(result.net, currency);
  $('net').classList.toggle('negative', result.net < 0);
  $('count').textContent = invalid ? '—' : String(reports.reduce((sum, sale) => sum + (sale.quantity ?? 0), 0));
  $('count').nextElementSibling.textContent = unknown ? `${unknown} sale${unknown === 1 ? '' : 's'} without a quantity` : 'Matching your filters';
  $('cost-summary').textContent = [invalid || !result.costs ? 'From the sale amounts you entered' : `After ${money(result.costs, currency)} in older recorded costs`,
    excluded ? `${excluded} unreviewed excluded` : ''].filter(Boolean).join('; ');
  const ncSales = reports.filter((sale) => sale.sold_in_nc === true);
  const ncTotal = totals(ncSales);
  const ncUnknownQuantities = ncSales.filter((sale) => sale.quantity == null).length;
  const ncUnknownAmounts = ncSales.filter((sale) => !amountKnown(sale)).length;
  $('nc-amount').textContent = invalid ? '—' : money(ncTotal.net, currency);
  $('nc-amount').classList.toggle('negative', ncTotal.net < 0);
  $('nc-items').textContent = invalid ? '—' : String(ncSales.reduce((sum, sale) => sum + (sale.quantity ?? 0), 0));
  $('nc-summary-scope').textContent = `${ledgerView === 'art' ? 'Paintings & ornaments' : 'Sales'} · ${describeFilters(currentFilters())}`;
  $('nc-summary-note').textContent = `Only entries explicitly marked NC. Amount made uses entered amounts less recorded costs; unreviewed entries ${$('include-unreviewed').checked ? 'are included' : 'are excluded'}.${ncUnknownQuantities ? ` ${ncUnknownQuantities} sale${ncUnknownQuantities === 1 ? '' : 's'} with unknown quantity not counted as items.` : ''}${ncUnknownAmounts ? ` ${ncUnknownAmounts} sale${ncUnknownAmounts === 1 ? '' : 's'} with unknown amount; recorded costs still count.` : ''}`;
  $('show-nc').textContent = $('nc-filter').value === 'nc' ? 'Show all locations' : 'Show only NC sales';
  $('sale-count').textContent = `${visible.length} sale${visible.length === 1 ? '' : 's'}${review.length ? ` · ${review.length} to review` : ''}`;
  $('sales-review-controls').hidden = !review.length && !$('review-only').checked && !$('include-unreviewed').checked;
  $('clothing-reused').textContent = invalid ? '—' : String(reports.reduce((sum, sale) =>
    sum + (isClothing(sale.category) ? (sale.quantity ?? 0) : 0), 0));
  $('purchases-resold').textContent = invalid ? '—' : String(reports.filter((sale) => sale.purchase_id).length);
  const reuse = invalid ? [] : reuseByYear(reports);
  $('reuse-years').replaceChildren(...(reuse.length ? reuse.map((row) => {
    const item = node('li', `${row.year}: ${row.items} item${row.items === 1 ? '' : 's'}`);
    if (row.unknown) item.append(' ', node('small', `+ ${row.unknown} sale${row.unknown === 1 ? '' : 's'} with unknown quantity`));
    return item;
  }) : [node('li', 'No clothing sales for these filters.')]));

  const byYear = ledgerView === 'art' && period === 'all';
  const periodKey = (sale) => trendKey(sale, byYear);
  const months = reports.length ? trend(reports, start, end, byYear) : [];
  const trendMax = months.reduce((highest, [, value]) => Math.max(highest, Math.abs(value)), 0);
  $('trend').replaceChildren(...(months.length ? months.map(([month, value]) => {
    const [year, part] = month.split(/-(?=[^-]+$)/);
    const label = part === 'year' ? year : part === 'unknown' ? `${year} · date unknown`
      : new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(new Date(Number(year), Number(part) - 1, 1));
    return drillDown(label, reports.filter((sale) => periodKey(sale) === month), currency, null, chartRow(label, value, trendMax, currency));
  }) : [node('p', 'No sales to chart for these filters.', 'empty')]));

  const summaries = new Map();
  for (const sale of reports) summaries.set(sale.category, (summaries.get(sale.category) ?? 0) + earnings(sale));
  renderBreakdown('categories', [...summaries].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), currency,
    'Category earnings appear here as you log sales.', reports, 'category', ledgerView === 'resale' ? 'category-filter' : null);
  renderPlatforms(reports, currency);

  shownSales = visible;
  const displayPlatform = platformLabelsFor(allSales.map((row) => row.platform));
  showPage($('sales'), visible, salePage, (index) => { salePage = index; }, renderSales,
    sales.length ? 'No sales match these filters.' : 'No sales yet. Use Add entry to log your first sale.', (sale) => {
      const actions = [button('Edit', () => openSale(sale))];
      if (sale.has_photo) actions.unshift(button('Photo', () => viewPhoto(sale)));
      if (sale.listing_url) {
        try {
          const link = node('a', 'Listing', 'button subtle');
          link.href = listingLink(sale.listing_url);
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.setAttribute('aria-label', `Open listing for ${sale.name} (new tab)`);
          actions.unshift(link);
        } catch (error) {
          actions.unshift(node('span', `Invalid listing link. ${error.message}`, 'fineprint'));
        }
      }
      const details = [displayPlatform(sale.platform), sale.category, sale.sold_on ? dateLabel(sale.sold_on) : yearLabel(sale)];
      if (sale.ledger === 'art') {
        if (sale.art_item && sale.art_item !== sale.name) details.push(sale.art_item);
        if (sale.description) details.push(sale.description);
        if (sale.art_size) details.push(`Size: ${sale.art_size}`);
      }
      if (sale.quantity !== 1) details.push(sale.quantity === null ? 'Qty unknown' : `${sale.quantity} items`);
      if (sale.mine === false) details.push('Not mine');
      if (ledgerView === 'resale' && sale.sold_in_nc === true) details.push('Sold from NC');
      if (sale.purchase_id) details.push('Linked purchase');
      if (totalCost(sale)) details.push(`${money(totalCost(sale), sale.currency)} recorded costs subtracted`);
      if (sale.customer) details.push(`Customer: ${sale.customer}`);
      if (sale.notes) details.push(`Notes: ${sale.notes}`);
      if (sale.needs_review) details.push('Needs review');
      return ledgerRow(sale.name, details.join(' · '), amountKnown(sale) ? money(earnings(sale), sale.currency) : 'Amount unknown', actions, earnings(sale) < 0);
    });
}

// Resold status comes only from a sale linked to the purchase; unlinked purchases may still have been resold.
function resoldBadge(purchase) {
  const sale = saleFor(purchase.id);
  if (!sale) return null;
  const amount = amountKnown(sale) ? ` for ${money(sale.payout ?? sale.gross, sale.currency)}` : '';
  return node('span', `✓ Resold${amount}`, 'badge resold-badge');
}

function renderPurchaseYear() {
  const pick = $('purchase-year');
  const years = purchasesByYear(purchases);
  const thisYear = new Date().getFullYear();
  if (!years.some((entry) => entry.year === thisYear)) years.unshift({ year: thisYear, rows: [], totals: new Map(), unknown: 0 });
  years.sort((a, b) => b.year - a.year);
  selectOptions(pick, years.map((entry) => [String(entry.year), String(entry.year)]), pick.value || String(thisYear));
  const entry = purchasesByYear(filterPurchases(purchases, searches.purchases))
    .find((item) => String(item.year) === pick.value) ?? { year: Number(pick.value), rows: [], totals: new Map(), unknown: 0 };
  const spent = [...entry.totals].map(([currency, value]) => money(value, currency)).join(' + ') || money(0, 'USD');
  $('year-spent').textContent = spent;
  $('year-spent-note').textContent = entry.unknown ? `Plus ${entry.unknown} with unknown cost` : `In ${entry.year}`;
  $('year-items').textContent = String(entry.rows.length);
  $('year-note').textContent = entry.rows.length
    ? 'Purchases don\'t record a quantity, so each entry counts as one item. A haul entered as one line counts once, so the true number of items may be higher.'
    : searches.purchases.trim() ? `No purchases match this search in ${entry.year}.` : `No clothing purchases recorded for ${entry.year} yet.`;
  $('year-purchases').replaceChildren(...[...entry.rows].sort((a, b) => newestFirst(a, b, 'purchase_year', 'bought_on')).map((row) => {
    const item = node('li');
    const sold = saleFor(row.id);
    if (sold) item.classList.add('resold');
    const label = node('span', [row.name, row.source, purchaseDate(row)].filter(Boolean).join(' · '));
    if (sold) label.append(' ', resoldBadge(row));
    item.append(label, node('strong', row.cost == null ? 'Cost unknown' : money(row.cost, row.currency)));
    if (sold) item.append(button('View sale', () => openSale(sold)));
    const edit = button('Edit', () => openPurchase(row));
    edit.classList.add('subtle');
    edit.setAttribute('aria-label', `Edit ${row.name}`);
    item.append(edit);
    return item;
  }));
}

function renderPurchases() {
  renderPurchaseYear();
  const matching = filterPurchases(purchases, searches.purchases);
  const spending = new Map();
  for (const row of matching) spending.set(row.currency, (spending.get(row.currency) ?? 0) + (row.cost ?? 0));
  $('purchase-totals').replaceChildren(...[...spending].map(([currency, value]) =>
    node('span', `${currency} spent: ${money(value, currency)}`, 'badge')));
  $('purchase-years').replaceChildren(...(matching.length ? purchasesByYear(matching).map((entry) => {
    const totals = [...entry.totals].map(([currency, value]) => money(value, currency)).join(' + ') || money(0, 'USD');
    const counts = `${entry.rows.length} item${entry.rows.length === 1 ? '' : 's'} bought${entry.unknown ? ` · ${entry.unknown} with unknown cost` : ''}`;
    const summary = node('div', undefined, 'platform-row');
    const name = node('span', undefined, 'platform-name');
    name.append(node('strong', String(entry.year)), node('small', counts));
    summary.append(name, node('span', `${totals} spent`, 'platform-avg'));
    const details = node('details', undefined, 'drill');
    const head = node('summary');
    head.append(summary);
    details.append(head);
    details.addEventListener('toggle', () => {
      if (!details.open || details.dataset.filled) return;
      details.dataset.filled = 'yes';
      const list = node('ul', undefined, 'drill-list');
      for (const row of [...entry.rows].sort((a, b) => newestFirst(a, b, 'purchase_year', 'bought_on'))) {
        const item = node('li');
        const label = node('span', `${row.name} · ${purchaseDate(row)}`);
        if (saleFor(row.id)) { item.classList.add('resold'); label.append(' ', resoldBadge(row)); }
        item.append(label, node('strong', row.cost == null ? 'Amount unknown' : money(row.cost, row.currency)));
        const edit = button('Edit', () => openPurchase(row));
        edit.classList.add('subtle');
        edit.setAttribute('aria-label', `Edit ${row.name}`);
        item.append(edit);
        list.append(item);
      }
      details.append(list);
    });
    return details;
  }) : searches.purchases.trim() ? [node('p', 'No purchases match this search.', 'empty')] : []));
  const purchaseReview = matching.filter((row) => row.needs_review);
  $('purchase-review-controls').hidden = !purchaseReview.length && !$('purchase-review-only').checked;
  const ordered = ($('purchase-review-only').checked ? purchaseReview : [...matching])
    .sort((a, b) => newestFirst(a, b, 'purchase_year', 'bought_on'));
  shownPurchases = ordered;
  showPage($('purchases'), ordered, purchasePage, (index) => { purchasePage = index; }, renderPurchases,
    searches.purchases.trim() ? 'No purchases match this search.' : 'No clothing purchases yet. Add one to start tracking your spending.', (purchase) => {
      const linked = saleFor(purchase.id);
      const actions = [button('Edit', () => openPurchase(purchase)),
        linked ? button('View sale', () => openSale(linked)) : button('Resell', () => openSale(null, purchase))];
      const details = [purchase.source, purchase.category, purchaseDate(purchase), linked ? null : 'No linked sale'].filter(Boolean);
      if (purchase.needs_review) details.push('Needs review');
      const row = ledgerRow(purchase.name, details.join(' · '), purchase.cost == null ? 'Amount unknown' : money(purchase.cost, purchase.currency), actions);
      if (linked) { row.classList.add('resold'); row.querySelector('.item-identity').append(resoldBadge(purchase)); }
      return row;
    });
}

function render() {
  renderChoices();
  renderSales();
  renderPurchases();
}

async function reload(message = '') {
  if (!user || loading) return;
  const version = snapshot;
  loading = true;
  $('refresh').disabled = true;
  try {
    const [loadedSales, loadedPurchases] = await Promise.all([store.list(), store.listPurchases()]);
    if (version !== snapshot) return;
    allSales = loadedSales;
    sales = allSales.filter(inView);
    purchases = loadedPurchases;
    render();
    announce('status', message);
  } catch (error) {
    if (version === snapshot) {
      announce('status', `${message ? `${message} ` : ''}Could not load the latest data. ${error.message}`, true);
    }
  } finally {
    if (version === snapshot) {
      loading = false;
      $('refresh').disabled = false;
    }
  }
}

function updateMode(next) {
  if (next === user) return;
  user = next;
  searches.resale = searches.art = searches.purchases = '';
  artMappingPlan = undefined;
  $('art-mapping-preview').hidden = true;
  announce('art-mapping-status');
  $('purchase-search').value = '';
  snapshot++;
  loading = false;
  working = false;
  for (const dialog of [entry, imports, photoDialog]) dialog.close();
  allSales = [];
  sales = [];
  purchases = [];
  showTab('sales');
  $('password-form').hidden = !user || store.local;
  $('dashboard').hidden = !user;
  $('login').hidden = Boolean(user);
  $('refresh').hidden = !user;
  $('sign-out').hidden = !user || store.local;
  $('mode').hidden = !user;
  $('mode').textContent = store.demo ? 'Local demo' : store.local ? 'Private local' : 'Private sync';
  announce('status');
  render();
  renderDataTools();
  if (user) void reload();
}

function showRecovery() {
  recovering = true;
  updateMode(null);
  $('login').hidden = false;
  $('login-form').hidden = true;
  $('reset-form').hidden = false;
  $('login-title').textContent = 'Reset your password.';
  announce('status', 'Choose a new password.');
}

function closeRecovery() {
  recovering = false;
  $('reset-form').reset();
  $('reset-form').hidden = true;
  $('login-form').hidden = false;
  $('login-title').textContent = 'Welcome back.';
}

function startEntry(type, record, linked) {
  if (loading || working) return;
  editing = type === 'sale' ? record : null;
  editingPurchase = type === 'purchase' ? record : null;
  saleForm.reset();
  artForm.reset();
  purchaseForm.reset();
  photoValue = undefined;
  photoTask++;
  setPhotoBusy(false);
  showPhoto();
  announce('sale-message');
  $('delete-confirm').hidden = true;
  $('delete-art-confirm').hidden = true;
  $('delete-purchase-confirm').hidden = true;
  $('entry-type').value = type;
  $('entry-type-label').hidden = Boolean(record || linked);
  const currency = record?.currency ?? linked?.currency ?? $('currency-filter').value;
  const sold = record?.sold_on ?? (editing ? '' : localDate());
  saleField('name').value = editing?.name ?? linked?.name ?? '';
  saleField('description').value = editing?.description ?? linked?.description ?? '';
  saleField('platform').value = editing ? platformEntryLabel(editing.platform) : '';
  saleField('ledger').value = editing?.ledger ?? ledgerView;
  saleField('customer').value = editing?.customer ?? '';
  saleField('notes').value = editing?.notes ?? '';
  showArtFields();
  setCategory(saleForm, editing?.category ?? linked?.category ?? '');
  saleField('listing_url').value = editing?.listing_url ?? '';
  saleField('sold_on').value = sold;
  saleField('sold_on').required = Boolean(sold);
  saleField('quantity').value = editing ? (editing.quantity ?? '') : 1;
  saleField('quantity').required = !editing || editing.quantity !== null;
  saleField('currency').value = currency;
  const nc = $('sold-in-nc');
  nc.checked = editing?.sold_in_nc === true;
  nc.dataset.touched = '';
  $('nc-help').hidden = !(editing && editing.sold_in_nc == null);
  saleField('mine').value = editing ? editing.mine === null ? '' : editing.mine ? 'yes' : 'no' : 'yes';
  saleField('gross').value = editing && amountKnown(editing) ? ((editing.payout ?? editing.gross) / 100).toFixed(2) : '';
  saleField('amount_kind').value = editing && editing.payout == null && editing.gross != null ? 'gross' : 'payout';
  saleField('needs_review').checked = Boolean(editing?.needs_review);
  $('entry-review-label').hidden = !editing?.needs_review;
  updateAmountKind();
  $('unknown-date').hidden = !editing || Boolean(editing.sold_on);
  $('unknown-date').textContent = editing ? `This import is year-only (${editing.sale_year}). You can add the actual sale date.` : '';
  artField('item').value = artItem(editing);
  artField('description').value = editing?.description ?? '';
  artField('size').value = editing?.art_size ?? '';
  artField('customer').value = editing?.customer ?? '';
  artField('date').value = sold;
  artField('price').value = editing && amountKnown(editing) ? ((editing.payout ?? editing.gross) / 100).toFixed(2) : '';
  $('art-form-info').textContent = `${editing ? `Existing item name: ${editing.name}. ` : ''}Price is in ${currency}.${editing && !editing.sold_on ? ` The existing year ${yearSpan(editing)} is kept if the date stays blank.` : ''}${editing ? ' Other previously recorded details and costs are kept.' : ''}`;
  $('delete-art').hidden = !editing;

  purchaseField('name').value = editingPurchase?.name ?? '';
  purchaseField('description').value = editingPurchase?.description ?? '';
  purchaseField('source').value = editingPurchase?.source ?? '';
  setCategory(purchaseForm, editingPurchase?.category ?? '');
  purchaseField('bought_on').value = editingPurchase ? editingPurchase.bought_on ?? '' : localDate();
  purchaseField('bought_on').required = !editingPurchase || Boolean(editingPurchase.bought_on);
  $('purchase-unknown-date').hidden = !editingPurchase || Boolean(editingPurchase.bought_on);
  $('purchase-unknown-date').textContent = editingPurchase ? `This import is year-only (${editingPurchase.purchase_year}). You can add the actual purchase date.` : '';
  purchaseField('needs_review').checked = Boolean(editingPurchase?.needs_review);
  $('purchase-review-label').hidden = !editingPurchase?.needs_review;
  purchaseField('currency').value = currency;
  purchaseField('cost').value = editingPurchase?.cost != null ? (editingPurchase.cost / 100).toFixed(2) : '';
  const alreadyLinked = editingPurchase && saleFor(editingPurchase.id);
  purchaseField('currency').disabled = Boolean(alreadyLinked);
  $('purchase-link-note').hidden = !alreadyLinked;
  $('purchase-link-note').textContent = alreadyLinked ? `Linked to ${alreadyLinked.name}. Editing the cost updates that sale’s amount made.` : '';
  $('delete-purchase').hidden = !editingPurchase || Boolean(alreadyLinked);
  $('delete-sale').hidden = !editing;
  for (const form of [saleForm, purchaseForm]) {
    manualCategories.delete(form);
    if (form.elements.category.value) manualCategories.add(form);
    refreshSuggestion(form);
  }
  refreshLinks(editing?.purchase_id ?? linked?.id ?? '');
  switchEntry();
  entry.showModal();
  if (editing?.has_photo) {
    const task = photoTask;
    setPhotoBusy(true);
    store.photo(editing.id).then((value) => {
      if (task === photoTask) showPhoto(value);
    }).catch((error) => {
      if (task === photoTask) announce('sale-message', `Could not load the existing photo. It will be kept unless you replace it. ${error.message}`, true);
    }).finally(() => {
      if (task === photoTask) setPhotoBusy(false);
    });
  }
}

const openSale = (sale, linked) => startEntry('sale', sale, linked);
const openPurchase = (purchase) => startEntry('purchase', purchase);

function switchEntry() {
  const sale = $('entry-type').value === 'sale';
  const art = sale && (editing ? editing.ledger === 'art' : ledgerView === 'art');
  $('sale-title').textContent = editing ? 'Edit sale' : editingPurchase ? 'Edit purchase' : 'Add entry';
  $('entry-type-label').hidden = art || Boolean(editing || editingPurchase || $('link-purchase').value);
  saleForm.hidden = !sale || art;
  artForm.hidden = !art;
  purchaseForm.hidden = sale;
  if (sale) {
    const form = art ? artForm : saleForm;
    form.insertBefore($('photo-section'), form.querySelector('.dialog-actions'));
  }
  announce('sale-message');
}

function showArtFields() {
  $('art-fields').hidden = saleField('ledger').value !== 'art';
}

function updateAmountKind() {
  $('gross-help').textContent = saleField('amount_kind').value === 'payout'
    ? 'What you got for the item after any platform fees. This is not profit unless you subtract what you paid; you can note what you paid below.'
    : 'This older entry was saved as a price before fees. Its recorded fees and costs are still subtracted.';
  showKeptCosts();
}

function keptCosts() {
  const payout = saleField('amount_kind').value === 'payout';
  const linked = Boolean(purchaseFor($('link-purchase').value));
  return Object.fromEntries(costs.map((key) => [key,
    (key === 'fees' && payout) || (key === 'item_cost' && linked) ? 0 : editing?.[key] ?? 0]));
}

function showKeptCosts() {
  const total = Object.values(keptCosts()).reduce((sum, value) => sum + value, 0);
  $('kept-costs').hidden = !total;
  $('kept-costs').textContent = total
    ? `This sale keeps ${money(total, editing.currency)} in previously recorded costs, which are still subtracted from the amount made.` : '';
}

// Current categories, plus an older or custom value already on the record so editing never silently changes it.
function setCategory(form, value = '') {
  const kept = value && !categories.includes(value) ? [[value, `${value} (older category)`]] : [];
  selectOptions(form.elements.category, [['', 'Choose a category'], ...textOptions(categories), ...kept], value);
  form.elements.category.value = value;
}

function refreshSuggestion(form) {
  const field = form.elements.category;
  const label = form === saleForm ? 'sale-suggestion' : 'purchase-suggestion';
  const reference = `${form.elements.namedItem('name').value} ${form.elements.description.value}`.trim();
  const suggestion = suggestCategory(reference);
  if (manualCategories.has(form)) {
    announce(label, 'Keeping your chosen category. Pick "Choose a category" to use suggestions again.');
  } else {
    if (!field.value || categories.includes(field.value)) field.value = suggestion ?? '';
    announce(label, suggestion ? `Suggested: ${suggestion}. Choose another category if needed.` :
      reference ? 'No clear category match. Choose a category.' : 'Enter an item name or description for a category suggestion.');
  }
}

function refreshLinks(selected = $('link-purchase').value) {
  const choices = purchases.filter((purchase) => purchase.currency === saleField('currency').value &&
    (!saleFor(purchase.id) || saleFor(purchase.id)?.id === editing?.id));
  selectOptions($('link-purchase'), [['', 'No linked purchase'], ...choices.map((purchase) =>
    [purchase.id, `${purchase.name} · ${purchaseDate(purchase)} · ${purchase.cost == null ? 'amount unknown' : money(purchase.cost, purchase.currency)}`])], selected);
  const linked = purchaseFor($('link-purchase').value);
  $('link-help').textContent = linked
    ? `${linked.cost == null ? 'This purchase has no recorded cost yet; its' : `${money(linked.cost, linked.currency)}`} purchase cost will replace any manually entered original item cost. Linked sales are for one item.`
    : 'Linked cost replaces manual item cost. One purchased item can be linked to one sale in the same currency.';
  showKeptCosts();
}

function showPhoto(photo) {
  $('photo-controls').hidden = !photo;
  if (photo) $('photo-preview').src = photo;
  else $('photo-preview').removeAttribute('src');
}

function setPhotoBusy(busy) {
  photoBusy = busy;
  $('save-sale').disabled = busy || working;
  $('save-art').disabled = busy || working;
}

async function viewPhoto(sale) {
  const version = snapshot;
  $('view-photo-title').textContent = sale.name;
  $('view-photo-image').hidden = true;
  $('view-photo-image').removeAttribute('src');
  announce('view-photo-message', 'Loading photo…');
  photoDialog.showModal();
  const opened = photoDialog;
  const marker = Symbol();
  opened.photoMarker = marker;
  try {
    const photo = await store.photo(sale.id);
    if (!opened.open || version !== snapshot || opened.photoMarker !== marker) return;
    if (!photo) throw new Error('This sale no longer has a photo.');
    $('view-photo-image').src = photo;
    $('view-photo-image').alt = `Photo of ${sale.name}`;
    $('view-photo-image').hidden = false;
    announce('view-photo-message');
  } catch (error) {
    if (opened.open && version === snapshot && opened.photoMarker === marker) announce('view-photo-message', error.message, true);
  }
}

function clean(value, label) {
  const result = value.trim();
  if (!result) throw new Error(`Enter ${label}.`);
  return result;
}

async function mutate(action, message, dialog, errorId) {
  if (working) return;
  const version = snapshot;
  working = true;
  const controls = [...dialog.querySelectorAll('input, select, button')].map((control) => [control, control.disabled]);
  for (const [control] of controls) control.disabled = true;
  try {
    const result = await action();
    if (version !== snapshot) return;
    dialog.close();
    await reload(typeof message === 'function' ? message(result) : message);
  } catch (error) {
    if (version === snapshot) announce(errorId, error.message, true);
  } finally {
    for (const [control, disabled] of controls) control.disabled = disabled;
    if (version === snapshot) working = false;
  }
}

function reportImport() {
  const isCsv = workbook?.kind === 'csv';
  $('import-currency-label').hidden = Boolean(isCsv);
  $('import-currency').required = Boolean(workbook && !isCsv);
  $('import-all-label').hidden = Boolean(isCsv);
  $('import-description-label').hidden = Boolean(isCsv);
  $('import-amount-label').hidden = Boolean(isCsv);
  $('import-confirm').textContent = isCsv ? 'These are gross totals per sale, not per-item amounts or payouts after fees.'
    : 'I have reviewed the selected currency and amount type. These are row totals, not per-item amounts.';
  const rows = workbook?.records.filter((row) => isCsv || $('import-all').checked || row.mine)
    .map(({ sourceDescription, ...row }) => {
      if (isCsv || !$('import-description').checked || !sourceDescription || sourceDescription.length > 1000) return row;
      const suggestion = suggestCategory(sourceDescription);
      return {
        ...row, description: sourceDescription,
        category: row.category === fallbackCategory && suggestion && suggestion !== 'Clothing' ? suggestion : row.category
      };
    }) ?? [];
  const uncategorized = rows.filter((row) => row.category === fallbackCategory).length;
  const longDescriptions = workbook?.records.filter((row) =>
    (row.mine || $('import-all').checked) && row.sourceDescription?.length > 1000).length ?? 0;
  const linkedText = !workbook ? '' : isCsv
    ? `${rows.length} valid sales. ${workbook.invalid} invalid records excluded. ${workbook.invalidRows.slice(0, 5).join(' ')}${workbook.invalid > 5 ? ' Only the first five errors are shown.' : ''}`
    : (workbook.importedSheets.length ? `Found ${rows.length} eligible sales in ${workbook.importedSheets.join(' and ')}. ` : 'No sheets matched the sales layout. ') +
    `${workbook.records.length - rows.length} not-mine rows excluded; ${workbook.invalid} invalid rows skipped. ` +
    `Not counted as sales (${workbook.skipped.length} sheets): ${workbook.skipped.join(', ') || 'none'}. ` +
    'Imported workbook amounts are flagged for review and excluded from reports by default. Verify any payout/gross exceptions and missing dates or quantities.';
  announce('import-summary', linkedText ? `${linkedText} ${uncategorized} sales without a clear category will be filed under Misc.${
    !isCsv && $('import-description').checked && longDescriptions ? ` ${longDescriptions} overlength descriptions will stay in the original workbook only.` : ''}` : '');
  $('save-import').disabled = !rows.length;
  return rows;
}

function renderReview() {
  const sheet = workbook?.sheets[Number($('workbook-sheet').value)];
  if (!sheet) {
    $('review-rows').replaceChildren(node('p', 'No worksheet preview available.', 'empty'));
    return;
  }
  showPage($('review-rows'), sheet.rawRows, reviewPage, (index) => { reviewPage = index; }, renderReview,
    'No populated rows were found.', (record) => {
      const row = node('article', undefined, 'review-row');
      row.append(node('strong', `Row ${record.rowNumber}`));
      const values = node('div', undefined, 'review-cells');
      for (const cell of record.cells) {
        const formula = cell.formula ? ` (formula: =${cell.formula})` : '';
        values.append(node('span', `${cell.key}: ${cell.value ?? '[no cached value]'}${formula}`));
      }
      row.append(values);
      return row;
    });
}

function renderArchives() {
  $('archive-list').replaceChildren(...archiveItems.map((item) => {
    const row = node('article', undefined, 'archive-row');
    const name = node('div', undefined, 'item-identity');
    name.append(node('strong', item.filename), node('small', new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.created_at))));
    const controls = node('div', undefined, 'row-actions');
    const remove = button('Remove copy', () => {
      controls.replaceChildren(button('Keep copy', renderArchives), button('Delete archived copy', () =>
        archiveAction(() => store.removeArchive(item.id), 'Archived copy removed. Sales and the original file were not changed.'), 'button danger'));
      controls.firstElementChild.focus();
    });
    controls.append(button('Review', async () => {
      try {
        const { archiveFile } = await import('./workbook.js');
        await previewWorkbook(archiveFile(await store.readArchive(item.id)));
        if (imports.open) $('workbook-review').open = true;
      } catch (error) {
        if (imports.open) announce('archive-status', error.message, true);
      }
    }), button('Download', async () => {
      try {
        const { archiveFile } = await import('./workbook.js');
        const file = archiveFile(await store.readArchive(item.id));
        if (!imports.open) return;
        const url = URL.createObjectURL(file);
        const link = node('a');
        link.href = url;
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        if (imports.open) announce('archive-status', error.message, true);
      }
    }), remove);
    row.append(name, controls);
    return row;
  }));
}

async function loadArchives() {
  const version = snapshot;
  const records = await store.listArchives();
  if (version !== snapshot || !imports.open) return;
  archiveItems = records;
  renderArchives();
}

async function archiveAction(action, message) {
  if (working) return;
  const version = snapshot;
  working = true;
  const controls = [...imports.querySelectorAll('button, input, select')].filter((control) => !control.disabled);
  for (const control of controls) control.disabled = true;
  try {
    const result = await action();
    if (version !== snapshot) return;
    announce('archive-status', typeof message === 'function' ? message(result) : message);
    try {
      await loadArchives();
    } catch (error) {
      if (version === snapshot) announce('archive-status', `The change was saved, but the archive list could not refresh. ${error.message}`, true);
    }
  } catch (error) {
    if (version === snapshot) announce('archive-status', error.message, true);
  } finally {
    for (const control of controls) control.disabled = false;
    if (version === snapshot) working = false;
  }
}

async function previewWorkbook(file) {
  const task = ++importTask;
  workbook = null;
  workbookFile = null;
  $('workbook-review').hidden = true;
  $('save-archive').disabled = true;
  reportImport();
  if (!file) return;
  announce('import-summary', 'Reading workbook…');
  try {
    const result = file.name.toLowerCase().endsWith('.csv')
      ? await (await import('./csv.js')).inspectCsv(file)
      : await (await import('./workbook.js')).inspectWorkbook(file);
    if (task !== importTask) return;
    workbook = result;
    workbookFile = file;
    if (result.kind === 'xlsx') $('import-currency').value = 'USD';
    $('save-archive').disabled = store.demo || result.kind !== 'xlsx';
    $('workbook-review').hidden = !result.sheets.length;
    selectOptions($('workbook-sheet'), result.sheets.map((sheet, index) => [
      String(index), `${sheet.name} (${sheet.rawRows.length} populated rows)${sheet.skipReason ? ' · layout needs review' : ''}`
    ]), '0');
    reviewPage = 0;
    renderReview();
    void refreshMapper();
    reportImport();
  } catch (error) {
    if (task === importTask) announce('import-summary', `Could not read the workbook. ${error.message}`, true);
  }
}

const mapperFields = ['map-type', 'map-amount', 'map-desc', 'map-platform', 'map-platform-col', 'map-quantity', 'map-year',
  'map-year-col', 'map-date-col', 'map-category', 'map-start', 'map-end', 'map-kind', 'map-currency', 'map-skip-zero'];
const letters = (id) => $(id).value.trim().toUpperCase();
const wholeNumber = (id) => $(id).value === '' ? null : Number($(id).value);

function currentSheet() {
  return workbook?.kind === 'xlsx' ? workbook.sheets[Number($('workbook-sheet').value)] : null;
}

function resetMapping() {
  mapped = null;
  $('map-save').disabled = true;
  announce('map-preview');
}

function mapperType() {
  const purchase = $('map-type').value === 'purchase';
  $('map-platform-label').textContent = purchase ? 'Store or source for every row' : 'Platform for every row';
  $('map-platform-col-label').hidden = purchase;
  $('map-quantity-label').hidden = purchase;
  $('map-kind-label').hidden = purchase;
  $('map-ledger-label').hidden = purchase;
  resetMapping();
}

async function refreshMapper() {
  resetMapping();
  const sheet = currentSheet();
  $('sheet-mapper').hidden = !sheet;
  if (!sheet) return;
  const { suggestMappings } = await import('./mapping.js');
  const suggestions = suggestMappings(sheet);
  const apply = (item) => {
    $('map-amount').value = item.amount;
    $('map-desc').value = item.desc;
    $('map-year').value = item.year ?? '';
    $('map-year-col').value = item.yearCol;
    resetMapping();
    $('map-amount').focus();
  };
  $('mapper-suggestions').replaceChildren(...(suggestions.length
    ? [node('span', 'Columns this sheet totals itself:', 'fineprint'), ...suggestions.map((item) =>
      button(`${item.desc ? `${item.desc} + ` : ''}${item.amount}${item.sheetTotal != null ? ` (sheet total ${money(item.sheetTotal, $('map-currency').value)})` : ''}`, () => apply(item)))]
    : [node('span', 'No column totals found. Enter the columns yourself.', 'fineprint')]));
  for (const id of mapperFields) if (!['map-type', 'map-kind', 'map-currency', 'map-skip-zero'].includes(id)) $(id).value = '';
  if (suggestions[0]) apply(suggestions[0]);
}

async function previewMapping() {
  resetMapping();
  const sheet = currentSheet();
  if (!sheet) return;
  try {
    const { mapSheet, suggestMappings } = await import('./mapping.js');
    const mapping = {
      sheet: sheet.name, type: $('map-type').value, amount: letters('map-amount'), desc: letters('map-desc'),
      platform: $('map-platform').value.trim(), platformCol: letters('map-platform-col'), quantityCol: letters('map-quantity'),
      year: wholeNumber('map-year'), yearCol: letters('map-year-col'), dateCol: letters('map-date-col'),
      category: $('map-category').value.trim(), startRow: wholeNumber('map-start'), endRow: wholeNumber('map-end'),
      amountKind: $('map-kind').value, skipZero: $('map-skip-zero').checked, ledger: $('map-ledger').value
    };
    const result = mapSheet(workbook, mapping);
    const currency = $('map-currency').value;
    const total = suggestMappings(sheet).find((item) => item.amount === mapping.amount)?.sheetTotal;
    const reasons = new Map();
    for (const item of result.skipped) reasons.set(item.reason, [...(reasons.get(item.reason) ?? []), item.row]);
    const skipped = [...reasons].map(([reason, rows]) => `${reason}: rows ${rows.slice(0, 12).join(', ')}${rows.length > 12 ? ` and ${rows.length - 12} more` : ''}`);
    const check = total == null ? 'This column has no sheet total to compare against.'
      : total === result.mappedTotal ? `Matches the sheet’s own total of ${money(total, currency)}.`
        : `The sheet’s own total for this column is ${money(total, currency)}; the difference is ${money(total - result.mappedTotal, currency)} from skipped rows or rows outside the range.`;
    mapped = { ...result, mapping, currency };
    announce('map-preview', `${result.records.length} ${mapping.type === 'sale' ? 'sales' : 'purchases'} totaling ${money(result.mappedTotal, currency)}. ${check} ${result.skipped.length ? `Skipped ${result.skipped.length}: ${skipped.join('; ')}.` : 'No rows skipped.'}`);
    $('map-save').disabled = !result.records.length;
  } catch (error) {
    announce('map-preview', error.message, true);
  }
}

async function saveMapping() {
  if (!mapped?.records.length || working) return;
  const { records, mapping, currency } = mapped;
  const rows = records.map((row) => ({ ...row, currency, ...(mapping.type === 'sale' ? { ledger: mapping.ledger } : {}) }));
  working = true;
  $('map-save').disabled = true;
  try {
    const added = mapping.type === 'purchase' ? (await store.importPurchases(rows)).added : await store.import(rows);
    mapped = null;
    await reload();
    if (mapping.type === 'sale') {
      $('period').value = 'all';
      $('currency-filter').value = currency;
      renderSales();
    }
    announce('map-preview', `Added ${added} ${mapping.type === 'sale' ? 'sales' : 'purchases'} from ${mapping.sheet}, marked Needs review. ${rows.length - added} already added earlier were skipped.`);
  } catch (error) {
    announce('map-preview', error.message, true);
    $('map-save').disabled = false;
  } finally {
    working = false;
  }
}

async function markShownReviewed(kind) {
  const ids = (kind === 'sale' ? shownSales : shownPurchases).filter((row) => row.needs_review).map((row) => row.id);
  if (!ids.length || working) return;
  working = true;
  try {
    await store.markReviewed(kind, ids);
    await reload(`Marked ${ids.length} ${kind === 'sale' ? 'sales' : 'purchases'} as reviewed.`);
  } catch (error) {
    announce('status', error.message, true);
  } finally {
    working = false;
  }
}

function localSummary() {
  try {
    const keys = ['secondhand-private-local-sales-v1', 'secondhand-private-local-purchases-v1', 'secondhand-private-local-workbooks-v1'];
    const [salesCount, purchaseCount, archiveCount] = keys.map((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length);
    return { salesCount, purchaseCount, archiveCount, total: salesCount + purchaseCount + archiveCount };
  } catch {
    return { total: 0 };
  }
}

function renderDataTools() {
  const local = localSummary();
  $('download-backup').hidden = !store.local || store.demo;
  $('move-browser').hidden = store.local || !local.total;
  $('restore-label').hidden = store.demo;
  $('data-note').textContent = store.demo
    ? 'This is fictional demo data. Nothing here is saved to an account.'
    : store.local
      ? 'Your records are stored only in this browser on this device. Download a backup regularly. When accounts are set up, sign in on this same site and move these records into your account.'
      : local.total
        ? `This browser also has ${local.salesCount} sales, ${local.purchaseCount} purchases and ${local.archiveCount} workbook archives saved before you signed in. Moving them copies them into your account; anything already moved is skipped, so it’s safe to repeat.`
        : 'Your records are saved to your account and sync across devices. To bring in records from another device, download a backup file there and add it here.';
}

async function runMigration(data) {
  const { migrate, summarizeBackup } = await import('./migrate.js');
  const counts = summarizeBackup(data);
  announce('data-status', `Moving ${counts.sales} sales, ${counts.purchases} purchases and ${counts.archives} archives…`);
  const result = await migrate(store, data);
  await reload();
  announce('data-status', `Added ${result.salesAdded} sales, ${result.purchasesAdded} purchases and ${result.archivesAdded} archives. Skipped ${result.salesSkipped + result.purchasesSkipped + result.archivesSkipped} that were already there. Your original copy was not deleted.`);
}

async function dataAction(action) {
  if (working) return;
  working = true;
  const controls = [...document.querySelectorAll('.data-tools button, .data-tools input')];
  for (const control of controls) control.disabled = true;
  try {
    await action();
  } catch (error) {
    announce('data-status', error.message, true);
  } finally {
    for (const control of controls) control.disabled = false;
    working = false;
    renderDataTools();
  }
}

function wire() {
  for (const id of ['currency-filter', 'sale-currency', 'purchase-currency', 'import-currency']) {
    selectOptions($(id), id === 'import-currency' ? [['', 'Choose currency'], ...textOptions(currencies)] : textOptions(currencies));
  }
  for (const id of ['period', 'platform-filter', 'category-filter', 'art-item-filter', 'currency-filter', 'nc-filter', 'from', 'through', 'review-only', 'include-unreviewed']) {
    $(id).addEventListener('change', () => { salePage = 0; renderSales(); });
  }
  function previewArtMapping(kind) {
    if (loading || working) return;
    artMappingPlan = kind === 'customers' ? planArtCustomers(allSales) : kind === 'months' ? planArtMonthDates(allSales) : planArtMapping(allSales);
    artMappingPlan.kind = kind;
    const { proposals, untyped } = artMappingPlan;
    $('art-mapping-list').replaceChildren(...proposals.map(({ expected, patch }) =>
      node('li', `${expected.name} · ${expected.description} → ${[
        patch.art_item && `Item: ${patch.art_item}`,
        patch.art_size && `Size: ${patch.art_size}`,
        patch.customer && `Customer: ${patch.customer}`,
        patch.sold_on && `Date: ${patch.sold_on} (first of recorded month)`,
        patch.description && `Description: ${patch.description}`
      ].filter(Boolean).join(' · ')}`)));
    if (kind === 'months') {
      const { noMonth, dated, range, unclear } = artMappingPlan.skipped;
      $('art-mapping-summary').textContent = `${proposals.length} dates can be set to the first of the recorded month, not the actual day. ${dated} already dated, ${range} year ranges, ${unclear} unclear, and ${noMonth} without a month will be left unchanged.`;
    } else {
      $('art-mapping-summary').textContent = kind === 'customers'
        ? `${proposals.length} entries have suggested customer names. ${artMappingPlan.existing} matching entries already have a customer and will not be changed. Other sources need individual review.`
        : `${proposals.length} entries have suggested changes. ${untyped} entries would still have no recorded item type and need individual review.`;
    }
    $('apply-art-mapping').disabled = proposals.length === 0;
    $('art-mapping-preview').hidden = false;
    announce('art-mapping-status');
  }
  $('preview-art-mapping').onclick = () => previewArtMapping('art');
  $('preview-art-customers').onclick = () => previewArtMapping('customers');
  $('preview-art-months').onclick = () => previewArtMapping('months');
  $('apply-art-mapping').onclick = async () => {
    if (loading || working || !artMappingPlan?.proposals.length) return;
    const version = snapshot;
    const owner = user;
    const proposals = artMappingPlan.proposals;
    const kind = artMappingPlan.kind;
    let updated = 0;
    let skipped = 0;
    let failure = '';
    const applied = [];
    working = true;
    $('preview-art-mapping').disabled = true;
    $('preview-art-customers').disabled = true;
    $('preview-art-months').disabled = true;
    $('apply-art-mapping').disabled = true;
    announce('art-mapping-status', `Applying updates: 0 of ${proposals.length} checked.`);
    try {
      const update = await store.prepareArtMapping(owner);
      for (const { expected, patch } of proposals) {
        if (version !== snapshot) throw new Error('The active account changed.');
        if (await update(expected, patch)) { updated++; applied.push({ expected, patch }); }
        else skipped++;
        if ((updated + skipped) % 10 === 0) {
          announce('art-mapping-status', `Applying updates: ${updated + skipped} of ${proposals.length} checked.`);
        }
      }
      const current = new Map((await store.list()).map((row) => [row.id, row]));
      const verified = applied.filter(({ expected, patch }) =>
        Object.entries(patch).every(([key, value]) => current.get(expected.id)?.[key] === value)).length;
      if (verified !== updated) failure = `Only ${verified} of ${updated} confirmed updates still match on re-read.`;
    } catch (error) {
      failure = `Stopped: ${error.message} The last attempted update may need checking.`;
    } finally {
      working = false;
      $('preview-art-mapping').disabled = false;
      $('preview-art-customers').disabled = false;
      $('preview-art-months').disabled = false;
      artMappingPlan = undefined;
      $('art-mapping-preview').hidden = true;
      if (version === snapshot) {
        await reload();
        announce('art-mapping-status', `${updated} updates confirmed; ${skipped} changed or missing entries skipped. ${failure}${kind === 'art' ? ' Review remaining unrecorded types before updating them.' : ''}`, Boolean(failure));
      }
    }
  };
  $('sale-search').addEventListener('input', (event) => {
    searches[ledgerView] = event.currentTarget.value;
    announce('export-ledger-status');
    salePage = 0;
    renderSales();
  });
  $('purchase-search').addEventListener('input', (event) => {
    searches.purchases = event.currentTarget.value;
    announce('export-purchases-status');
    purchasePage = 0;
    renderPurchases();
  });
  $('clear-purchase-search').onclick = () => {
    $('purchase-search').value = searches.purchases = '';
    announce('export-purchases-status');
    purchasePage = 0;
    renderPurchases();
  };
  $('reset-filters').onclick = () => {
    $('sale-search').value = searches[ledgerView] = '';
    announce('export-ledger-status');
    $('period').value = 'year';
    if (ledgerView === 'resale') {
      $('platform-filter').value = '';
      $('category-filter').value = '';
      $('nc-filter').value = 'all';
    } else {
      $('art-item-filter').value = '';
    }
    $('currency-filter').value = $('currency-filter').options[0]?.value ?? 'USD';
    $('from').value = '';
    $('through').value = '';
    $('review-only').checked = false;
    $('include-unreviewed').checked = false;
    salePage = 0;
    renderSales();
    announce('status', 'Filters reset.');
  };
  $('show-nc').onclick = () => {
    $('nc-filter').value = $('nc-filter').value === 'nc' ? 'all' : 'nc';
    salePage = 0;
    announce('export-ledger-status');
    renderSales();
  };
  $('sales-tab').onclick = () => { showTab('sales'); render(); };
  $('purchases-tab').onclick = () => showTab('purchases');
  $('add-sale').onclick = () => currentTab === 'purchases' ? openPurchase() : openSale();
  $('art-tab').onclick = () => { showTab('art'); render(); };
  $('add-purchase').onclick = () => openPurchase();
  $('close-sale').onclick = () => entry.close();
  $('close-photo').onclick = () => photoDialog.close();
  $('close-import').onclick = () => imports.close();
  entry.addEventListener('close', () => { photoTask++; $('photo-input').value = ''; showPhoto(); });
  imports.addEventListener('close', () => {
    importTask++;
    workbook = null;
    workbookFile = null;
    archiveItems = [];
    $('review-rows').replaceChildren();
    $('archive-list').replaceChildren();
    importForm.reset();
  });
  photoDialog.addEventListener('close', () => $('view-photo-image').removeAttribute('src'));
  for (const dialog of [entry, imports]) dialog.addEventListener('cancel', (event) => {
    if (working) event.preventDefault();
  });
  $('entry-type').onchange = switchEntry;
  saleField('ledger').onchange = showArtFields;
  $('sale-currency').onchange = () => refreshLinks();
  $('link-purchase').onchange = () => refreshLinks();
  for (const form of [saleForm, purchaseForm]) {
    form.elements.namedItem('name').oninput = () => refreshSuggestion(form);
    form.elements.description.oninput = () => refreshSuggestion(form);
    form.elements.category.onchange = () => {
      if (form.elements.category.value.trim()) manualCategories.add(form);
      else manualCategories.delete(form);
      refreshSuggestion(form);
    };
  }
  $('refresh').onclick = () => reload('Up to date.');
  window.addEventListener('focus', () => {
    if (store && !store.local && !working && !entry.open && !imports.open && !photoDialog.open) void reload();
  });

  $('login-form').onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = values.get('email').trim();
    const password = values.get('password');
    const mode = event.submitter?.value ?? 'login';
    const controls = [...form.querySelectorAll('button:not(:disabled)')];
    if (!form.elements.email.reportValidity()) return;
    const base = new URL(location.pathname, location.origin).href;
    for (const control of controls) control.disabled = true;
    try {
      const captchaToken = captchaKey ? (await captcha).token() : undefined;
      if (captchaKey && !captchaToken) throw new Error('Complete the verification challenge first.');
      if (mode === 'signup') {
        if (!publicSignup) throw new Error('Public registration is not enabled.');
        const signedIn = await store.signUp(email, password, captchaToken, base, values.has('remember'));
        announce('status', signedIn ? 'Account created. Your new ledger starts blank.'
          : 'If the address can be registered, check your inbox for a confirmation link.');
      } else if (mode === 'reset') {
        await store.resetEmail(email, captchaToken, base);
        announce('status', 'If an account exists for that email, a password reset link will be sent.');
      } else {
        await store.signIn(email, password, captchaToken, values.has('remember'));
      }
      form.reset();
    } catch (error) {
      announce('status', error.message, true);
    } finally {
      if (captcha) void captcha.then((widget) => widget.reset(), () => {});
      for (const control of controls) control.disabled = false;
    }
  };
  $('password-form').onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await store.updatePassword(form.elements.password.value);
      form.reset();
      announce('data-status', 'Password changed. Use the new password next time you sign in.');
    } catch (error) {
      announce('data-status', error.message, true);
    } finally {
      submit.disabled = false;
    }
  };
  $('reset-form').onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await store.updatePassword(form.elements.password.value);
      await store.signOut();
      closeRecovery();
      announce('status', 'Password updated. Sign in with your new password.');
    } catch (error) {
      announce('status', error.message, true);
    } finally {
      submit.disabled = false;
    }
  };
  $('cancel-reset').onclick = async () => {
    try {
      await store.signOut();
      closeRecovery();
      announce('status', 'Password reset canceled.');
    } catch (error) {
      announce('status', error.message, true);
    }
  };
  $('sign-out').onclick = async () => {
    const control = $('sign-out');
    control.disabled = true;
    try {
      await store.signOut();
      updateMode(null);
    } catch (error) {
      announce('status', `Could not sign out. ${error.message}`, true);
    } finally {
      control.disabled = false;
    }
  };
  $('photo-input').onchange = async (event) => {
    const input = event.currentTarget;
    const [file] = input.files;
    if (!file) return;
    const task = ++photoTask;
    setPhotoBusy(true);
    announce('sale-message');
    try {
      const value = await compressPhoto(file);
      if (task !== photoTask) return;
      photoValue = value;
      showPhoto(value);
    } catch (error) {
      if (task === photoTask) {
        input.value = '';
        announce('sale-message', `${error.message} The previous photo selection was not changed.`, true);
      }
    } finally {
      if (task === photoTask) setPhotoBusy(false);
    }
  };
  $('sold-in-nc').onchange = () => { $('sold-in-nc').dataset.touched = 'yes'; $('nc-help').hidden = true; };
  $('remove-photo').onclick = () => {
    photoTask++;
    photoValue = null;
    $('photo-input').value = '';
    setPhotoBusy(false);
    showPhoto();
  };
  saleForm.onsubmit = (event) => {
    event.preventDefault();
    if (photoBusy || working) return;
    const values = new FormData(saleForm);
    try {
      const date = values.get('sold_on') || null;
      const purchase = purchaseFor(values.get('purchase_id'));
      const quantity = values.get('quantity') ? Number(values.get('quantity')) : null;
      const payout = values.get('amount_kind') === 'payout';
      const amount = cents(values.get('gross'), false, true);
      if (purchase && quantity !== 1) throw new Error('A linked purchase can only be used on a one-item sale.');
      const record = {
        name: clean(values.get('name'), 'an item name'), platform: platformForEntry(clean(values.get('platform'), 'a platform'), editing?.platform, allSales.map((sale) => sale.platform)),
        category: clean(values.get('category'), 'a category'), sold_on: date,
        description: values.get('description').trim() || null,
        listing_url: listingLink(values.get('listing_url')),
        sale_year: date ? Number(date.slice(0, 4)) : editing.sale_year, sale_year_end: date ? null : editing?.sale_year_end ?? null,
        currency: values.get('currency'),
        quantity, mine: values.get('mine') === '' ? null : values.get('mine') === 'yes',
        sold_in_nc: editing && editing.sold_in_nc == null && !$('sold-in-nc').dataset.touched ? null : values.has('sold_in_nc'),
        gross: payout ? editing?.gross ?? 0 : amount, payout: payout ? amount : null, needs_review: values.has('needs_review'),
        purchase_id: purchase?.id ?? null, ledger: values.get('ledger'),
        customer: values.get('customer').trim() || null, notes: values.get('notes').trim() || null,
        ...keptCosts()
      };
      if (photoValue !== undefined) record.photo = photoValue;
      void mutate(() => store.save(editing?.id, record), 'Sale saved. If it is not shown, check your current filters.', entry, 'sale-message');
    } catch (error) {
      announce('sale-message', error.message, true);
    }
  };
  artForm.onsubmit = (event) => {
    event.preventDefault();
    if (photoBusy || working) return;
    const values = new FormData(artForm);
    try {
      const record = artRecord(Object.fromEntries(values), editing, $('currency-filter').value, photoValue);
      void mutate(() => store.save(editing?.id, record), 'Sale saved. If it is not shown, check your current filters.', entry, 'sale-message');
    } catch (error) {
      announce('sale-message', error.message, true);
    }
  };
  purchaseForm.onsubmit = (event) => {
    event.preventDefault();
    const values = new FormData(purchaseForm);
    try {
      const record = {
        name: clean(values.get('name'), 'an item name'), source: clean(values.get('source'), 'a store or source'),
        description: values.get('description').trim() || null,
        category: clean(values.get('category'), 'a category'), bought_on: values.get('bought_on') || null,
        purchase_year: values.get('bought_on') ? Number(values.get('bought_on').slice(0, 4)) : editingPurchase.purchase_year,
        currency: purchaseField('currency').value, cost: cents(values.get('cost')), needs_review: values.has('needs_review')
      };
      void mutate(() => store.savePurchase(editingPurchase?.id, record), 'Purchase saved.', entry, 'sale-message');
    } catch (error) {
      announce('sale-message', error.message, true);
    }
  };

  $('delete-sale').onclick = () => { $('delete-confirm').hidden = false; $('keep-sale').focus(); };
  $('keep-sale').onclick = () => { $('delete-confirm').hidden = true; $('delete-sale').focus(); };
  $('confirm-delete').onclick = () => mutate(() => store.remove(editing.id), 'Sale deleted.', entry, 'sale-message');
  $('delete-art').onclick = () => { $('delete-art-confirm').hidden = false; $('keep-art').focus(); };
  $('keep-art').onclick = () => { $('delete-art-confirm').hidden = true; $('delete-art').focus(); };
  $('confirm-delete-art').onclick = () => mutate(() => store.remove(editing.id), 'Sale deleted.', entry, 'sale-message');
  $('delete-purchase').onclick = () => { $('delete-purchase-confirm').hidden = false; $('keep-purchase').focus(); };
  $('keep-purchase').onclick = () => { $('delete-purchase-confirm').hidden = true; $('delete-purchase').focus(); };
  $('confirm-delete-purchase').onclick = () => mutate(() => store.removePurchase(editingPurchase.id), 'Purchase deleted.', entry, 'sale-message');

  $('import-workbook').onclick = () => {
    if (loading || working) return;
    workbook = null;
    workbookFile = null;
    importForm.reset();
    reportImport();
    $('import-privacy').textContent = store.demo
      ? 'In demo mode you can review a workbook without saving it. Use private sync to archive a real workbook across devices.'
      : store.local ? 'Files and imported records stay in this browser profile. This view does not sync across devices.'
      : 'The workbook is read in your browser. Nothing is sent to your private account until you choose to archive the workbook or import supported sales.';
    $('archive-panel').hidden = store.demo;
    $('workbook-review').hidden = true;
    $('workbook-review').open = false;
    $('save-archive').hidden = store.demo;
    $('save-archive').disabled = true;
    announce('archive-status');
    imports.showModal();
    if (!store.demo) loadArchives().catch((error) => {
      if (imports.open) announce('archive-status', `Could not load archives. ${error.message}`, true);
    });
  };
  $('workbook-input').onchange = (event) => previewWorkbook(event.currentTarget.files[0]);
  $('download-template').onclick = async () => {
    try {
      const { salesTemplate } = await import('./csv.js');
      const url = URL.createObjectURL(new Blob([salesTemplate], { type: 'text/csv' }));
      const link = node('a');
      link.href = url;
      link.download = 'secondhand-sales-template.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      announce('import-summary', `Could not download the template. ${error.message}`, true);
    }
  };
  $('workbook-sheet').onchange = () => { reviewPage = 0; renderReview(); void refreshMapper(); };
  selectOptions($('map-currency'), textOptions(currencies));
  for (const id of mapperFields) $(id).addEventListener('input', resetMapping);
  $('map-type').onchange = mapperType;
  $('sheet-mapper').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches('input')) {
      event.preventDefault();
      void previewMapping();
    }
  });
  $('map-check').onclick = previewMapping;
  $('map-save').onclick = saveMapping;
  $('review-sales').onclick = () => markShownReviewed('sale');
  $('review-purchases').onclick = () => markShownReviewed('purchase');
  $('purchase-review-only').onchange = () => { purchasePage = 0; renderPurchases(); };
  const tabExport = (status, run) => async () => {
    try {
      announce(status, await run());
    } catch (error) {
      announce(status, error.message, true);
    }
  };
  $('export-ledger').onclick = tabExport('export-ledger-status', async () => {
    // sales holds only the open tab's ledger.
    const filters = currentFilters();
    if (filters.start && filters.end && filters.start > filters.end) throw new Error('The start date must be on or before the end date.');
    const name = ledgerView === 'art' ? 'Paintings & ornaments' : 'Sales';
    const chosen = filterSales(sales, filters).filter(inView);
    const scope = `${name} matching: ${describeFilters(filters)}. Entries needing review are included and marked.`;
    await downloadXlsx({ sales: chosen, purchases: [], scope, only: ledgerView }, `secondhand-${ledgerView === 'art' ? 'paintings-ornaments' : 'sales'}`);
    return `Downloaded ${chosen.length} ${name.toLowerCase()} entr${chosen.length === 1 ? 'y' : 'ies'} as an Excel file. Keep it private.`;
  });
  const exportPurchases = (all) => tabExport('export-purchases-status', async () => {
    const year = $('purchase-year').value;
    const matching = filterPurchases(purchases, searches.purchases);
    const chosen = all ? matching : matching.filter((row) => String(row.purchase_year) === year);
    const scope = `${all ? 'Clothing purchases from all years' : `Clothing purchases from ${year}`}${searches.purchases.trim() ? `, search: ${searches.purchases.trim()}` : ''}.`;
    await downloadXlsx({ sales: [], purchases: chosen, scope, only: 'purchases' },
      `secondhand-purchases-${all ? 'all' : year}`);
    return `Downloaded ${chosen.length} purchase${chosen.length === 1 ? '' : 's'}${all ? '' : ` from ${year}`} as an Excel file. Keep it private.`;
  });
  $('export-purchases').onclick = exportPurchases(false);
  $('export-purchases-all').onclick = exportPurchases(true);
  $('export-excel').onclick = () => dataAction(async () => {
    const filters = currentFilters();
    const filtered = $('export-scope').value === 'filtered';
    if (filtered && filters.start && filters.end && filters.start > filters.end) throw new Error('The start date must be on or before the end date.');
    const chosen = filtered ? filterSalesByLedgerSearch(allSales, filters, searches) : allSales;
    const scope = filtered
      ? `Sales and paintings matching: ${describeFilters({ ...filters, search: '' })}${filters.ncOnly ? ' (NC filter applies only to Sales)' : ''}. Sales search: ${searches.resale.trim() || '(none)'}; paintings search: ${searches.art.trim() || '(none)'}. Entries needing review are included and marked. All clothing purchases.`
      : 'All sales, paintings & ornaments and clothing purchases in your account, in every currency.';
    await downloadXlsx({ sales: chosen, purchases, scope }, `secondhand-${filtered ? 'filtered' : 'all'}`);
    announce('data-status', `Excel file downloaded with ${chosen.length} sale${chosen.length === 1 ? '' : 's'} and ${purchases.length} purchase${purchases.length === 1 ? '' : 's'}. It contains your private records; keep it somewhere safe.`);
  });
  $('purchase-year').onchange = renderPurchaseYear;
  $('download-backup').onclick = () => dataAction(async () => {
    const backup = await store.exportBackup();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
    const link = node('a');
    link.href = url;
    link.download = `secondhand-backup-${localDate()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('data-status', 'Backup downloaded. It contains your records and photos; keep it somewhere private.');
  });
  $('move-browser').onclick = () => dataAction(async () => runMigration(await browserLedger().exportBackup()));
  $('restore-backup').onchange = (event) => dataAction(async () => {
    const [file] = event.currentTarget.files;
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) throw new Error('Backup files over 50 MB are not supported.');
    const { readBackup } = await import('./migrate.js');
    await runMigration(readBackup(await file.text()));
  });
  $('save-archive').onclick = () => {
    if (!workbookFile || store.demo || workbook?.kind !== 'xlsx') return;
    const file = workbookFile;
    void archiveAction(async () => {
      const { archivePayload } = await import('./workbook.js');
      return store.saveArchive(await archivePayload(file));
    }, (added) => added ? 'Exact workbook copy saved privately. No rows were added to your sales totals.' : 'An identical copy is already archived.');
  };
  $('import-all').onchange = reportImport;
  $('import-description').onchange = reportImport;
  importForm.onsubmit = (event) => {
    event.preventDefault();
    const csv = workbook?.kind === 'csv';
    const payout = $('import-amount-kind').value === 'payout';
    const rows = reportImport().map((row) => csv ? row : ({
      ...row, currency: $('import-currency').value, needs_review: true,
      payout: payout ? row.gross : null, gross: payout ? 0 : row.gross
    }));
    if (!rows.length) return;
    void mutate(async () => {
      const added = await store.import(rows);
      $('period').value = 'all';
      $('platform-filter').value = '';
      $('category-filter').value = '';
      $('currency-filter').value = rows[0].currency;
      salePage = 0;
      return added;
    }, (added) => `Imported ${added} sales. ${rows.length - added} previously imported rows were skipped.`, imports, 'import-summary');
  };
}

try {
  store = openStore(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    import.meta.env.VITE_LOCAL_PRIVATE === 'true');
  wire();
  $('footer').textContent = store.demo
    ? 'Demo mode · Fictional sample entries. Changes stay in this browser and do not sync.'
    : store.local ? 'Private local view · Records stay in this browser and do not sync. Keep a separate backup.'
    : 'Private ledger · Changes save online. Reopen or refresh on another device to see the latest entries.';
  if (store.local) updateMode('local');
  else {
    announce('status', 'Checking sign-in…');
    $('sign-up').hidden = $('sign-up-hint').hidden = !publicSignup;
    if (captchaKey) {
      $('auth-captcha').hidden = false;
      captcha = loadCaptcha($('auth-captcha'), captchaKey);
      void captcha.catch((error) => { if (!user) announce('status', error.message, true); });
    }
    store.onAuthChange((id, event) => {
      if (event === 'PASSWORD_RECOVERY') showRecovery();
      else if (!recovering) updateMode(id);
    });
  }
} catch (error) {
  announce('status', error.message, true);
}
