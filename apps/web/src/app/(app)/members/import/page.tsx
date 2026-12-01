'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState, type ChangeEvent } from 'react';
import {
  IMPORT_FIELDS,
  guessColumns,
  parseCsv,
  toCsv,
  type ImportField,
  type MemberImportResult,
  type PlanDto,
} from '@fitflow/shared';
import { Button, Card, CardContent, CardHeader, CardTitle, Select } from '@fitflow/ui';
import { ApiError, api, apiJson } from '@/lib/api-client';
import {
  fieldLabel,
  parts,
  planChoiceFor,
  planKey,
  prepare,
  type Ready,
  type Sheet,
} from '@/lib/member-import';
import { readXlsx } from '@/lib/xlsx';

interface Outcome {
  created: number;
  skipped: number;
  error: string[] | null;
}

async function readSheet(file: File): Promise<Sheet> {
  if (!/\.(xlsx|csv|txt)$/i.test(file.name)) {
    throw new Error(
      'Choose an Excel (.xlsx) or CSV file. An old .xls file: open it in Excel and save it as .xlsx.',
    );
  }
  const table = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseCsv(await file.text());
  // Exports often start with a title line: the header is the first row with two or more cells.
  const at = table.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
  if (at < 0) throw new Error('The file has no columns');
  return { name: file.name, header: table[at]!, data: table.slice(at + 1), firstRow: at + 2 };
}

