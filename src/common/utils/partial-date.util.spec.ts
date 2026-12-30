import { BadRequestException } from '@nestjs/common';

import {
  computePersonAge,
  formatPartialDate,
  inferDatePrecision,
  assertValidPartialDate,
  assertChronologicalPartialDates,
} from './partial-date.util';
import { DatePrecision } from '@/generated/prisma/client';

describe('partial-date.util', () => {
  it('returns null age when birth year is unknown', () => {
    expect(computePersonAge({ year: null }, false)).toBeNull();
  });

  it('computes exact age for living person adjusting for month/day on Gregorian calendar', () => {
    const ref = new Date('2026-06-15');
    expect(computePersonAge({ day: 14, month: 6, year: 1990 }, false, null, ref)).toBe(36);
    expect(computePersonAge({ day: 16, month: 6, year: 1990 }, false, null, ref)).toBe(35);
    expect(computePersonAge({ day: 1, month: 8, year: 1990 }, false, null, ref)).toBe(35);
  });

  it('computes age at death for deceased person', () => {
    expect(computePersonAge({ year: 1920 }, true, { year: 1995 })).toBe(75);
    expect(
      computePersonAge({ day: 1, month: 10, year: 1920 }, true, { day: 1, month: 5, year: 1995 }),
    ).toBe(74);
  });

  it('infers date precision including yearless recurring dates and formats Gregorian dates', () => {
    expect(inferDatePrecision(1995)).toBe(DatePrecision.YEAR);
    expect(inferDatePrecision(1995, 8)).toBe(DatePrecision.MONTH);
    expect(inferDatePrecision(1995, 8, 15)).toBe(DatePrecision.DAY);
    expect(inferDatePrecision(null, 8, 15)).toBe(DatePrecision.DAY);
    expect(inferDatePrecision(null, 8, null)).toBe(DatePrecision.MONTH);
    expect(inferDatePrecision(null, null, null)).toBe(DatePrecision.UNKNOWN);
    expect(formatPartialDate({ day: 15, month: 8, year: 1995 })).toBe('15/08/1995');
  });

  it('validates real Gregorian day bounds and rejects discontiguous dates', () => {
    expect(() => assertValidPartialDate({ day: 15, year: 1990 })).toThrow(BadRequestException);
    expect(() => assertValidPartialDate({ day: 29, month: 2, year: 2023 })).toThrow(
      BadRequestException,
    );
    expect(() => assertValidPartialDate({ day: 29, month: 2, year: 2024 })).not.toThrow();
    expect(() => assertValidPartialDate({ day: 31, month: 4, year: 2024 })).toThrow(
      BadRequestException,
    );
  });

  it('enforces chronological order between start and end partial dates', () => {
    expect(() =>
      assertChronologicalPartialDates({ year: 2000 }, { year: 1990 }, 'Birth', 'Death'),
    ).toThrow(BadRequestException);
    expect(() =>
      assertChronologicalPartialDates(
        { month: 8, year: 2000 },
        { month: 3, year: 2000 },
        'Birth',
        'Death',
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertChronologicalPartialDates(
        { day: 10, month: 5, year: 2000 },
        { day: 10, month: 5, year: 2000 },
      ),
    ).not.toThrow();
  });
});
