/**
 * Control-flow JSX helpers: `<Show>`, `<For>`, `<Switch>` / `<Match>` /
 * `<Otherwise>`. They look like JSX components but aren't Custom Elements —
 * the JSX runtime recognises a branding symbol on the type and dispatches
 * them through a dedicated path that returns the actual renderable.
 *
 * Usage:
 *
 * ```tsx
 * <Show when={isOpen} fallback={() => <Empty />}>
 *   {() => <Modal />}
 * </Show>
 *
 * <For each={items}>
 *   {(item, i) => <Item key={item.id} index={i} text={item.text} />}
 * </For>
 *
 * <Switch>
 *   <Match when={() => mode.value === 'a'}>{() => <A />}</Match>
 *   <Match when={() => mode.value === 'b'}>{() => <B />}</Match>
 *   <Otherwise>{() => <C />}</Otherwise>
 * </Switch>
 * ```
 *
 * Children are always thunks (`() => Renderable`) — that's how we delay
 * evaluation and re-run reactively without a JSX-level "lazy" mechanism.
 *
 * Implementation: each function is branded with `CONTROL_FLOW`. When
 * `mountJSXNode` sees a JSXNode whose `type` is a control-flow function,
 * it invokes the function with `{ ...props, children }` and mounts the
 * returned value (which is a thunk → tracked reactively via the existing
 * `ChildPart` machinery).
 */

import { isSignal } from './utils.js';
import type { Signal } from './types.js';
import type { JSXNode } from './jsx-types.js';

/** Brand marker — read by `jsx-mount.ts` to identify control-flow nodes. */
export const CONTROL_FLOW: unique symbol = Symbol('flint.control-flow');

/** TypeScript shape for a control-flow JSX component. The annotated return
 *  type is `JSXNode` so the function is acceptable as a JSX element by
 *  `tsc`'s component-typing rules; at runtime the brand on the function is
 *  what `jsx-mount` actually dispatches on, and the real return value is a
 *  thunk (re-evaluated reactively). */
type ControlFlowComponent<P> = (props: P) => JSXNode;

function mark<P>(fn: (props: P) => unknown): ControlFlowComponent<P> {
  (fn as unknown as { [CONTROL_FLOW]: true })[CONTROL_FLOW] = true;
  return fn as unknown as ControlFlowComponent<P>;
}

/** Loose runtime shape used by `jsx-mount` to invoke control-flow nodes —
 *  the actual prop types are checked on the JSX side via the typed
 *  `ShowProps`/`ForProps`/etc. interfaces. */
export interface ControlFlowFn {
  (props: Record<string, unknown>): unknown;
  [CONTROL_FLOW]: true;
}

/** Resolve a Signal-or-value to its current value. Reads inside a tracker
 *  subscribe; outside a tracker we just peek. */
function read<T>(v: Signal<T> | T): T {
  return isSignal(v) ? (v as Signal<T>).value : v;
}

// ─── <Show> ─────────────────────────────────────────────────────────────────

export interface ShowProps<T> {
  when: Signal<T | undefined | null | false> | T | undefined | null | false;
  fallback?: () => unknown;
  children: ((value: NonNullable<T>) => unknown) | (() => unknown) | unknown;
}

/**
 * Render `children` when `when` is truthy, otherwise `fallback` (if provided).
 * `when` can be a Signal or a plain value. Children should be a thunk so
 * evaluation is deferred (and re-runs when `when` changes).
 *
 * If `children` is a function and `when` is truthy, the function is called
 * with the (non-null) current value of `when` — handy for type-narrowing.
 */
export const Show = mark(function Show<T>(props: ShowProps<T>): unknown {
  return () => {
    const v = read(props.when);
    if (v) {
      const c = props.children;
      if (typeof c === 'function') return (c as (val: NonNullable<T>) => unknown)(v as NonNullable<T>);
      return c;
    }
    return props.fallback ? props.fallback() : null;
  };
});

// ─── <For> ──────────────────────────────────────────────────────────────────

export interface ForProps<T> {
  each: Signal<readonly T[]> | readonly T[];
  /** Render function for each item. Should typically return a JSX element
   *  with a stable `key` for the reconciler to do keyed diffing. */
  children: (item: T, index: number) => unknown;
  /** Optional content rendered when `each` is an empty array. */
  empty?: () => unknown;
}

/**
 * Map over an array reactively. Re-runs (and the reconciler diffs) whenever
 * the `each` array reference changes.
 */
export const For = mark(function For<T>(props: ForProps<T>): unknown {
  return () => {
    const list = read(props.each);
    if (list.length === 0 && props.empty) return props.empty();
    return list.map(props.children);
  };
});

// ─── <Switch> / <Match> / <Otherwise> ───────────────────────────────────────

/** Internal brand for Match/Otherwise nodes so Switch can recognise them. */
const MATCH = Symbol('flint.control-flow.match');
const OTHERWISE = Symbol('flint.control-flow.otherwise');

export interface MatchProps {
  when: Signal<unknown> | unknown | (() => unknown);
  children: (() => unknown) | unknown;
}

export interface OtherwiseProps {
  children: (() => unknown) | unknown;
}

/**
 * Define a branch for `<Switch>`. The branch is taken when its `when` is
 * truthy. `when` may be a value, a Signal, or a thunk.
 */
export const Match = mark(function Match(props: MatchProps): unknown {
  // Marker object — `Switch` recognises this shape and reads `when` /
  // `children` directly. We never produce DOM ourselves.
  return { [MATCH]: true, when: props.when, children: props.children };
});

/** Fallback branch — always taken if reached. Place last inside `<Switch>`. */
export const Otherwise = mark(function Otherwise(props: OtherwiseProps): unknown {
  return { [OTHERWISE]: true, children: props.children };
});

interface SwitchProps {
  children: unknown[] | unknown;
}

/**
 * Pick the first `<Match>` whose `when` is truthy, or fall through to
 * `<Otherwise>` if nothing matched. Children must be `<Match>` / `<Otherwise>`
 * results — i.e. JSX nodes that, when evaluated, return the brand markers
 * defined above.
 */
export const Switch = mark(function Switch(props: SwitchProps): unknown {
  return () => {
    // children is whatever JSX placed in slot. The control-flow path in
    // `jsx-mount.ts` has already evaluated each Match/Otherwise function,
    // so what we see here are the brand markers (not JSXNode objects).
    const raw = props.children;
    const list = Array.isArray(raw) ? raw : (raw == null ? [] : [raw]);

    let otherwise: { [OTHERWISE]: true; children: unknown } | null = null;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<symbol, unknown>;
      if (rec[MATCH]) {
        const m = item as unknown as { when: unknown; children: unknown };
        const cond = isSignal(m.when) ? (m.when as Signal<unknown>).value
                   : typeof m.when === 'function' ? (m.when as () => unknown)()
                   : m.when;
        if (cond) {
          return typeof m.children === 'function' ? (m.children as () => unknown)() : m.children;
        }
      } else if (rec[OTHERWISE]) {
        otherwise = item as { [OTHERWISE]: true; children: unknown };
      }
    }
    if (otherwise) {
      const c = otherwise.children;
      return typeof c === 'function' ? (c as () => unknown)() : c;
    }
    return null;
  };
});

// ─── Detection helper used by jsx-mount ────────────────────────────────────

export function isControlFlow(type: unknown): type is ControlFlowFn {
  return typeof type === 'function'
    && (type as unknown as { [CONTROL_FLOW]?: true })[CONTROL_FLOW] === true;
}
