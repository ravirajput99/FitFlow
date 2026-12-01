'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type ChangeEvent } from 'react';
import { membersFromCsv, parseCsv } from '@fitflow/shared';
import { Button, Card, CardContent } from '@fitflow/ui';
import { ApiError, api, apiJson, type ApiIssue } from '@/lib/api-client';

/** "rows.3.phone" -> "Row 5 (phone)": row 1 of the file is the header. */
const where = (path: string) => {
  const [, index, field] = path.split('.');
  return index === undefined ? path : `Row ${Number(index) + 2}${field ? ` (${field})` : ''}`;
};

export default function ImportMembersPage() {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{
    name: string;
    rows: Record<string, unknown>[];
    unknown: string[];
  }>();
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<ApiIssue[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    setIssues([]);
    setMessage(null);
    if (!picked) return setFile(undefined);
    const { rows, unknownColumns } = membersFromCsv(parseCsv(await picked.text()));
    setFile({ name: picked.name, rows, unknown: unknownColumns });
  };

  const importRows = async () => {
    if (!file) return;
    setBusy(true);
    setIssues([]);
    setMessage(null);
    try {
      const res = await api<{ created: number; codes: string[] }>(
        '/members/import',
        apiJson('POST', { rows: file.rows }),
      );
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      setMessage(`Imported ${res.created} members (${res.codes[0]} – ${res.codes.at(-1)}).`);
      setFile(undefined);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Import failed');
      if (err instanceof ApiError) setIssues(err.issues);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/members" className="text-sm text-fg-muted hover:underline">
          ← Members
        </Link>
        <h1 className="text-2xl font-semibold">Import members</h1>
        <p className="text-sm text-fg-muted">
          In Excel, use File → Save as → CSV. Columns: First name, Last name (or one Name column),
          Mobile, Email, Gender, Date of birth (DD/MM/YYYY), Address, Emergency contact name,
          Emergency contact number, Medical notes, Tags (separated by ;). Up to 500 rows; nothing is
          saved unless every row is valid.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={choose} />
          {file && (
            <p className="text-sm">
              <strong>{file.name}</strong>: {file.rows.length} rows.
              {file.unknown.length > 0 && (
                <span className="text-warning"> Ignoring columns: {file.unknown.join(', ')}.</span>
              )}
            </p>
          )}
          <div>
            <Button disabled={!file?.rows.length || busy} onClick={importRows}>
              {busy ? 'Importing…' : 'Import'}
            </Button>
          </div>
          {message && (
            <p
              role="status"
              className={issues.length ? 'text-sm text-danger' : 'text-sm text-success'}
            >
              {message}
            </p>
          )}
          {issues.length > 0 && (
            <ul className="max-h-80 overflow-y-auto rounded-md border border-border text-sm">
              {issues.map((i, n) => (
                <li key={n} className="border-b border-border px-3 py-1.5 last:border-0">
                  <span className="font-medium">{where(i.path)}</span>: {i.message}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
