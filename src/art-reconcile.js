// Only derive fields from clearly identified legacy artwork imports.
const sourcePattern = /^(?:Month: [A-Za-z]+ · )?From (Paintings|Ornament Sales|Lew Wilson), row (\d+)(?: · Amount was (?:0 in the spreadsheet|blank in the spreadsheet; enter it when known))?$/;
const sizePattern = /\b(\d{1,2}(?:\.\d+)?\s*[x×]\s*\d{1,2}(?:\.\d+)?)\b/gi;
const paintingSubject = /^(?:\d+\s+)?\d{1,2}(?:\.\d+)?\s*[x×]\s*\d{1,2}(?:\.\d+)?\s+(?:house|houses|children|portrait|pet|pets|dog|dogs|boat|horse|landscape|food truck|watercolor|acrylic)\b/i;

export const artMappingGuardFields = ['ledger', 'platform', 'name', 'description', 'notes', 'art_item', 'art_size'];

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
  const placeholder = new RegExp(`^${sheet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} row \\d+$`, 'i').test(name);
  const patch = {};
  const mentionsOrnament = /\bornaments?\b/i.test(name);
  const mentionsPainting = /\bpaintings?\b/i.test(name);
  if (!row.art_item && !placeholder && !(mentionsPainting && mentionsOrnament)) {
    if (sheet === 'Ornament Sales' && !mentionsPainting || mentionsOrnament) patch.art_item = 'Ornament';
    else if (mentionsPainting || (sheet === 'Paintings' && paintingSubject.test(name))) patch.art_item = 'Painting';
  }
  if (!row.art_size && sheet === 'Paintings') {
    const sizes = [...name.matchAll(sizePattern)];
    if (sizes.length === 1 && paintingSubject.test(name)) patch.art_size = sizes[0][1].replace(/\s*[x×]\s*/i, 'x');
  }
  if (!placeholder && !/^(?:painting|ornament)$/i.test(name)) {
    const description = `${name} · ${row.description}`;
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
