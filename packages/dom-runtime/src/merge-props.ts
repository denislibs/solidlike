/**
 * `_$mergeProps` — compiler-emitted alias of `mergeProps` from @flint/core.
 *
 * The compiler emits `_$mergeProps(spread, {explicit}, ...)` for a
 * PascalCase component with at least one `{...spread}`. The behaviour
 * lives in core (so user code can `import { mergeProps } from
 * '@flint/core'` and get the same thing without going through
 * @flint/dom-runtime); this file just re-exports under the helper-prefix
 * convention.
 */
export { mergeProps as _$mergeProps } from '@flint/core';
