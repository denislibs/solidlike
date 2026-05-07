import { describe, it, expect } from 'vitest';
import * as v from 'valibot';
import { valibotToValidator } from '../src/valibot-adapter.js';

describe('valibotToValidator', () => {
  it('returns null for valid input', () => {
    const validator = valibotToValidator(v.pipe(v.string(), v.email()));
    expect(validator('test@example.com')).toBeNull();
  });

  it('returns first issue message for invalid input', () => {
    const validator = valibotToValidator(v.pipe(v.string(), v.email('Bad email')));
    expect(validator('not-an-email')).toBe('Bad email');
  });

  it('returns first issue when multiple exist', () => {
    const validator = valibotToValidator(
      v.pipe(v.string(), v.minLength(3, 'Too short'), v.maxLength(5, 'Too long'))
    );
    expect(validator('a')).toBe('Too short');
  });

  it('handles non-string types', () => {
    const validator = valibotToValidator(v.pipe(v.number(), v.minValue(18, 'Too young')));
    expect(validator(15)).toBe('Too young');
    expect(validator(20)).toBeNull();
  });

  it('returns generic message if issue has no custom message', () => {
    const validator = valibotToValidator(v.pipe(v.string(), v.email()));
    const result = validator('not-email');
    expect(result).toBeTruthy();
    expect(typeof result).toBe('string');
  });
});
