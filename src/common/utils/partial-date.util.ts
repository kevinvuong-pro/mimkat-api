import { BadRequestException } from '@nestjs/common';

import { DatePrecision } from '@/generated/prisma/client';

export interface PartialDate {
  day?: null | number;
  year?: null | number;
  month?: null | number;
  isLunar?: null | boolean;
  precision?: null | DatePrecision;
}

function isGregorianLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getMaxDaysInMonth(month: number, year?: null | number): number {
  switch (month) {
    case 2:
      return year ? (isGregorianLeapYear(year) ? 29 : 28) : 29;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function inferDatePrecision(
  year?: null | number,
  month?: null | number,
  day?: null | number,
): DatePrecision {
  if (!year && !month && !day) return DatePrecision.UNKNOWN;
  if (month && day) return DatePrecision.DAY;
  if (month) return DatePrecision.MONTH;
  if (year) return DatePrecision.YEAR;
  return DatePrecision.UNKNOWN;
}

export function assertValidPartialDate(date: PartialDate, label = 'Date'): void {
  const { day, year, month, isLunar } = date;

  if (year !== null && year !== undefined) {
    if (!Number.isInteger(year) || year < 1 || year > 9999) {
      throw new BadRequestException(`${label} year must be an integer between 1 and 9999`);
    }
  }

  if (month !== null && month !== undefined) {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException(`${label} month must be an integer between 1 and 12`);
    }
  }

  if (day !== null && day !== undefined) {
    if (month === null || month === undefined) {
      throw new BadRequestException(`${label} month is required when day is provided`);
    }
    if (!Number.isInteger(day) || day < 1) {
      throw new BadRequestException(`${label} day must be a positive integer`);
    }
    const maxDay = isLunar ? 30 : getMaxDaysInMonth(month, year);
    if (day > maxDay) {
      throw new BadRequestException(
        `${label} day (${day}) exceeds maximum days (${maxDay}) for month ${month}${year ? `/${year}` : ''}`,
      );
    }
  }
}

export function assertChronologicalPartialDates(
  start: PartialDate,
  end: PartialDate,
  startLabel = 'Start date',
  endLabel = 'End date',
): void {
  if (!start.year || !end.year) return;

  if (end.year < start.year) {
    throw new BadRequestException(`${endLabel} cannot precede ${startLabel}`);
  }
  if (end.year === start.year && start.month && end.month) {
    if (end.month < start.month) {
      throw new BadRequestException(`${endLabel} cannot precede ${startLabel}`);
    }
    if (end.month === start.month && start.day && end.day && end.day < start.day) {
      throw new BadRequestException(`${endLabel} cannot precede ${startLabel}`);
    }
  }
}

/**
 * Computes age following domain rules (Gregorian calendar):
 * - Living person: calculated relative to current date (referenceDate).
 * - Deceased person: calculated relative to death date.
 * - No birth year: returns null (unknown age).
 */
export function computePersonAge(
  birth: PartialDate,
  isDeceased: boolean,
  death?: null | PartialDate,
  referenceDate: Date = new Date(),
): null | number {
  if (!birth.year) return null;

  let refYear: number;
  let refMonth: null | number;
  let refDay: null | number;

  if (isDeceased) {
    if (!death?.year) return null;
    refYear = death.year;
    refMonth = death.month ?? null;
    refDay = death.day ?? null;
  } else {
    refYear = referenceDate.getFullYear();
    refMonth = referenceDate.getMonth() + 1;
    refDay = referenceDate.getDate();
  }

  let age = refYear - birth.year;

  if (birth.month && refMonth) {
    if (refMonth < birth.month) {
      age -= 1;
    } else if (refMonth === birth.month && birth.day && refDay && refDay < birth.day) {
      age -= 1;
    }
  }

  return age >= 0 ? age : null;
}

export function formatPartialDate(date: PartialDate): null | string {
  if (!date.year && !date.month && !date.day) return null;
  const parts: string[] = [];
  if (date.day) parts.push(String(date.day).padStart(2, '0'));
  if (date.month) parts.push(String(date.month).padStart(2, '0'));
  if (date.year) parts.push(String(date.year));
  return parts.join('/');
}
