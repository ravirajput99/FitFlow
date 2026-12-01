import {
  IMPORT_FIELDS,
  addDays,
  importRowsFromSheet,
  isoDateSchema,
  memberImportRowSchema,
  type ImportField,
  type PlanDto,
} from '@fitflow/shared';

/** A member list as read from the file: the header row and the rows under it. */
export interface Sheet {
  name: string;
  header: string[];
  data: string[][];
  /** Spreadsheet row number of data[0]. */
  firstRow: number;
}
export interface Ready {
  fileRow: number;
  body: Record<string, unknown>;
}
export interface Problem {
  fileRow: number;
  cells: string[];
  problem: string;
}

/** ["membership", "startDate"] -> "Membership start date". */
export function fieldLabel(path: readonly PropertyKey[]): string {
  const key = String(path[0] === 'membership' ? path[1] : path[0]);
  return IMPORT_FIELDS[(key === 'planId' ? 'planName' : key) as ImportField] ?? key;
}

export const planKey = (name: string) => name.trim().toLowerCase();

/**
 * What the gym picked for a plan name in the file: a FitFlow plan id, 'none' (don't bring the
 * membership) or undefined while undecided. A plan with the same name is picked by default.
 */
export const planChoiceFor = (name: string, choice: Record<string, string>, plans: PlanDto[]) =>
  choice[planKey(name)] ?? plans.find((p) => planKey(p.name) === planKey(name))?.id;

const text = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

/** Checks every row with the import schema, so only good rows are sent. */
export function prepare(
  sheet: Sheet,
  columns: (ImportField | null)[],
  planOf: (name: string) => PlanDto | undefined,
) {
  const ready: Ready[] = [];
  const problems: Problem[] = [];
  const rowOfPhone = new Map<string, number>();
  const isDate = (d: string) => isoDateSchema.safeParse(d).success;
  importRowsFromSheet(sheet.data, columns).forEach((row, i) => {
    const cells = sheet.data[i]!;
    if (!cells.some((c) => c.trim())) return;
    const fileRow = sheet.firstRow + i;
    const fail = (problem: string) => problems.push({ fileRow, cells, problem });
    const { planName, startDate, endDate, ...member } = row;
    const plan = text(planName) ? planOf(text(planName)) : undefined;
    let membership: object | undefined;
    if (plan) {
      const [start, end] = [text(startDate), text(endDate)];
      if (!start && !end) return fail('The membership has no start or end date');
      // One date is enough: the plan's length gives the other (both days count).
      membership = {
        planId: plan.id,
        startDate: start || (isDate(end) ? addDays(end, 1 - plan.durationDays) : end),
        endDate: end || (isDate(start) ? addDays(start, plan.durationDays - 1) : start),
      };
    }
    const body = { ...member, membership };
    const parsed = memberImportRowSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues.map((x) => `${fieldLabel(x.path)}: ${x.message}`).join('; '));
    }
    const first = rowOfPhone.get(parsed.data.phone);
    if (first) return fail(`Same mobile as row ${first}`);
    rowOfPhone.set(parsed.data.phone, fileRow);
    ready.push({ fileRow, body });
  });
  return { ready, problems };
}

/**
 * Splits the rows into requests: at most 500 rows (the API limit; each request is all or
 * nothing) and about 800 KB, under the 1 MB body limit even when every text field is long.
 */
export function parts(rows: Ready[]): Ready[][] {
  const out: Ready[][] = [[]];
  let bytes = 0;
  for (const row of rows) {
    const size = new Blob([JSON.stringify(row.body)]).size + 1;
    if (out.at(-1)!.length === 500 || bytes + size > 800_000) {
      out.push([]);
      bytes = 0;
    }
    out.at(-1)!.push(row);
    bytes += size;
  }
  return out;
}
