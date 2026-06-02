/**
 * `html` tagged template — a pure factory function. Returns a TemplateResult
 * (just a tagged `{strings, values}` object marked with the TEMPLATE symbol).
 *
 * Lives in @flint/core (not @flint/template) because:
 *   - It has zero runtime cost — just object creation
 *   - Many companion packages (`@flint/animations`, `@flint/router`, ...)
 *     return `html\`\`` from their components and want a dep-free import
 *   - The actual mounting is what's heavy, and that lives in @flint/template
 *
 * Importing `html` here does NOT enable rendering. Without @flint/template
 * loaded, a Component that returns `html\`\`` from `render()` will throw a
 * helpful error pointing you to install / import the template runtime.
 */
import { TEMPLATE, type TemplateResult } from './types.js';

export function html(strings: TemplateStringsArray, ...values: unknown[]): TemplateResult {
  return { strings, values, [TEMPLATE]: true } as unknown as TemplateResult;
}

export function isTemplateResult(value: unknown): value is TemplateResult {
  return typeof value === 'object'
    && value !== null
    && (value as Record<symbol, unknown>)[TEMPLATE] === true;
}
