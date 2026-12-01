import { issueCheckInCode, memberIdFromCheckInCode } from './check-in-code';

const SECRET = 'test-secret-that-is-long-enough-123456';
const NOW = Date.UTC(2026, 11, 1, 6, 0, 0);

describe('check-in QR code', () => {
  const { code } = issueCheckInCode(SECRET, 'cmember123', NOW);

  it('gives back the member for a fresh code', () => {
    expect(memberIdFromCheckInCode(SECRET, code, NOW + 60_000)).toBe('cmember123');
  });

  it('ignores anything that is not an app code (member codes, mobiles)', () => {
    expect(memberIdFromCheckInCode(SECRET, 'M0001', NOW)).toBeNull();
  });

  it('refuses an expired code', () => {
    expect(() => memberIdFromCheckInCode(SECRET, code, NOW + 121_000)).toThrow(/expired/);
  });

  it('refuses a code for another member or with another secret', () => {
    const forged = code.replace('cmember123', 'cmember999');
    expect(() => memberIdFromCheckInCode(SECRET, forged, NOW)).toThrow(/not valid/);
    expect(() => memberIdFromCheckInCode(`${SECRET}x`, code, NOW)).toThrow(/not valid/);
    expect(() => memberIdFromCheckInCode(SECRET, 'FF1.garbage', NOW)).toThrow(/not valid/);
  });
});
