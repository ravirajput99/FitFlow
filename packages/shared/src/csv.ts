/**
 * Small RFC 4180 CSV reader/writer. Excel's "Save as CSV" is how gyms move member lists in
 * and reports out. Also maps member sheets (often exported from another gym
 * software) to import rows.
 */
import { addDays } from './dates';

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

/** What a spreadsheet column can become. A full name is split into first and last name. */
export const IMPORT_FIELDS = {
  fullName: 'Full name',
  firstName: 'First name',
  lastName: 'Last name',
  phone: 'Mobile',
  email: 'Email',
  gender: 'Gender',
  dateOfBirth: 'Date of birth',
  address: 'Address',
  emergencyContactName: 'Emergency contact name',
  emergencyContactPhone: 'Emergency contact number',
  medicalNotes: 'Medical notes',
  tags: 'Tags (separated by ;)',
  planName: 'Membership plan',
  startDate: 'Membership start date',
  endDate: 'Membership end (expiry) date',
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;

/**
 * Header words seen in gym software exports (letters only, lower case), checked in order.
 * The first rule that matches wins; null means "don't import this column".
 */
const COLUMN_GUESSES: [RegExp, ImportField | null][] = [
  [
    /alternat|secondary|landline|trainer|coach|staff|branch|batch|status|amount|fee|price|paid|balance|due/,
    null,
  ],
  [/emergency.*(name|person)/, 'emergencyContactName'],
  [/emergency/, 'emergencyContactPhone'],
  [/mobile|phone|contact|whatsapp|cell(no|number)?$/, 'phone'],
  [/mail(id|address)?$/, 'email'],
  // "Membership No.", "Member ID", "Plan Code": identifiers, not plan names.
  [/(no|number|id|code)$/, null],
  [/gender|sex/, 'gender'],
  [/dob|birth/, 'dateOfBirth'],
  [/address/, 'address'],
  [/medical|health|injur/, 'medicalNotes'],
  [/tags?$/, 'tags'],
  [/expir|enddate|endson|valid(till|upto|to)|renewdate|renewaldate|todate/, 'endDate'],
  [/startdate|fromdate|validfrom|activat|commence/, 'startDate'],
  [/package|plan|membership|scheme|subscription/, 'planName'],
  [/firstname|fname/, 'firstName'],
  [/(last|sur)name|lname/, 'lastName'],
  [/name/, 'fullName'],
];

/** Guesses each column from its header. A field goes to the first column that fits it. */
export function guessColumns(header: string[]): (ImportField | null)[] {
  const taken = new Set<ImportField>();
  return header.map((h) => {
    const key = h.toLowerCase().replace(/[^a-z]/g, '');
    const field = key ? (COLUMN_GUESSES.find(([re]) => re.test(key))?.[1] ?? null) : null;
    if (!field || taken.has(field)) return null;
    taken.add(field);
    return field;
  });
}

const GENDERS: Record<string, string> = {
  m: 'MALE',
  male: 'MALE',
  f: 'FEMALE',
  female: 'FEMALE',
  o: 'OTHER',
  other: 'OTHER',
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isoParts(year: string, month: number | string, day: string): string {
  // Two-digit years: up to 10 years ahead are 20xx (membership ends), the rest 19xx (births).
  const nextDecade = (new Date().getFullYear() % 100) + 10;
  const yy = Number(year);
  const y = year.length === 2 ? yy + (yy <= nextDecade ? 2000 : 1900) : yy;
  return `${y}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * A date the way gym software and Excel export it -> "YYYY-MM-DD", day before month (Indian
 * style): 25/12/2024, 25-12-24, 25.12.2024, 25-Dec-2024, Dec 25, 2024, 2024-12-25, with or
 * without a time. Anything else comes back unchanged, so validation reports it.
 */
export function sheetDate(value: string): string {
  const v = value.trim().replace(/(T|\s+)\d{1,2}:\d{2}.*$/i, '');
  // An .xlsx date cell is a day count from 30 Dec 1899 (five digits for 1927-2173).
  if (/^\d{5}(\.\d+)?$/.test(v)) return addDays('1899-12-30', Math.floor(Number(v)));
  let m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(v);
  if (m) return isoParts(m[1]!, m[2]!, m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v);
  if (m) return isoParts(m[3]!, m[2]!, m[1]!);
  m = /^(\d{1,2})[\s/.-]*([a-z]{3})[a-z]*\.?[\s/.,-]*(\d{2}|\d{4})$/i.exec(v);
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  if (m && month(m[2]!)) return isoParts(m[3]!, month(m[2]!), m[1]!);
  m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(v);
  if (m && month(m[1]!)) return isoParts(m[3]!, month(m[1]!), m[2]!);
  return value;
}

/**
 * Turns spreadsheet rows into import rows, using the field picked for each column (see
 * guessColumns). It only reshapes values; the import schema validates them.
 */
export function importRowsFromSheet(
  data: string[][],
  columns: (ImportField | null)[],
): Record<string, string | string[]>[] {
  return data.map((cells) => {
    const row: Record<string, string | string[]> = {};
    columns.forEach((field, i) => {
      const value = (cells[i] ?? '').trim();
      if (!field) return;
      if (field === 'fullName') {
        const [first = '', ...rest] = value.split(/\s+/);
        row.firstName = first;
        if (rest.length) row.lastName = rest.join(' ');
      } else if (field === 'gender') row.gender = GENDERS[value.toLowerCase()] ?? value;
      else if (field === 'dateOfBirth' || field === 'startDate' || field === 'endDate')
        row[field] = sheetDate(value);
      // "98765 43210 / 91234 56780": keep the first number.
      else if (field === 'phone' || field === 'emergencyContactPhone')
        row[field] = value.split(/[,/;|]/)[0]!.trim();
      else if (field === 'tags')
        row.tags = value
          .split(/[;|]/)
          .map((t) => t.trim())
          .filter(Boolean);
      else row[field] = value;
    });
    return row;
  });
}
