// Generic, user-controlled mapping of any worksheet into sales or purchases.
// Nothing here knows about a particular workbook: suggestions come only from the sheet's
// own SUM formulas and year-like cells, and every mapped row is flagged for review.
import { fallbackCategory, quantityAssumed } from './sales.js';
const summaryLabel = /^\s*(grand\s+)?(totals?|revenue|profits?|costs?|sum|subtotal)\b/i;
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const columnName = /^[A-Z]{1,3}$/;

export function hash16(text) {
  let value = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
  }
  return value.toString(16).padStart(16, '0');
}

export function excelDate(serial, date1904 = false) {
  const days = Number(serial);
  if (!Number.isInteger(days) || days < 1 || days > 2958465) return null;
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + days * 86400000).toISOString().slice(0, 10);
}

export function yearValue(value) {
  const text = String(value ?? '').trim();
  const year = Number(text);
  return /^\d{4}(\.0+)?$/.test(text) && year >= 1900 && year <= 2100 ? year : undefined;
}

const columnIndex = (key) => [...key].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0);
const columnLetter = (index) => {
  let text = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) text = String.fromCharCode(65 + ((n - 1) % 26)) + text;
  return text;
};
const isNumber = (text) => /^-?\d+(\.\d+)?(E[-+]?\d+)?$/i.test(text ?? '');

export function sheetColumns(sheet) {
  const keys = new Set(sheet.rawRows.flatMap((row) => row.cells.map((cell) => cell.key)));
  return [...keys].sort((a, b) => columnIndex(a) - columnIndex(b));
}

// A whole-column SUM such as =sum(B:B) tells us which column holds amounts and what the
// sheet itself believes they add up to. The column to its left is the usual description.
export function suggestMappings(sheet) {
  const suggestions = [];
  const sheetYear = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(sheet.name)?.[1];
  const columnA = sheet.rawRows.filter((row) => row.cells.some((cell) => cell.key === 'A' && yearValue(cell.value)));
  for (const row of sheet.rawRows) {
    for (const cell of row.cells) {
      const match = /^sum\(([A-Z]{1,3}):\1\)$/i.exec(cell.formula?.replace(/\s/g, '') ?? '');
      if (!match) continue;
      const amount = match[1].toUpperCase();
      const left = columnIndex(amount) > 1 ? columnLetter(columnIndex(amount) - 1) : '';
      const textLeft = sheet.rawRows.filter((item) => item.cells.some((c) => c.key === left && c.value && !isNumber(c.value))).length;
      if (suggestions.some((item) => item.amount === amount)) continue;
      suggestions.push({
        amount, desc: textLeft > 1 ? left : '', totalCell: `${cell.key}${row.rowNumber}`,
        sheetTotal: isNumber(cell.value) ? Math.round(Number(cell.value) * 100) : null,
        year: sheetYear ? Number(sheetYear) : null,
        yearCol: !sheetYear && columnA.length > 1 ? 'A' : ''
      });
    }
  }
  return suggestions;
}

export function validateMapping(mapping) {
  for (const key of ['desc', 'amount', 'platformCol', 'quantityCol', 'dateCol', 'yearCol']) {
    if (mapping[key] && !columnName.test(mapping[key])) throw new Error(`“${mapping[key]}” is not a column letter.`);
  }
  if (!mapping.amount) throw new Error('Choose the column that holds amounts.');
  if (!['sale', 'purchase'].includes(mapping.type)) throw new Error('Choose sales or purchases.');
  if (mapping.year != null && (!Number.isInteger(mapping.year) || mapping.year < 1900 || mapping.year > 2100)) {
    throw new Error('Enter a year between 1900 and 2100.');
  }
  if (mapping.year == null && !mapping.yearCol && !mapping.dateCol) {
    throw new Error('Enter a year, or choose a column with years or dates.');
  }
  if (mapping.startRow && mapping.endRow && mapping.startRow > mapping.endRow) throw new Error('The first row must be before the last row.');
}

