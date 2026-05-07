import type { BaseSchema, BaseIssue } from 'valibot';
import { safeParse } from 'valibot';
import type { SyncValidator } from './types.js';

export function valibotToValidator<T>(schema: BaseSchema<T, T, BaseIssue<T>>): SyncValidator<T> {
  return (value: T) => {
    const result = safeParse(schema, value);
    if (result.success) return null;
    const first = result.issues[0];
    if (!first) return 'Invalid';
    return first.message ?? 'Invalid';
  };
}
