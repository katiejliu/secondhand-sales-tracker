import { cents, costs, fallbackCategory, currencies, listingLink, localDate, suggestCategory } from './sales.js';
import { fingerprint } from './workbook.js';

const required = ['name', 'platform', 'sold_on', 'currency', 'gross'];
const optional = ['description', 'category', 'quantity', 'fees', 'shipping', 'item_cost', 'other', 'listing_url'];
export const salesTemplate = `${[...required, ...optional].join(',')}\n`;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else value += char;
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(value);
      value = '';
      closed = false;
      if (char !== ',') {
        if (char === '\r' && text[i + 1] === '\n') i++;
        rows.push(row);
        row = [];
      }
    } else if (char === '"' && !value && !closed) {
      quoted = true;
    } else {
      if (char === '"' || closed) throw new Error('CSV quotation is invalid.');
      value += char;
    }
  }
  if (quoted) throw new Error('A CSV quoted field was not closed.');
  if (row.length || value || closed) rows.push([...row, value]);
  return rows;
}

export async function inspectCsv(file) {
  if (file.size > 1024 * 1024) throw new Error('Choose a CSV smaller than 1 MB.');
  const bytes = await file.arrayBuffer();
  const hash = await fingerprint(bytes);
  const [header, ...data] = parseCsv(new TextDecoder().decode(bytes));
  const columns = header?.map((cell) => cell.trim().toLowerCase()) ?? [];
  if (new Set(columns).size !== columns.length || required.some((name) => !columns.includes(name)) ||
      columns.some((name) => !required.includes(name) && !optional.includes(name))) {
    throw new Error('Use the sales CSV template headers. Archive your XLSX separately to preserve extra columns.');
  }
  if (data.length > 500) throw new Error('Import up to 500 CSV records per file.');
  const records = [];
  const rawRows = [];
  const invalidRows = [];
  for (const [index, values] of data.entries()) {
    if (values.every((part) => !part.trim())) continue;
    const rowNumber = String(index + 2);
    rawRows.push({ rowNumber, cells: values.map((value, i) => ({ key: columns[i] ?? `Extra column ${i + 1}`, value })) });
    const fields = Object.fromEntries(columns.map((name, i) => [name, values[i]?.trim() ?? '']));
    try {
      if (values.length !== columns.length || !fields.name || fields.name.length > 120 || !fields.platform ||
          fields.platform.length > 40 || (fields.category?.length ?? 0) > 40 ||
          (fields.description?.length ?? 0) > 1000) throw new Error('Check name, platform, description, category, and column count.');
      const date = /^\d{4}-\d{2}-\d{2}$/.test(fields.sold_on) && new Date(`${fields.sold_on}T12:00:00`);
      if (!date || Number.isNaN(date.getTime()) || fields.sold_on < '1900-01-01' || localDate(date) !== fields.sold_on) {
        throw new Error('Enter a valid sold_on date in YYYY-MM-DD format.');
      }
      const currency = fields.currency.toUpperCase();
      if (!currencies.includes(currency)) throw new Error(`Use one of: ${currencies.join(', ')}.`);
      const quantity = fields.quantity ? Number(fields.quantity) : 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new Error('Quantity must be between 1 and 9,999.');
      records.push({
        name: fields.name, platform: fields.platform, sold_on: fields.sold_on, sale_year: Number(fields.sold_on.slice(0, 4)),
        description: fields.description || null,
        category: fields.category || suggestCategory(`${fields.name} ${fields.description ?? ''}`) || fallbackCategory,
        currency, quantity, mine: null, gross: cents(fields.gross),
        listing_url: listingLink(fields.listing_url), import_key: `csv:${hash}:${rowNumber}`,
        ...Object.fromEntries(costs.map((key) => [key, cents(fields[key] ?? '', true)]))
      });
    } catch (error) {
      invalidRows.push(`Record ${rowNumber}: ${error.message}`);
    }
  }
  return { kind: 'csv', records, invalid: invalidRows.length, invalidRows, skipped: [], importedSheets: ['CSV'], sheets: [{ name: 'CSV', rawRows }] };
}
