import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readXlsx } from './xlsx';

/** A minimal zip (deflated entries, no CRC: the reader doesn't check it). */
async function zip(files: Record<string, string>): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = new TextEncoder().encode(name);
    const data = new Uint8Array(
      await new Response(
        new Blob([content]).stream().pipeThrough(new CompressionStream('deflate-raw')),
      ).arrayBuffer(),
    );
    const local = new Uint8Array(30 + nameBytes.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(8, 8, true);
    l.setUint32(18, data.length, true);
    l.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    const entry = new Uint8Array(46 + nameBytes.length);
    const c = new DataView(entry.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(10, 8, true);
    c.setUint32(20, data.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    entry.set(nameBytes, 46);
    parts.push(local, data);
    central.push(entry);
    offset += local.length + data.length;
  }
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(10, central.length, true);
  e.setUint32(
    12,
    central.reduce((n, c) => n + c.length, 0),
    true,
  );
  e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end]);
}

test('reads the first sheet of an .xlsx, like a CSV', async () => {
  const file = await zip({
    'xl/workbook.xml':
      '<workbook xmlns:r="x"><sheets><sheet name="Members" sheetId="1" r:id="rId3"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Target="styles.xml" Id="rId1"/><Relationship Target="worksheets/members.xml" Id="rId3"/></Relationships>',
    'xl/sharedStrings.xml':
      '<sst><si><t>Name</t></si><si><t>Mobile</t></si><si><r><t>Aarav </t></r><r><t>Sharma &amp; Co</t></r></si><si><t>राहुल</t></si></sst>',
    'xl/worksheets/members.xml': [
      '<worksheet><sheetData>',
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Expiry</t></is></c></row>',
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>9876543210</v></c><c r="D2" s="3"><v>45657</v></c></row>',
      '<row r="3" s="2" customFormat="1"/>',
      '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>9.12345678E+9</v></c><c r="C4" t="b"><v>1</v></c></row>',
      '<row r="1048576" s="2"/>',
      '</sheetData></worksheet>',
    ].join(''),
  });
  assert.deepEqual(await readXlsx(file), [
    ['Name', 'Mobile', '', 'Expiry'],
    ['Aarav Sharma & Co', '9876543210', '', '45657'],
    [],
    ['राहुल', '9123456780', 'TRUE'],
  ]);
});

test('reads files whose tags carry a namespace prefix (.NET Open XML SDK)', async () => {
  const file = await zip({
    'xl/workbook.xml':
      '<x:workbook xmlns:x="m" xmlns:r="r"><x:sheets><x:sheet name="S" sheetId="1" r:id="R1"/></x:sheets></x:workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="R1" Target="/xl/worksheets/s.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<x:sst><x:si><x:t>Mobile</x:t></x:si></x:sst>',
    'xl/worksheets/s.xml':
      '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>Name</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>',
  });
  assert.deepEqual(await readXlsx(file), [['Mobile', 'Name']]);
});

test('refuses a file that is not an .xlsx', async () => {
  await assert.rejects(readXlsx(new Blob(['Name,Mobile\nA,1'])), /not an Excel/);
});
