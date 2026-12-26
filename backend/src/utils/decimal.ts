import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export type DecimalInput = string | number | Decimal | Prisma.Decimal;

export function toDecimal(value: DecimalInput | null | undefined): Decimal {
  if (value === null || value === undefined || value === '') return new Decimal(0);
  if (value instanceof Decimal) return value;
  return new Decimal(value.toString());
}

export function toPrismaDecimal(value: DecimalInput): Prisma.Decimal {
  return new Prisma.Decimal(toDecimal(value).toFixed(4));
}

export function formatDecimalFixed(value: DecimalInput, places = 2): string {
  return toDecimal(value).toFixed(places);
}

export function sumDecimals(values: Array<DecimalInput | null | undefined>): Decimal {
  return values.reduce<Decimal>((acc, val) => acc.plus(toDecimal(val)), new Decimal(0));
}
