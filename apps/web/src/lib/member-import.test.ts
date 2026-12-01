import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlanDto } from '@fitflow/shared';
import { parts, prepare, type Ready } from './member-import';

const monthly = { id: 'p1', name: 'Monthly', durationDays: 30 } as PlanDto;

test('one membership date is enough; blank rows and repeated mobiles are handled', () => {
  const { ready, problems } = prepare(
    {
      name: 'export.csv',
      header: ['Name', 'Mobile', 'Plan', 'Start', 'End'],
      firstRow: 2,
      data: [
        ['Asha Rao', '9811000001', 'Monthly', '', '20/12/2026'],
        ['', '', '', '', ''],
        ['Ravi', '9811000002', 'monthly', '21/11/2026', ''],
        ['Ravi Again', '98110 00002', '', '', ''],
        ['Mohan', '9811000003', 'Monthly', '', ''],
        ['Neha', '9811000004', '', '', ''],
      ],
    },
    ['fullName', 'phone', 'planName', 'startDate', 'endDate'],
    (name) => (name.toLowerCase() === 'monthly' ? monthly : undefined),
  );
  // A 30-day plan ending 20 Dec starts 21 Nov: both days count.
  const both = { planId: 'p1', startDate: '2026-11-21', endDate: '2026-12-20' };
  assert.deepEqual(
    ready.map((r) => [r.fileRow, r.body.membership]),
    [
      [2, both],
      [4, both],
      [7, undefined],
    ],
  );
  assert.deepEqual(
    problems.map((p) => [p.fileRow, p.problem]),
    [
      [5, 'Same mobile as row 4'],
      [6, 'The membership has no start or end date'],
    ],
  );
});

test('requests stay within 500 rows and about 800 KB', () => {
  const rows = (count: number, body: object): Ready[] =>
    Array.from({ length: count }, (_, i) => ({ fileRow: i + 2, body: { ...body } }));
  assert.deepEqual(
    parts(rows(1001, { firstName: 'A' })).map((p) => p.length),
    [500, 500, 1],
  );
  const long = parts(rows(300, { medicalNotes: 'x'.repeat(3000) }));
  assert.ok(long.length > 1);
  assert.equal(long.flat().length, 300);
  for (const part of long) {
    assert.ok(new Blob([JSON.stringify({ rows: part.map((r) => r.body) })]).size < 800_100);
  }
});
