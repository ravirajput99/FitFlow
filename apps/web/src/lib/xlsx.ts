/**
 * Reads the first sheet of an Excel .xlsx file into rows of text cells (like parseCsv), so
 * gyms can upload what their old software exports without "Save as CSV". An .xlsx is a zip
 * of XML files; the browser unzips it (DecompressionStream), so no spreadsheet library is
 * needed. Date cells come through as Excel day numbers: sheetDate() in shared converts them.
 * Not handled: the old binary .xls format and zip64 files (over 4 GB).
 */
export async function readXlsx(file: Blob): Promise<string[][]> {
  const zip = new Uint8Array(await file.arrayBuffer());
  const entries = zipEntries(zip);
  const read = async (name: string) => {
    const entry = entries.get(name);
    // Some writers (.NET's Open XML SDK) prefix every tag, <x:row>: drop the prefixes.
    return entry ? (await unzip(zip, entry)).replace(/<(\/?)[A-Za-z][\w.-]*:/g, '<$1') : null;
  };
  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('This is not an Excel (.xlsx) file');
  const strings = sharedStrings((await read('xl/sharedStrings.xml')) ?? '');
  const sheet = await read(
    firstSheetPath(workbook, (await read('xl/_rels/workbook.xml.rels')) ?? ''),
  );
  if (!sheet) throw new Error('The Excel file has no sheet');
  return sheetRows(sheet, strings);
}

interface ZipEntry {
  method: number;
  size: number;
  offset: number;
}

/** File name -> where its data is, from the zip's central directory at the end of the file. */
function zipEntries(zip: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22; // the end record is 22 bytes plus a comment of up to 64 KB
  const stop = Math.max(0, end - 0xffff);
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) throw new Error('This is not an Excel (.xlsx) file');
  const entries = new Map<string, ZipEntry>();
  let p = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('The Excel file is damaged');
    const nameLength = view.getUint16(p + 28, true);
    entries.set(new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLength)), {
      method: view.getUint16(p + 10, true),
      size: view.getUint32(p + 20, true),
      offset: view.getUint32(p + 42, true),
    });
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return entries;
}

async function unzip(zip: Uint8Array, { method, size, offset }: ZipEntry): Promise<string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  const data = zip.slice(start, start + size);
  if (method === 0) return new TextDecoder().decode(data);
  if (method !== 8) throw new Error('The Excel file uses an unknown compression');
  return new Response(
    new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
  ).text();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function xmlText(xml: string): string {
  return xml.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(
          e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)),
        )
      : (ENTITIES[e] ?? whole),
  );
}

/** The text of a string item or inline cell: rich text splits it over several <t>. */
function joinedText(xml: string): string {
  return [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
    .map((m) => xmlText(m[1]!))
    .join('');
}

function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) =>
    joinedText(m[1] ?? ''),
  );
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

function firstSheetPath(workbook: string, rels: string): string {
  const sheet = /<sheet\b[^>]*>/.exec(workbook)?.[0];
  const id = sheet && attr(sheet, 'r:id');
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].find((m) => attr(m[0], 'Id') === id);
  const target = rel && attr(rel[0], 'Target');
  if (!target) return 'xl/worksheets/sheet1.xml';
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

/** "AB" -> 27 (zero-based column). */
const columnIndex = (letters: string) =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function sheetRows(xml: string, strings: string[]): string[][] {
  const rows: string[][] = [];
  for (const [, rowAttrs = '', body = ''] of xml.matchAll(
    /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g,
  )) {
    const row: string[] = [];
    for (const [, cellAttrs = '', inner = ''] of body.matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const ref = /^[A-Z]+/.exec(attr(cellAttrs, 'r') ?? '')?.[0];
      const type = attr(cellAttrs, 't');
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '';
      row[ref ? columnIndex(ref) : row.length] =
        type === 's'
          ? (strings[Number(v)] ?? '')
          : type === 'inlineStr'
            ? joinedText(inner)
            : type === 'b'
              ? v === '1'
                ? 'TRUE'
                : 'FALSE'
              : // A mobile stored as 9.876543210E+9 must come back as 9876543210.
                /^-?[\d.]+E[+-]?\d+$/i.test(v)
                ? String(Number(v))
                : xmlText(v);
    }
    if (!row.length) continue; // a formatted but empty row, possibly at row 1,048,576
    // Keep Excel's row numbers (blank rows are left out of the file), so problems can name them.
    const number = Number(attr(rowAttrs, 'r'));
    rows[number > 0 ? number - 1 : rows.length] = Array.from(row, (c) => c ?? '');
  }
  return Array.from(rows, (r) => r ?? []);
}
