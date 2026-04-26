import { TEMPLATE, type TemplateResult } from './types.js';

export function html(strings: TemplateStringsArray, ...values: unknown[]): TemplateResult {
  return { strings, values, [TEMPLATE]: true } as unknown as TemplateResult;
}

export function isTemplateResult(value: unknown): value is TemplateResult {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[TEMPLATE] === true;
}
