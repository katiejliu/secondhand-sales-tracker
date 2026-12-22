import { strFromU8, unzipSync } from 'fflate';
import { fallbackCategory, normalizePlatform, quantityAssumed } from './sales.js';

const supported = new Set(['2025', '2026']);
const headers = ['place', 'price', 'number of items', 'mine', 'clothing?'];
const elements = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const column = (cell) => cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
const text = (node) => elements(node, 't').map((part) => part.textContent).join('');
const marker = (value) => ({ yes: true, no: false })[value?.trim().toLowerCase()];

export function mapWorkbookRows(rows, sheet) {
  const [header, ...data] = rows;
  if (!header || !headers.every((name, index) => header[String.fromCharCode(65 + index)]?.trim().toLowerCase() === name)) {
    throw new Error(`Sheet ${sheet} does not match the supported header layout.`);
  }
  const records = [];
  let invalid = 0;
  for (const row of data) {
    if (!'ABCDE'.split('').some((key) => row[key]?.trim())) continue;
    const platform = row.A?.trim() ? normalizePlatform(row.A) : undefined;
    const gross = Number(row.B) * 100;
    const quantity = row.C?.trim() ? Number(row.C) : 1;
    const assumed = !row.C?.trim();
    const mine = marker(row.D);
    const clothing = marker(row.E);
    if (!platform || platform.length > 40 || !row.B?.trim() || !Number.isSafeInteger(Math.round(gross)) ||
        gross < 0 || gross > 999999999 || Math.abs(gross - Math.round(gross)) > 1e-5 ||
        (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) ||
        typeof mine !== 'boolean' || typeof clothing !== 'boolean' || !/^[1-9]\d{0,5}$/.test(row.rowNumber)) {
      invalid++;
      continue;
    }
    records.push({
      name: `Imported sale · ${sheet} row ${row.rowNumber}`, platform,
      category: clothing ? 'Clothing' : fallbackCategory,
      sourceDescription: row.F?.trim() || null,
      sold_on: null, sale_year: Number(sheet), quantity, mine, ...(assumed ? { notes: quantityAssumed } : {}), gross: Math.round(gross),
      fees: 0, shipping: 0, item_cost: 0, other: 0, import_key: `${sheet}:${row.rowNumber}`
    });
  }
  return { records, invalid };
}

export async function inspectWorkbook(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose an .xlsx workbook smaller than 5 MB.');
  }
  let budget = 20 * 1024 * 1024;
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: ({ name, originalSize }) => {
      if (!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(name)) {
        return false;
      }
      if (originalSize > budget) throw new Error('The workbook contains too much worksheet data.');
      budget -= originalSize;
      return true;
    }
  });
  const xml = (path) => {
    if (!files[path]) throw new Error(`Workbook section ${path} is missing.`);
    const source = strFromU8(files[path]);
    if (/<!DOCTYPE/i.test(source)) throw new Error('Unsupported workbook XML.');
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (elements(doc, 'parsererror').length) throw new Error(`Workbook section ${path} could not be read.`);
    return doc;
  };
  const workbook = xml('xl/workbook.xml');
  const relations = new Map(elements(xml('xl/_rels/workbook.xml.rels'), 'Relationship')
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const shared = files['xl/sharedStrings.xml'] ? elements(xml('xl/sharedStrings.xml'), 'si').map(text) : [];
  const date1904 = ['1', 'true'].includes(elements(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const result = { kind: 'xlsx', date1904, records: [], invalid: 0, skipped: [], importedSheets: [], sheets: [] };
  for (const sheet of elements(workbook, 'sheet')) {
    const name = sheet.getAttribute('name');
    const target = relations.get(sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    if (!target || !/^(?:\/xl\/|xl\/)?worksheets\/sheet\d+\.xml$/.test(target)) {
      result.skipped.push(name);
      continue;
    }
    const path = target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target}`;
    if (!files[path]) {
      result.skipped.push(name);
      continue;
    }
    const rawRows = elements(xml(path), 'row').map((row) => ({
      rowNumber: row.getAttribute('r'),
      cells: elements(row, 'c').flatMap((cell) => {
        const key = column(cell);
        const type = cell.getAttribute('t');
        const raw = elements(cell, 'v')[0]?.textContent;
        const formula = elements(cell, 'f')[0]?.textContent;
        const value = type === 'inlineStr' ? text(cell) : type === 's' ? shared[Number(raw)] : raw;
        return key && (value !== undefined || formula) ? [{ key, value, formula, error: type === 'e' }] : [];
      })
    })).filter((row) => row.cells.length > 0);
    result.sheets.push({ name, rawRows });
    if (supported.has(name)) {
      const rows = rawRows.map(({ rowNumber, cells }) => ({
        rowNumber, ...Object.fromEntries(cells.filter(({ key, error, formula }) => /^[A-F]$/.test(key) && !error && (key !== 'F' || !formula))
          .map(({ key, value }) => [key, value]))
      }));
      try {
        const mapped = mapWorkbookRows(rows, name);
        result.records.push(...mapped.records);
        result.invalid += mapped.invalid;
        result.importedSheets.push(name);
        continue;
      } catch (error) {
        result.sheets.at(-1).skipReason = error.message;
      }
    }
    result.skipped.push(name);
  }
  if (result.records.length > 500) throw new Error('This importer supports up to 500 valid sales at a time.');
  return result;
}

export async function fingerprint(buffer) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function archivePayload(file) {
  const buffer = new Uint8Array(await file.arrayBuffer());
  const checksum = await fingerprint(buffer);
  let binary = '';
  for (let i = 0; i < buffer.length; i += 8192) binary += String.fromCharCode(...buffer.subarray(i, i + 8192));
  return { filename: file.name, contents: btoa(binary), checksum };
}

export function archiveFile({ filename, contents }) {
  return new File([Uint8Array.from(atob(contents), (char) => char.charCodeAt(0))],
    filename, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
