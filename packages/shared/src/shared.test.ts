import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
  guessColumns,
  importRowsFromSheet,
  memberImportRowSchema,
  sheetDate,
  parseCsv,
  toCsv,
  financialYear,
  invoiceNumber,
  membershipChargeLines,
  taxLines,
  addDays,
  daysBetween,
  formatINR,
  gymSettingsUpdateSchema,
  membershipDisplayStatus,
  paiseToRupees,
  planCreateSchema,
  planUpdateSchema,
  rupeesSchema,
  taxPaise,
  todayIn,
  timeIn,
  dayOfWeek,
  bmi,
  classCreateSchema,
  PERMISSIONS,
  SYSTEM_ROLES,
  memberCreateSchema,
  memberUpdateSchema,
  normalizeIndianMobile,
} from './index';

test('normalizeIndianMobile accepts common formats', () => {
  for (const input of ['9876543210', '+91 98765 43210', '09876543210', '919876543210']) {
    assert.equal(normalizeIndianMobile(input), '+919876543210');
  }
});

test('normalizeIndianMobile rejects invalid numbers', () => {
  for (const input of ['12345', '5876543210', '+1 415 555 0100', '']) {
    assert.equal(normalizeIndianMobile(input), null);
  }
});

test('memberCreateSchema normalises phone and drops empty optional fields', () => {
  const parsed = memberCreateSchema.parse({
    firstName: ' Asha ',
    phone: '98765 43210',
    email: '',
    gender: '',
    dateOfBirth: '1995-04-12',
  });
  assert.equal(parsed.firstName, 'Asha');
  assert.equal(parsed.phone, '+919876543210');
  assert.equal(parsed.email, undefined);
  assert.equal(parsed.gender, undefined);
  assert.deepEqual(parsed.tags, []);
});

test('memberUpdateSchema leaves omitted fields undefined (no defaults on PATCH)', () => {
  const parsed = memberUpdateSchema.parse({ firstName: 'Asha' });
  assert.deepEqual(parsed, { firstName: 'Asha' });
});

test('memberUpdateSchema turns blank optional fields into null so PATCH can clear them', () => {
  const parsed = memberUpdateSchema.parse({ email: '', gender: '', dateOfBirth: null });
  assert.deepEqual(parsed, { email: null, gender: null, dateOfBirth: null });
});

test('memberUpdateSchema still rejects a blank required field', () => {
  assert.equal(memberUpdateSchema.safeParse({ firstName: '' }).success, false);
  assert.equal(memberUpdateSchema.safeParse({ phone: '' }).success, false);
});

test('memberCreateSchema rejects a bad phone', () => {
  const result = memberCreateSchema.safeParse({ firstName: 'A', phone: '123' });
  assert.equal(result.success, false);
});

test('system roles only use known permissions; owner has all of them', () => {
  for (const role of Object.values(SYSTEM_ROLES)) {
    for (const p of role.permissions) assert.ok(ALL_PERMISSIONS.includes(p), `${role.key}: ${p}`);
  }
  assert.deepEqual(SYSTEM_ROLES.OWNER.permissions, ALL_PERMISSIONS);
  assert.ok(!SYSTEM_ROLES.RECEPTIONIST.permissions.includes(PERMISSIONS.MEMBERS_DELETE));
});

// ---- Phase 1: dates, money, plans, memberships, gym settings ----

test('date-only helpers step across month and leap-year boundaries', () => {
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-11-01', '2026-12-01'), 30);
  // 20:00 UTC on 31 Dec is already 1 Jan in India.
  assert.equal(todayIn('Asia/Kolkata', new Date('2026-12-31T20:00:00Z')), '2027-01-01');
});

test('rupees input becomes integer paise', () => {
  assert.equal(rupeesSchema.parse('1500'), 150000);
  assert.equal(rupeesSchema.parse('₹1,500.5'), 150050);
  assert.equal(rupeesSchema.parse(0), 0);
  assert.equal(rupeesSchema.safeParse('15.555').success, false);
  assert.equal(rupeesSchema.safeParse('-5').success, false);
  assert.equal(rupeesSchema.safeParse('99999999').success, false); // above ₹10 lakh
  assert.equal(paiseToRupees(150050), '1500.50');
  assert.equal(paiseToRupees(150000), '1500');
  assert.equal(taxPaise(150000, 1800), 27000);
  assert.match(formatINR(150000), /1,500/);
});

test('plan PATCH does not re-apply create defaults', () => {
  assert.deepEqual(planUpdateSchema.parse({ name: 'Gold' }), { name: 'Gold' });
  const created = planCreateSchema.parse({ name: 'Gold', durationDays: '30', pricePaise: 100 });
  assert.equal(created.taxRateBps, 1800);
  assert.equal(created.sacCode, '999723');
  assert.equal(
    planCreateSchema.safeParse({ name: 'X', durationDays: 30, pricePaise: 1, taxRateBps: 1700 })
      .success,
    false,
  );
});