export function mapSheet(workbook, mapping) {
  validateMapping(mapping);
  const sheet = workbook.sheets.find((item) => item.name === mapping.sheet);
  if (!sheet) throw new Error('That sheet is not in this workbook.');
  const records = [];
  const skipped = [];
  const source = hash16(`${mapping.sheet}\u0000${mapping.amount}`);
  let section = mapping.yearCol ? undefined : mapping.year;
  for (const row of sheet.rawRows) {
    const number = Number(row.rowNumber);
    const cells = Object.fromEntries(row.cells.map((cell) => [cell.key, cell]));
    if (mapping.yearCol) {
      const marker = cells[mapping.yearCol];
      if (marker && !marker.error && yearValue(marker.value)) section = yearValue(marker.value);
      else if (marker?.value && /^\d{4}\s*-\s*\d{2,4}$/.test(marker.value.trim())) section = mapping.year ?? null;
    }
    if (number < (mapping.startRow || 1) || number > (mapping.endRow || Infinity)) continue;
    const amountCell = cells[mapping.amount];
    const desc = mapping.desc ? cells[mapping.desc]?.value?.trim() ?? '' : '';
    if (!amountCell && !desc) continue;
    const skip = (reason) => skipped.push({ row: number, reason });
    if (desc && summaryLabel.test(desc)) { skip('looks like a total'); continue; }
    if (amountCell?.formula && /^sum\(/i.test(amountCell.formula.trim())) { skip('SUM formula'); continue; }
    const raw = amountCell?.error ? '' : amountCell?.value?.trim() ?? '';
    if (!raw) { skip('no amount'); continue; }
    if (!isNumber(raw)) { skip('amount is text'); continue; }
    const cents = Math.round(Number(raw) * 100);
    if (cents < 0) { skip('negative amount'); continue; }
    if (cents > 999999999) { skip('amount too large'); continue; }
    if (mapping.skipZero && cents === 0) { skip('zero amount'); continue; }
    let date = null;
    let month = '';
    const dateValue = mapping.dateCol ? cells[mapping.dateCol]?.value?.trim() : '';
    if (dateValue && !yearValue(dateValue)) {
      if (/^\d+(\.0+)?$/.test(dateValue) && Number(dateValue) > 20000) date = excelDate(Number(dateValue), workbook.date1904);
      else if (months.includes(dateValue.toLowerCase())) month = dateValue[0].toUpperCase() + dateValue.slice(1).toLowerCase();
    }
    const year = date ? Number(date.slice(0, 4)) : section ?? mapping.year;
    if (!year) { skip('year unknown'); continue; }
    const name = (desc || `${mapping.sheet} row ${number}`).slice(0, 120);
    const description = [desc.length > 120 ? desc : '', month && `Month: ${month}`, `From ${mapping.sheet}, row ${number}`]
      .filter(Boolean).join(' · ').slice(0, 1000);
    const importKey = `map:${source}:${number}`;
    if (mapping.type === 'purchase') {
      records.push({
        name, description, source: (mapping.platform || 'Unspecified').slice(0, 80), category: mapping.category || 'Clothing',
        bought_on: date, purchase_year: year, cost: cents, needs_review: true, import_key: importKey
      });
      continue;
    }
    const quantityText = mapping.quantityCol ? cells[mapping.quantityCol]?.value?.trim() : '';
    const knownQuantity = /^\d+(\.0+)?$/.test(quantityText ?? '') && Number(quantityText) >= 1 && Number(quantityText) <= 9999;
    const quantity = knownQuantity ? Number(quantityText) : 1;
    const platform = (mapping.platformCol ? cells[mapping.platformCol]?.value?.trim() : '') || mapping.platform || 'Unspecified';
    records.push({
      name, description, platform: platform.slice(0, 40), category: mapping.category || fallbackCategory,
      sold_on: date, sale_year: year, quantity, mine: null, ...(mapping.quantityCol && !knownQuantity ? { notes: quantityAssumed } : {}),
      gross: mapping.amountKind === 'gross' ? cents : 0, payout: mapping.amountKind === 'gross' ? null : cents,
      fees: 0, shipping: 0, item_cost: 0, other: 0, needs_review: true, import_key: importKey
    });
  }
  const mappedTotal = records.reduce((sum, record) => sum + (record.cost ?? record.payout ?? record.gross), 0);
  return { records, skipped, mappedTotal };
}
