import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { archiveFile, archivePayload, inspectWorkbook } from '../src/workbook.js';

test('reads an XLSX ZIP with shared strings and cached prices, without importing unsupported sheets', async () => {
  globalThis.DOMParser = DOMParser;
  const headers = ['place', 'price', 'number of items', 'mine', 'clothing?'];
  const xml = {
    'xl/workbook.xml': `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <sheets><sheet name="2026" r:id="rId1"/><sheet name="Clothing Purchases" r:id="rId2"/></sheets>
    </workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>
      <Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Target="worksheets/sheet2.xml"/>
    </Relationships>`,
    'xl/sharedStrings.xml': `<sst>${[...headers, 'Depop'].map((value) => `<si><t>${value}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="7"><c r="J7"><f>102-2</f><v>100</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
      <row r="1">${headers.map((_, i) => `<c r="${'ABCDE'[i]}1" t="s"><v>${i}</v></c>`).join('')}</row>
      <row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2"><f>10+15</f><v>25</v></c>
      <c r="C2"><v>2</v></c><c r="D2" t="inlineStr"><is><t>yes</t></is></c>
      <c r="E2" t="inlineStr"><is><t>yes</t></is></c></row>
      <row r="3"><c r="J3"><v>150</v></c></row>
    </sheetData></worksheet>`
  };
  const bytes = zipSync(Object.fromEntries(Object.entries(xml).map(([name, content]) => [name, strToU8(content)])));
  const file = new File([bytes], 'Fictional.xlsx');
  const result = await inspectWorkbook(file);
  assert.deepEqual(result.skipped, ['Clothing Purchases']);
  assert.equal(result.invalid, 0);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].gross, 2500);
  assert.equal(result.records[0].category, 'Clothing');
  assert.deepEqual(result.sheets[1].rawRows, [{ rowNumber: '7', cells: [{ key: 'J', value: '100', formula: '102-2', error: false }] }]);
  const archived = await archivePayload(file);
  assert.deepEqual(new Uint8Array(await archiveFile(archived).arrayBuffer()), bytes);
});
