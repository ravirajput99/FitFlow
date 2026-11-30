import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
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