export default function ImportMembersPage() {
  const queryClient = useQueryClient();
  const [sheet, setSheet] = useState<Sheet>();
  const [columns, setColumns] = useState<(ImportField | null)[]>([]);
  const [planChoice, setPlanChoice] = useState<Record<string, string>>({});
  const [readError, setReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>();

  const { data: allPlans } = useQuery({
    queryKey: ['plans', { includeInactive: true }],
    queryFn: () => api<PlanDto[]>('/plans?includeInactive=true'),
  });
  const plans = useMemo(() => (allPlans ?? []).filter((p) => p.kind === 'MEMBERSHIP'), [allPlans]);

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so picking the same (fixed) file again reads it again
    setSheet(undefined);
    setOutcome(undefined);
    setReadError(null);
    setPlanChoice({});
    if (!file) return;
    try {
      const read = await readSheet(file);
      setColumns(guessColumns(read.header));
      setSheet(read);
    } catch (err) {
      setReadError(err instanceof Error ? err.message : 'Could not read the file');
    }
  };

  // One column per field: picking a field for a column takes it off any other column.
  const setColumn = (i: number, field: ImportField | null) =>
    setColumns((cs) => cs.map((c, j) => (j === i ? field : field && c === field ? null : c)));

  const planColumn = columns.indexOf('planName');
  const planNames = useMemo(() => {
    const found = new Map<string, { name: string; count: number }>();
    if (!sheet || planColumn < 0) return [];
    for (const cells of sheet.data) {
      const name = (cells[planColumn] ?? '').trim();
      const seen = name && found.get(planKey(name));
      if (seen) seen.count++;
      else if (name) found.set(planKey(name), { name, count: 1 });
    }
    return [...found.values()].sort((a, b) => b.count - a.count);
  }, [sheet, planColumn]);

  const missing = !columns.includes('phone')
    ? 'mobile numbers'
    : !columns.includes('fullName') && !columns.includes('firstName')
      ? 'names'
      : null;
  // Every plan name needs a choice: a silent "don't bring" would import members without
  // their memberships, and a second import skips them as existing members.
  const undecided = planNames.filter((p) => !planChoiceFor(p.name, planChoice, plans));
  const prepared = useMemo(
    () =>
      sheet && !missing
        ? prepare(sheet, columns, (name) =>
            plans.find((p) => p.id === planChoiceFor(name, planChoice, plans)),
          )
        : undefined,
    [sheet, columns, missing, plans, planChoice],
  );

  const run = async () => {
    if (!prepared) return;
    setBusy(true);
    setOutcome(undefined);
    setSent(0);
    const result: Outcome = { created: 0, skipped: 0, error: null };
    let batch: Ready[] = [];
    try {
      for (const part of parts(prepared.ready)) {
        batch = part;
        setSent((n) => n + part.length);
        const res = await api<MemberImportResult>(
          '/members/import',
          apiJson('POST', { rows: batch.map((r) => r.body) }),
        );
        result.created += res.created;
        result.skipped += res.skipped.length;
      }
    } catch (err) {
      const where = (path: string) => {
        const [, index, ...field] = path.split('.');
        const row = batch[Number(index)];
        return row ? `Row ${row.fileRow}${field.length ? ` (${fieldLabel(field)})` : ''}` : path;
      };
      result.error = [
        err instanceof Error ? err.message : 'Import failed',
        ...(err instanceof ApiError ? err.issues.map((x) => `${where(x.path)}: ${x.message}`) : []),
      ];
    } finally {
      setOutcome(result);
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: ['members'] });
    }
  };

  const downloadProblems = () => {
    if (!sheet || !prepared) return;
    const width = sheet.header.length;
    const csv = toCsv([
      [...sheet.header, 'Problem'],
      ...prepared.problems.map((p) => [
        ...Array.from({ length: width }, (_, i) => p.cells[i] ?? ''),
        p.problem,
      ]),
    ]);
    const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sheet.name.replace(/\.\w+$/, '')}-to-fix.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const withMembership = prepared?.ready.filter((r) => r.body.membership).length ?? 0;
  const total = prepared?.ready.length ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/members" className="text-sm text-fg-muted hover:underline">
          ← Members
        </Link>
        <h1 className="text-2xl font-semibold">Import members</h1>
        <p className="text-sm text-fg-muted">
          Moving from another gym software? Export your member list from it (usually an Excel or CSV
          download on its members list) and choose that file here. Current memberships come over
          with their dates, so members can check in from day one.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>1. Choose the file</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <input
            type="file"
            accept=".xlsx,.csv,text/csv"
            aria-label="Member list (Excel or CSV)"
            onChange={choose}
          />
          {readError && <p className="text-sm text-danger">{readError}</p>}
          {sheet && (
            <p className="text-sm">
              <strong>{sheet.name}</strong>: {sheet.data.length} rows. Check what each column is;
              FitFlow guessed from the headings.
            </p>
          )}
        </CardContent>
      </Card>

      {sheet && (
        <Card>
          <CardHeader>
            <CardTitle>2. Match the columns</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-fg-muted">
                  <th className="py-1 pr-3 font-normal">Column in your file</th>
                  <th className="py-1 pr-3 font-normal">Example</th>
                  <th className="py-1 font-normal">Import as</th>
                </tr>
              </thead>
              <tbody>
                {sheet.header.map((h, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="py-1.5 pr-3 font-medium">{h || `Column ${i + 1}`}</td>
                    <td className="max-w-48 truncate py-1.5 pr-3 text-fg-muted">
                      {sheet.data.find((r) => r[i]?.trim())?.[i]}
                    </td>
                    <td className="py-1.5">
                      <Select
                        aria-label={`Import "${h || `Column ${i + 1}`}" as`}
                        value={columns[i] ?? ''}
                        onChange={(e) =>
                          setColumn(i, (e.target.value || null) as ImportField | null)
                        }
                      >
                        <option value="">Don&apos;t import</option>
                        {Object.entries(IMPORT_FIELDS).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {sheet && planNames.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>3. Match the plans</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              Each member&apos;s membership comes over with its dates and no invoice (your old
              software billed it). If a row has only one date, the plan&apos;s length gives the
              other. Missing a plan?{' '}
              <Link href="/plans/new" target="_blank" className="text-primary hover:underline">
                Add it
              </Link>{' '}
              in a new tab; it shows up here when you come back.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-fg-muted">
                    <th className="py-1 pr-3 font-normal">Plan in your file</th>
                    <th className="py-1 font-normal">FitFlow plan</th>
                  </tr>
                </thead>
                <tbody>
                  {planNames.map(({ name, count }) => (
                    <tr key={planKey(name)} className="border-t border-border">
                      <td className="py-1.5 pr-3">
                        <span className="font-medium">{name}</span>{' '}
                        <span className="text-fg-muted">({count})</span>
                      </td>
                      <td className="py-1.5">
                        <Select
                          aria-label={`FitFlow plan for "${name}"`}
                          value={planChoiceFor(name, planChoice, plans) ?? ''}
                          onChange={(e) =>
                            setPlanChoice((c) => ({ ...c, [planKey(name)]: e.target.value }))
                          }
                        >
                          <option value="" disabled>
                            Choose…
                          </option>
                          <option value="none">Don&apos;t bring the membership</option>
                          {plans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.durationDays} days){p.isActive ? '' : ' · inactive'}
                            </option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {sheet && (
        <Card>
          <CardHeader>
            <CardTitle>{planNames.length > 0 ? '4' : '3'}. Check and import</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {missing || !prepared ? (
              <p className="text-sm text-warning">Pick the column with the {missing}.</p>
            ) : (
              <>
                <p className="text-sm">
                  <strong>{total}</strong> members ready ({withMembership} with a membership).
                  {prepared.problems.length > 0 && (
                    <>
                      {' '}
                      <strong className="text-danger">{prepared.problems.length}</strong> rows need
                      fixing.
                    </>
                  )}
                </p>
                {prepared.problems.length > 0 && (
                  <>
                    <ul className="max-h-60 overflow-y-auto rounded-md border border-border text-sm">
                      {prepared.problems.slice(0, 100).map((p) => (
                        <li
                          key={p.fileRow}
                          className="border-b border-border px-3 py-1.5 last:border-0"
                        >
                          <span className="font-medium">Row {p.fileRow}</span>: {p.problem}
                        </li>
                      ))}
                    </ul>
                    {prepared.problems.length > 100 && (
                      <p className="text-xs text-fg-muted">
                        …and {prepared.problems.length - 100} more in the download.
                      </p>
                    )}
                    <div>
                      <Button variant="secondary" size="sm" onClick={downloadProblems}>
                        Download the rows to fix (CSV)
                      </Button>
                    </div>
                    <p className="text-xs text-fg-muted">
                      Import the ready members now, fix the downloaded rows in Excel, then import
                      that file the same way.
                    </p>
                  </>
                )}
                <p className="text-xs text-fg-muted">
                  Members already in FitFlow (same mobile) are skipped, so importing a file again
                  never adds anyone twice. It doesn&apos;t add memberships to them later, so match
                  every plan before importing.
                </p>
                {undecided.length > 0 && (
                  <p className="text-sm text-warning">
                    Choose a FitFlow plan, or &quot;Don&apos;t bring the membership&quot;, for:{' '}
                    {undecided
                      .slice(0, 5)
                      .map((p) => p.name)
                      .join(', ')}
                    {undecided.length > 5 && ` and ${undecided.length - 5} more`}.
                  </p>
                )}
                <div>
                  <Button disabled={!total || busy || undecided.length > 0} onClick={run}>
                    {busy ? `Importing ${sent} of ${total}…` : `Import ${total} members`}
                  </Button>
                </div>
                {outcome && (
                  <div role="status" className="flex flex-col gap-1 text-sm">
                    <p className={outcome.error ? 'text-danger' : 'text-success'}>
                      Imported {outcome.created} members.
                      {outcome.skipped > 0 &&
                        ` ${outcome.skipped} were already members and were left as they are.`}
                    </p>
                    {outcome.error && (
                      <>
                        <p className="text-danger">
                          Stopped: {outcome.error[0]} Fix it and import the file again; members
                          already imported are skipped.
                        </p>
                        <ul className="max-h-60 overflow-y-auto">
                          {outcome.error.slice(1).map((e, n) => (
                            <li key={n}>{e}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
