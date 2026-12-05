import { z } from 'zod';
import { AppError } from './errors';

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue.path.join('.') || 'input';
    throw new AppError('VALIDATION', 'err.invalidField', `Invalid ${field}: ${issue.message}`, { field });
  }
  return r.data;
}

/** Whole shillings, non-negative, safe integer, max 10 billion. */
export const money = z.number().int().min(0).max(10_000_000_000);
export const positiveMoney = z.number().int().min(1).max(10_000_000_000);
export const qty = z.number().int().min(1).max(1_000_000);
export const uuid = z.string().uuid();
export const optText = (max: number) =>
  z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const paymentMethod = z.enum(['cash', 'mpesa', 'tigopesa', 'airtel', 'bank']);
export type PaymentMethod = z.infer<typeof paymentMethod>;
export const CATEGORIES = ['men', 'women', 'unisex', 'oud', 'body_oil'] as const;
export const EXPENSE_CATEGORIES = ['rent', 'utilities', 'transport', 'salaries', 'advertising', 'packaging', 'other'] as const;

export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('0') && d.length === 10) d = '255' + d.slice(1);
  if (d.length === 9 && /^[67]/.test(d)) d = '255' + d;
  return d;
}
