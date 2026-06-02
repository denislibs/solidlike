/**
 * `_$mapArray` — re-export of core's `mapArrayKeyed` under the dom-runtime
 * helper naming convention.
 *
 * The algorithm lives in @flint/core so both `<For>` (control-flow JSX) and
 * the compiler-emitted `_$mapArray(...)` helper share one implementation.
 * See `packages/core/src/control-flow.ts` for the algorithm.
 *
 * Use this directly in hot loops where you want explicit control over the
 * key function and don't need the `<For>` wrapper:
 *
 * ```ts
 * const rows = _$mapArray(
 *   () => items.value,
 *   (item, i) => <row-cell key={item.id} item={item} />,
 *   item => item.id,
 * );
 * _$insert(parent, rows, anchor);
 * ```
 */
export { mapArrayKeyed as _$mapArray } from '@flint/core';
