import { birthdayKeys } from './daily-jobs.service';

describe('birthdayKeys', () => {
  it('greets 29 February birthdays on 28 February in non-leap years', () => {
    expect(birthdayKeys('2027-02-28')).toEqual(['02-28', '02-29']);
    expect(birthdayKeys('2028-02-28')).toEqual(['02-28']); // leap year: 29 Feb comes
    expect(birthdayKeys('2028-02-29')).toEqual(['02-29']);
    expect(birthdayKeys('2100-02-28')).toEqual(['02-28', '02-29']); // 2100 is not a leap year
    expect(birthdayKeys('2026-11-30')).toEqual(['11-30']);
  });
});