test('membership display status follows the dates', () => {
  const m = { status: 'ACTIVE' as const, startDate: '2026-11-10', endDate: '2026-12-09' };
  assert.equal(membershipDisplayStatus(m, '2026-11-09'), 'UPCOMING');
  assert.equal(membershipDisplayStatus(m, '2026-11-10'), 'ACTIVE');
  assert.equal(membershipDisplayStatus(m, '2026-12-09'), 'ACTIVE');
  assert.equal(membershipDisplayStatus(m, '2026-12-10'), 'EXPIRED');
  assert.equal(membershipDisplayStatus({ ...m, status: 'FROZEN' }, '2026-11-20'), 'FROZEN');
});

test('gym settings validate GSTIN against the state code', () => {
  const ok = gymSettingsUpdateSchema.safeParse({ gstStateCode: '27', gstin: '27abcde1234f1z5' });
  assert.equal(ok.success, true);
  assert.equal(ok.success && ok.data.gstin, '27ABCDE1234F1Z5');
  assert.equal(
    gymSettingsUpdateSchema.safeParse({ gstStateCode: '29', gstin: '27ABCDE1234F1Z5' }).success,
    false,
  );
  // Blank clears the value on PATCH.
  assert.deepEqual(gymSettingsUpdateSchema.parse({ gstin: '' }), { gstin: null });
});

test('financial year and invoice numbers follow GST rules', () => {
  assert.equal(financialYear('2026-03-31'), '2025-26');
  assert.equal(financialYear('2026-04-01'), '2026-27');
  assert.equal(financialYear('2099-12-01'), '2099-00');
  assert.equal(invoiceNumber('INV', '2026-27', 1), 'INV/26-27/0001');
  // 4-char prefix and a 5-digit sequence still fit the 16-character legal limit.
  assert.equal(invoiceNumber('GOLD', '2026-27', 12345).length, 16);
});

test('GST is split per line: CGST + SGST, IGST, or none for a bill of supply', () => {
  const plan = {
    name: 'Monthly',
    durationDays: 30,
    pricePaise: 150000,
    joiningFeePaise: 50000,
    taxRateBps: 1800,
    sacCode: '999723',
  };
  const lines = membershipChargeLines(plan, 10000, true);
  assert.equal(lines.length, 2);
  assert.equal(membershipChargeLines(plan, 0, false).length, 1);

  const intra = taxLines(lines, 'intra');
  assert.equal(intra.taxablePaise, 190000);
  assert.equal(intra.cgstPaise, 17100);
  assert.equal(intra.sgstPaise, 17100);
  assert.equal(intra.igstPaise, 0);
  assert.equal(intra.totalPaise, 224200);

  const inter = taxLines(lines, 'inter');
  assert.equal(inter.igstPaise, 34200);
  assert.equal(inter.totalPaise, 224200);

  const none = taxLines(lines, 'none');
  assert.equal(none.totalPaise, 190000);
  assert.equal(none.lines[0]!.taxRateBps, 0);

  // Odd paise: each half is rounded on its own, and the total is their sum.
  const odd = taxLines(
    [{ description: 'x', sacCode: '999723', pricePaise: 101, discountPaise: 0, taxRateBps: 1800 }],
    'intra',
  );
  assert.equal(odd.cgstPaise, 9);
  assert.equal(odd.totalPaise, 101 + 9 + 9);
});

test('CSV: quotes, escaped quotes, CRLF, BOM and blank lines', () => {
  const text = '\uFEFFName,Notes\r\n"Sharma, Aarav","said ""hi"""\r\n\r\nDiya,"two\nlines"\n';
  assert.deepEqual(parseCsv(text), [
    ['Name', 'Notes'],
    ['Sharma, Aarav', 'said "hi"'],
    ['Diya', 'two\nlines'],
  ]);
  // Round trip, and formula-looking cells are defused for Excel.
  assert.deepEqual(
    parseCsv(
      toCsv([
        ['a,b', 'x"y'],
        ['=SUM(A1)', 5],
      ]),
    ),
    [
      ['a,b', 'x"y'],
      ["'=SUM(A1)", '5'],
    ],
  );
});

