import type { Signal, TemplateResult } from './types.js';

/** Internal brand marker used to identify JSX nodes at runtime without
 *  cross-module circular dependencies. Symbol.for keeps it stable across
 *  module reloads (HMR) and bundlers that don't preserve module identity. */
export const JSX_NODE: unique symbol = Symbol.for('flint.jsx-node');

/** Runtime representation of a JSX element produced by `jsx()` / `jsxs()`.
 *  Lazy — no DOM is created until the mount path consumes it. */
export interface JSXNode {
  readonly [JSX_NODE]: true;
  /** Tag name for intrinsic elements (e.g. `'div'`, `'my-card'`) or the
   *  Fragment sentinel. Function/class components are not supported in the
   *  MVP — components are Custom Elements (Flint), referenced by tag name. */
  readonly type: string | symbol;
  readonly props: Readonly<Record<string, unknown>>;
  readonly children: unknown;
  readonly key?: unknown;
}

/** A child accepted by JSX expression slots:
 *  - JSXNode: nested element
 *  - primitive: string/number text
 *  - boolean/null/undefined: rendered as nothing
 *  - Signal<T> or () => T: reactive — re-runs and re-mounts on dependency change
 *  - Array<JSXChild>: rendered in order (flattened)
 */
export type JSXChild =
  | JSXNode
  | TemplateResult
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | Signal<unknown>
  | (() => unknown)
  | Iterable<JSXChild>;
