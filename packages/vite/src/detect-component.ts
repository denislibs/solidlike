/**
 * Cheap check: does this source text contain a `@Component(...)` decorator?
 *
 * A full AST parse via TypeScript would be more correct but adds 30-50ms per
 * file on each HMR event — and the false-positive cost (an unnecessary
 * full-reload on a file that mentions the literal `@Component` in a comment
 * or string) is negligible. We use a regex.
 *
 * Triggers on:
 *   - `@Component(...)` at the start of a line or after whitespace
 *   - With or without options object: `@Component()` / `@Component({...})`
 *
 * Does NOT trigger on:
 *   - String literals containing the text "@Component" (false positive
 *     possible; not worth fighting with a regex)
 *   - Imports of `Component` (we look for the `@` prefix)
 */
const COMPONENT_DECORATOR_RE = /(^|\s)@Component\s*\(/m;

export function containsComponentDecorator(source: string): boolean {
  return COMPONENT_DECORATOR_RE.test(source);
}