test('member sheets from other gym software map to import rows the schema accepts', () => {
  const [header = [], ...data] = parseCsv(
    'S.No,Member Name,Mobile No.,Alternate Mobile,Gender,D.O.B,Package Name,Start Date,Expiry Date,Amount Paid,Trainer Name,Tags\n' +
      '1,Aarav Kumar Sharma,98110 00001 / 98110 00002,9999999999,M,5/3/1990,Gold 3 Months,01-Oct-2026,31/12/2026,4500,Ravi,morning; weight-loss\n',
  );
  const columns = guessColumns(header);
  assert.deepEqual(columns, [
    null,
    'fullName',
    'phone',
    null,
    'gender',
    'dateOfBirth',
    'planName',
    'startDate',
    'endDate',
    null,
    null,
    'tags',
  ]);
  const [row] = importRowsFromSheet(data, columns);
  assert.deepEqual(row, {
    firstName: 'Aarav',
    lastName: 'Kumar Sharma',
    phone: '98110 00001',
    gender: 'MALE',
    dateOfBirth: '1990-03-05',
    planName: 'Gold 3 Months',
    startDate: '2026-10-01',
    endDate: '2026-12-31',
    tags: ['morning', 'weight-loss'],
  });
  const { planName: _plan, startDate, endDate, ...member } = row!;
  const parsed = memberImportRowSchema.parse({
    ...member,
    membership: { planId: 'p1', startDate, endDate },
  });
  assert.equal(parsed.phone, '+919811000001');
  assert.equal(
    memberImportRowSchema.safeParse({
      ...member,
      membership: { planId: 'p1', startDate: endDate, endDate: startDate },
    }).error?.issues[0]?.message,
    'Ends before it starts',
  );
  // Each field goes to the first column that fits; a second mobile column is left out.
  assert.deepEqual(guessColumns(['Mobile', 'WhatsApp No', 'Email ID', 'Membership Status']), [
    'phone',
    null,
    'email',
    null,
  ]);
  // Identifiers and look-alike words are not taken for plans, mobiles or emails.
  assert.deepEqual(
    guessColumns([
      'Membership No.',
      'Cancellation Date',
      'Mailing Address',
      'Member Email',
      'Package',
      'Cell No',
    ]),
    [null, null, 'address', 'email', 'planName', 'phone'],
  );
});

test('sheet dates in the formats gym software and Excel export', () => {
  for (const [input, expected] of [
    ['25/12/2024', '2024-12-25'],
    ['5-3-90', '1990-03-05'],
    ['12/03/60', '1960-03-12'], // a birth year, not 2060
    ['31/12/30', '2030-12-31'], // a membership end a few years ahead
    ['25.12.2024 10:30 AM', '2024-12-25'],
    ['25-Dec-2024', '2024-12-25'],
    ['25 December 24', '2024-12-25'],
    ['Dec 25, 2024', '2024-12-25'],
    ['2024-12-25T00:00:00Z', '2024-12-25'],
    ['45651', '2024-12-25'], // an Excel date cell
    ['next week', 'next week'],
    ['', ''],
  ]) {
    assert.equal(sheetDate(input!), expected, input);
  }
});

test('gym time and weekday helpers', () => {
  // 01:30 UTC is 07:00 in India.
  assert.equal(timeIn('Asia/Kolkata', new Date('2026-12-01T01:30:00Z')), '07:00');
  assert.equal(timeIn('Asia/Kolkata', new Date('2026-12-01T18:45:00Z')), '00:15');
  assert.equal(dayOfWeek('2026-12-01'), 2); // a Tuesday
  assert.equal(dayOfWeek('2026-12-06'), 0); // Sunday
});

test('PT plans need sessions; membership plans drop them', () => {
  const base = { name: 'X', durationDays: 30, pricePaise: 100 };
  assert.equal(planCreateSchema.safeParse({ ...base, kind: 'PT' }).success, false);
  assert.equal(planCreateSchema.parse({ ...base, kind: 'PT', sessions: '12' }).sessions, 12);
  assert.equal(planCreateSchema.parse({ ...base, sessions: 12 }).sessions, undefined);
});

test('classes: days are de-duplicated and sorted; time is HH:MM', () => {
  const c = { name: 'Zumba', capacity: 10, startTime: '18:00', durationMin: 60 };
  assert.deepEqual(classCreateSchema.parse({ ...c, daysOfWeek: [5, 1, 5] }).daysOfWeek, [1, 5]);
  assert.equal(
    classCreateSchema.safeParse({ ...c, daysOfWeek: [1], startTime: '6pm' }).success,
    false,
  );
  assert.equal(classCreateSchema.safeParse({ ...c, daysOfWeek: [] }).success, false);
});

test('PT packages are invoiced as sessions', () => {
  const pt = {
    name: 'PT 12',
    kind: 'PT' as const,
    sessions: 12,
    durationDays: 60,
    pricePaise: 100,
    joiningFeePaise: 0,
    taxRateBps: 1800,
    sacCode: '999723',
  };
  assert.equal(
    membershipChargeLines(pt, 0, false)[0]?.description,
    'PT 12: 12 personal-training sessions (60 days)',
  );
});

test('BMI', () => {
  assert.equal(bmi(70, 170), 24.2);
});
