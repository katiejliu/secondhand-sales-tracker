// Only derive fields from clearly identified legacy artwork imports.
const sourcePattern = /^(?:Month: [A-Za-z]+ · )?From (Paintings|Ornament Sales|Lew Wilson), row (\d+)(?: · Amount was (?:0 in the spreadsheet|blank in the spreadsheet; enter it when known)| · Listed under the "\d{4}-\d{2,4}" heading in row \d+ \(sold sometime in \d{4}[–-]\d{4}\))?$/;
const sizePattern = /\b(\d{1,2}(?:\.\d+)?\s*[x×]\s*\d{1,2}(?:\.\d+)?)\b/gi;
const paintingSubject = /^(?:\d+\s+)?\d{1,2}(?:\.\d+)?\s*[x×]\s*\d{1,2}(?:\.\d+)?\s+(?:house|houses|children|portrait|pet|pets|dog|dogs|boat|horse|landscape|food truck|watercolor|acrylic)\b/i;

export const artMappingGuardFields = ['ledger', 'platform', 'name', 'description', 'notes', 'art_item', 'art_size', 'customer', 'sold_on', 'sale_year', 'sale_year_end', 'import_key'];

export function conditionalArtUpdate(client, owner, expected, patch) {
  let query = client.from('sales').update(patch).eq('id', expected.id).eq('owner_id', owner);
  for (const key of artMappingGuardFields) {
    query = expected[key] === null ? query.is(key, null) : query.eq(key, expected[key]);
  }
  return query.select('id');
}

export function proposeArtMapping(row) {
  if (row.ledger !== 'art' || !row.description) return null;
  const source = sourcePattern.exec(row.description);
  if (!source) return null;
  const [, sheet] = source;
  const expectedPlatform = { Paintings: 'Paintings', 'Ornament Sales': 'Ornament orders', 'Lew Wilson': 'Lew Wilson' }[sheet];
  if (row.platform !== expectedPlatform) return null;
  const name = row.name?.trim();
  if (!name) return null;
  const placeholderMatch = new RegExp(`^${sheet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} row (\\d+)$`, 'i').exec(name);
  if (placeholderMatch && placeholderMatch[1] !== source[2]) return null;
  const placeholder = Boolean(placeholderMatch);
  const legacyText = placeholder && sheet === 'Paintings'
    ? /^Column B \(item or customer unclear\): ([^·]+?)(?: · |$)/.exec(row.notes ?? '')?.[1].trim()
    : '';
  const itemText = legacyText || (placeholder ? '' : name);
  const patch = {};
  const mentionsOrnament = /\bornaments?\b/i.test(itemText);
  const mentionsPainting = /\bpaintings?\b/i.test(itemText);
  if (!row.art_item && itemText && !(mentionsPainting && mentionsOrnament)) {
    if (sheet === 'Ornament Sales' && !mentionsPainting || mentionsOrnament) patch.art_item = 'Ornament';
    else if (mentionsPainting || (sheet === 'Paintings' && paintingSubject.test(itemText))) patch.art_item = 'Painting';
  }
  if (!row.art_size && sheet === 'Paintings' && itemText) {
    const sizes = [...itemText.matchAll(sizePattern)];
    if (sizes.length === 1 && paintingSubject.test(itemText)) patch.art_size = sizes[0][1].replace(/\s*[x×]\s*/i, 'x');
  }
  if (itemText && !/^(?:painting|ornament)$/i.test(itemText)) {
    const description = `${itemText} · ${row.description}`;
    if (description.length <= 1000) patch.description = description;
  }
  if (!Object.keys(patch).length) return null;
  return { expected: Object.fromEntries(['id', ...artMappingGuardFields].map((key) => [key, row[key] ?? null])), patch };
}

export function planArtMapping(rows) {
  const artwork = rows.filter((row) => row.ledger === 'art');
  const proposals = artwork.map(proposeArtMapping).filter(Boolean);
  const untyped = artwork.filter((row) => !row.art_item && !proposals.some((entry) => entry.expected.id === row.id && entry.patch.art_item)).length;
  return { proposals, untyped };
}

export function planArtCustomers(rows) {
  const person = String.raw`([\p{Lu}][\p{L}'’-]*(?:\s+[\p{Lu}][\p{L}'’-]*)?)`;
  const source = new RegExp(String.raw`(?:^| · )Sold via: (?:${person} - FB Marketplace|FB Marketplace - ${person})(?: · |$)`, 'u');
  const proposals = [];
  let existing = 0;
  for (const row of rows) {
    if (row.ledger !== 'art') continue;
    const match = source.exec(row.notes ?? '');
    if (!match) continue;
    if (row.customer != null && row.customer !== '') {
      existing++;
      continue;
    }
    proposals.push({
      expected: Object.fromEntries(['id', ...artMappingGuardFields].map((key) => [key, row[key] ?? null])),
      patch: { customer: match[1] || match[2] }
    });
  }
  return { proposals, existing };
}

export function planArtMonthDates(rows) {
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const platforms = { Paintings: 'Paintings', 'Ornament Sales': 'Ornament orders', 'Lew Wilson': 'Lew Wilson' };
  const proposals = [];
  const skipped = { noMonth: 0, dated: 0, range: 0, unclear: 0 };
  for (const row of rows) {
    if (row.ledger !== 'art') continue;
    const description = row.description ?? '';
    const tokens = [...description.matchAll(/(?:^| · )Month: ([^·]+?)(?= · |$)/gi)];
    if (!tokens.length) { skipped.noMonth++; continue; }
    if (row.sold_on != null) { skipped.dated++; continue; }
    if (row.sale_year_end != null) { skipped.range++; continue; }
    const provenance = /(?:^| · )Month: ([A-Za-z]+) · From (Paintings|Ornament Sales|Lew Wilson), row (\d+)(?: · |$)/.exec(description);
    const month = provenance ? months.indexOf(provenance[1].toLowerCase()) : -1;
    if (tokens.length !== 1 || !provenance || month < 0 || row.platform !== platforms[provenance[2]] ||
        !Number.isInteger(row.sale_year) || row.sale_year < 1900 || row.sale_year > 9999) {
      skipped.unclear++;
      continue;
    }
    proposals.push({
      expected: Object.fromEntries(['id', ...artMappingGuardFields].map((key) => [key, row[key] ?? null])),
      patch: { sold_on: `${row.sale_year}-${String(month + 1).padStart(2, '0')}-01` }
    });
  }
  return { proposals, skipped };
}
