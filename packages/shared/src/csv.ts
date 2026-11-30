/**
 * Small RFC 4180 CSV reader/writer. Excel's "Save as CSV" is how gyms move member lists in
 * and reports out, so this avoids a spreadsheet dependency.
 */

/** Parses CSV text into rows of cells. Handles quotes, "" escapes, CRLF and Excel's BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  const endRow = () => {
    row.push(field);
    field = '';
    if (row.some((cell) => cell.trim() !== '')) rows.push(row); // skip blank lines
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      endRow();
    } else field += c;
  }
  endRow();
  return rows;
}

/** One CSV cell. Cells starting with = + - @ are prefixed with ' so Excel won't run them as formulas. */
function csvCell(value: string | number): string {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Spreadsheet header (any case/spacing) -> member field. "Name" alone is split into first/last. */
const MEMBER_COLUMNS: Record<string, string> = {
  firstname: 'firstName',
  lastname: 'lastName',
  surname: 'lastName',
  name: 'fullName',
  fullname: 'fullName',
  mobile: 'phone',
  mobileno: 'phone',
  mobilenumber: 'phone',
  phone: 'phone',
  phonenumber: 'phone',
  email: 'email',
  gender: 'gender',
  dob: 'dateOfBirth',
  dateofbirth: 'dateOfBirth',
  address: 'address',
  emergencycontactname: 'emergencyContactName',
  emergencycontactnumber: 'emergencyContactPhone',
  emergencycontactphone: 'emergencyContactPhone',
  medicalnotes: 'medicalNotes',
  tags: 'tags',
};

const GENDERS: Record<string, string> = {
  m: 'MALE',
  male: 'MALE',
  f: 'FEMALE',
  female: 'FEMALE',
  o: 'OTHER',
  other: 'OTHER',
};

/** "25/12/1990", "25-12-1990" (Indian Excel) or "1990-12-25" -> "1990-12-25"; else unchanged. */
function isoDate(value: string): string {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : value;
}

/**
 * Turns a parsed member sheet (first row = headers) into objects for the import API, which
 * validates every field. Unknown columns are reported, not guessed.
 */
export function membersFromCsv(table: string[][]): {
  rows: Record<string, unknown>[];
  unknownColumns: string[];
} {
  const [header = [], ...data] = table;
  const keys = header.map((h) => MEMBER_COLUMNS[h.toLowerCase().replace(/[^a-z]/g, '')]);
  const unknownColumns = header.filter((h, i) => h.trim() && !keys[i]);
  const rows = data.map((cells) => {
    const row: Record<string, unknown> = {};
    keys.forEach((key, i) => {
      const value = (cells[i] ?? '').trim();
      if (!key) return;
      if (key === 'fullName') {
        const [first = '', ...rest] = value.split(/\s+/);
        row.firstName = first;
        if (rest.length) row.lastName = rest.join(' ');
      } else if (key === 'gender') row.gender = GENDERS[value.toLowerCase()] ?? value;
      else if (key === 'dateOfBirth') row.dateOfBirth = isoDate(value);
      else if (key === 'tags')
        row.tags = value
          .split(/[;|]/)
          .map((t) => t.trim())
          .filter(Boolean);
      else row[key] = value;
    });
    return row;
  });
  return { rows, unknownColumns };
}
