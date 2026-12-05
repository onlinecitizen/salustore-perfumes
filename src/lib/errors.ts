export type ErrorCode = 'UNAUTHENTICATED' | 'FORBIDDEN' | 'VALIDATION' | 'NOT_FOUND' | 'CONFLICT' | 'RATE_LIMITED' | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  VALIDATION: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

/**
 * A user-facing error. `key` is an i18n key (see i18n/dictionary.ts) that the
 * client translates; `message` is an English fallback; `params` are
 * interpolated into the translation.
 */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    readonly key: string,
    message?: string,
    readonly params: Record<string, string | number> = {},
  ) {
    super(message ?? key);
    this.status = STATUS[code];
  }
}

export const forbidden = () => new AppError('FORBIDDEN', 'err.forbidden', 'You do not have permission for this action');
export const unauthenticated = () => new AppError('UNAUTHENTICATED', 'err.unauthenticated', 'Please sign in');
export const notFound = (what = 'Record') => new AppError('NOT_FOUND', 'err.notFound', `${what} not found`);
export const invalid = (key: string, message?: string, params?: Record<string, string | number>) =>
  new AppError('VALIDATION', key, message, params);
export const conflict = (key: string, message?: string, params?: Record<string, string | number>) =>
  new AppError('CONFLICT', key, message, params);

/** Postgres unique violation. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  const err = e as { code?: string; constraint?: string; message?: string };
  if (err?.code !== '23505') return false;
  return !constraint || err.constraint === constraint || !!err.message?.includes(constraint);
}
