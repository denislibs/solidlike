/**
 * Control-flow JSX helpers: `<Show>`, `<For>`, `<Switch>` / `<Match>` /
 * `<Otherwise>`. They look like JSX components but aren't Custom Elements —
 * the JSX runtime recognises a branding symbol on the type and dispatches
 * them through a dedicated path that returns the actual renderable.
 *
 * Performance notes:
 *
 * - `<Show>` memoises its `when` condition through `derived(...)`. Children
 *   are only rebuilt when the truthiness flips, not on every signal change
 *   inside `when`. (Solid-equivalent optimisation.)
 *
 * - `<For>` uses a keyed reconciliation algorithm (`mapArrayKeyed` — port
 *   of Solid's mapArray). Items with stable keys are kept across re-renders,
 *   so the upstream renderer (dom-runtime's `_$insert` or template's
 *   reconciler) sees identical references and minimises DOM moves /
 *   re-mounts. Default key is item identity; pass `by={fn}` to extract a
 *   stable scalar key.
 *
 * Both Show and For return a thunk `() => Renderable` so the caller wires
 * them into an effect for reactive re-evaluation — no implicit subscribe
 * inside the helpers themselves.
 */

import { isSignal } from './utils.js';
import { catchError, derived, effect, signal, untrack } from './signal.js';
import {
  createRoot as v2CreateRoot,
  onCleanup as v2OnCleanup,
} from './signal-v2.js';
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

/**
 * Resolve any "deferred read" shape to its underlying value:
 *
 *   plain value     → returned as-is
 *   Signal<T>       → `.value` (subscribes if inside a tracker)
 *   () => Signal<T> → call thunk, then `.value`
 *   () => T         → call thunk
 *
 * The compiler wraps JSX prop expressions in arrow thunks (`prop: () => (X)`)
 * so prop reads happen lazily inside the caller's effect — `read` is the
 * inverse, unwrapping back to the raw value.
 */
function read<T>(v: unknown): T {
  let cur: unknown = v;
  if (typeof cur === 'function') cur = (cur as () => unknown)();
  if (cur && typeof cur === 'object' && isSignal(cur as object)) {
    cur = (cur as { value: unknown }).value;
  }
  return cur as T;
}

// ─── <Show> ─────────────────────────────────────────────────────────────────

export interface ShowProps<T> {
  when: Signal<T | undefined | null | false> | T | undefined | null | false;
  fallback?: () => unknown;
  children: ((value: NonNullable<T>) => unknown) | (() => unknown) | unknown;
}

/**
 * Render `children` when `when` is truthy, otherwise `fallback` (if provided).
 * `when` can be a Signal, plain value, or thunk (compiler-emitted).
 *
 * If `children` is a function, it's called with the truthy value (handy for
 * narrowing). Static JSX children come in as the compiled IIFE wrapped in a
 * single-arg-ignored thunk — we detect & invoke both shapes.
 *
 * The truthiness check is memoised via `derived` — Show only rebuilds when
 * `when` *flips*, not on every change to signals inside `when`.
 */
export const Show = mark(function Show<T>(props: ShowProps<T>): unknown {
  // Memoise: only re-runs the outer effect when boolean state changes.
  const truthy = derived(() => Boolean(read<T>(props.when)));

  return () => {
    if (truthy.value) {
      // Re-read inside the conditional branch so type-narrowing-style callbacks
      // get the latest value. Cheap (just a peek), and skipped when falsy.
      const v = read<T>(props.when);
      return invokeChildren(props.children, v as NonNullable<T>);
    }
    return props.fallback ? props.fallback() : null;
  };
});

function invokeChildren<T>(c: unknown, v: NonNullable<T>): unknown {
  if (typeof c !== 'function') return c;
  // Compiler-wrapped JSX child: `() => (compiled-iife)` — 0-arity thunk.
  // Solid-style typed children: `(value) => ...` — 1+-arity user fn.
  // Calling a 0-arity fn with extra args is harmless; calling a 1-arity
  // fn with the value gives the narrowing API.
  return (c as (val: NonNullable<T>) => unknown)(v);
}

// ─── <For> — keyed reactive list with mapArray semantics ────────────────────

export interface ForProps<T> {
  each: Signal<readonly T[]> | readonly T[];
  /** Render function for each item. Should return a single child (Node or
   *  JSXNode). Reuse is keyed — see `by` to customise the key. */
  children: (item: T, index: number) => unknown;
  /** Optional key extractor. Defaults to item identity (object reference).
   *  Use this when items are recreated between renders (e.g. mapped from a
   *  store with object spread) — return a stable scalar. */
  by?: (item: T) => unknown;
  /** Optional content rendered when `each` is an empty array. */
  empty?: () => unknown;
}

/**
 * Reactive keyed map over an array.
 *
 * Algorithm: keyed-reuse — items with the same key across re-renders return
 * the SAME mapped output (Node / JSXNode reference), so downstream array
 * reconcilers (`reconcileArrays` in dom-runtime, the template reconciler)
 * can do minimal-move diffs instead of clear-and-rebuild.
 *
 * Implementation: see `mapArrayKeyed` below — direct port of Solid's
 * mapArray with explicit key extraction.
 */
export const For = mark(function For<T>(props: ForProps<T>): unknown {
  // Identity-key fast path: when `by` is not supplied, items themselves are
  // the keys. Passing `undefined` to mapArrayKeyed lets it skip the keyFn
  // function-call dispatch inside its hot loops (~4N calls per re-render).
  const keyFn = props.by;
  const list = derived(() => read<readonly T[]>(props.each) ?? []);
  const mapped = mapArrayKeyed(
    () => list.value as readonly T[],
    // Children prop arrives compiler-wrapped — unwrap if needed
    (item, i) => callChildren(props.children, item, i),
    keyFn as ((item: T) => unknown) | undefined,
  );
  return () => {
    const arr = mapped();
    if (arr.length === 0 && props.empty) return props.empty();
    return arr;
  };
});

// ─── <Index> — index-keyed reactive list ───────────────────────────────────

export interface IndexProps<T> {
  each: Signal<readonly T[]> | readonly T[];
  /**
   * Render function for each row. Receives a Signal<T> for the item value
   * — read `item.value` to subscribe; the DOM node at this index stays
   * stable across re-renders, only the signal pumps fresh values into it.
   *
   * Use this when item identity is unstable (primitives, objects spread
   * on every render) — `<For>` would tear-and-rebuild; `<Index>` mutates
   * in place.
   */
  children: (item: Signal<T>, index: number) => unknown;
  empty?: () => unknown;
}

/**
 * Index-keyed reactive map. Same shape as `<For>` but the row at index N
 * gets a Signal<T>: when the list updates and `newItems[N] !== oldItems[N]`,
 * we PUSH the new value through that signal instead of re-running the row's
 * render function. The DOM node mounted at index N stays put.
 *
 * When the list shrinks, surplus rows dispose. When it grows, fresh rows
 * are created (the children function runs once per new index).
 */
export const Index = mark(function Index<T>(props: IndexProps<T>): unknown {
  const list = derived(() => read<readonly T[]>(props.each) ?? []);
  const mapped = indexArrayKeyed(
    () => list.value as readonly T[],
    (sig, i) => callChildrenIndex(props.children, sig, i),
  );
  return () => {
    const arr = mapped();
    if (arr.length === 0 && props.empty) return props.empty();
    return arr;
  };
});

function callChildrenIndex<T, U>(
  c: unknown,
  sig: Signal<T>,
  i: number,
): U {
  if (typeof c !== 'function') return c as U;
  const fn = c as (...args: unknown[]) => unknown;
  if (fn.length === 0) {
    // Compiler wrapped the arrow in an extra thunk (children: () => arrow).
    const inner = fn();
    if (typeof inner === 'function') {
      return (inner as (item: Signal<T>, i: number) => U)(sig, i);
    }
    return inner as U;
  }
  return fn(sig, i) as U;
}

// ─── indexArrayKeyed — Solid's indexArray, adapted ──────────────────────────
//
// Adapted from solid/packages/solid/src/reactive/array.ts:186.
//   Copyright (c) 2018 Adam Haile (MIT) — algorithm retains attribution.
//
// Differences from upstream:
//   - per-row disposer is a plain `effect()` dispose (no `createRoot` —
//     ownership flows through the parent injector chain as elsewhere in
//     Flint).
//   - falls back to `signal(initial)` from @flint/core for the per-row
//     value signal.

export function indexArrayKeyed<T, U>(
  list: () => readonly T[] | null | undefined,
  mapFn: (item: Signal<T>, index: number) => U,
): () => U[] {
  let items: readonly T[] = [];
  let mapped: U[] = [];
  let disposers: Array<() => void> = [];
  let setters: Array<{ value: T }> = [];
  let len = 0;

  return () => {
    const newItems = list() || [];
    const newLen = newItems.length;

    return untrack(() => {
      if (newLen === 0) {
        if (len !== 0) {
          for (const d of disposers) d();
          disposers = [];
          items = [];
          mapped = [];
          setters = [];
          len = 0;
        }
        return mapped;
      }

      // Walk in index order. For each i:
      //   - i < oldLen: items[i] may have changed → update signal
      //   - i >= oldLen: create new row (signal + mapped output)
      //
      // NOTE: per-row createRoot wrap is deferred until Phase 7 (when
      // `effect()`/`signal()` in the facade route through v2 Owner). Today
      // the v1 effect() below returns its own disposer; we use that as
      // disposers[i]. Once Phase 7 swaps signal.ts to v2, this can become
      // a v2 createRoot wrap and the effect's lifecycle joins the row root.
      for (let i = 0; i < newLen; i++) {
        if (i < items.length) {
          if (!Object.is(items[i], newItems[i])) {
            // Mutate the in-place signal — subscribers re-run, DOM node stays.
            setters[i]!.value = newItems[i]!;
          }
        } else {
          // New row.
          const sig = signal(newItems[i]!);
          setters[i] = sig as { value: T };
          let result: U;
          const dispose = effect(() => {
            result = untrack(() => mapFn(sig, i));
          });
          disposers[i] = dispose;
          mapped[i] = result!;
        }
      }

      // Drop surplus rows when list shrunk.
      for (let i = newLen; i < items.length; i++) {
        disposers[i]!();
      }
      disposers = disposers.slice(0, newLen);
      setters = setters.slice(0, newLen);
      mapped = mapped.slice(0, newLen);
      items = newItems.slice(0);
      len = newLen;
      return mapped.slice();
    });
  };
}

function callChildren<T, U>(c: unknown, item: T, i: number): U {
  // Compiler may wrap an arrow body in `() => ((t) => <li/>)` (extra thunk).
  // If `c` is a 0-arity wrapper, unwrap once. Then call with (item, i).
  if (typeof c !== 'function') return c as U;
  const fn = c as (...args: unknown[]) => unknown;
  if (fn.length === 0) {
    const inner = fn();
    if (typeof inner === 'function') {
      return (inner as (item: T, i: number) => U)(item, i);
    }
    return inner as U;
  }
  return fn(item, i) as U;
}

// ─── mapArrayKeyed — port of Solid's mapArray ──────────────────────────────
//
// Adapted from solid/packages/solid/src/reactive/array.ts:49
//
//   Copyright (c) 2018 Adam Haile (MIT) — algorithm retains attribution.
//
// Differences from upstream:
//   - identity-based diff is replaced with explicit key extraction via
//     `keyFn` (Flint's `by={}` model — more forgiving than passing stable
//     object references everywhere)
//   - per-item disposer is a plain `effect()` dispose, not a `createRoot`
//     scope — we rely on the parent's injector chain for ownership
//
// Lives in core so both control-flow (`<For>`) and dom-runtime (`_$mapArray`)
// share one implementation.

type Accessor<T> = () => T;

/**
 * Perf notes (Tier-1 + Phase 5 reductions vs. the original Solid port):
 *
 * 1. **No `mapped.slice()` on return.** Solid returns the live array; we used
 *    to defensively copy on every read. Removed — `mapped` is treated as
 *    read-only by callers (udomdiff in dom-runtime doesn't mutate it).
 *
 * 2. **No nested `untrack`.** The whole closure body is already inside
 *    `untrack(...)` (see the outer wrapper). The per-item helpers used to
 *    re-enter `untrack` for each `mapFn` call — pointless and allocates an
 *    arrow per item. mapFn is now called directly.
 *
 * 3. **`out`/`outDisposers` fused with `mapped`/`disposers`.** Solid writes
 *    into `mapped[]` in place; the temp arrays only hold the suffix-copy +
 *    moved items, then we copy temp→mapped at the end. Saves one N-sized
 *    array allocation per re-render.
 *
 * 4. **Identity-key fast path.** When `keyFn === undefined` (caller passes
 *    no `by`), items themselves are the keys — equality checks become direct
 *    reference compares without a function call. For N=1000 with no `by`,
 *    saves ~4000 function calls per re-render.
 *
 * 5. **Pure-reorder fast path.** When `newLen === oldLen` AND the new array
 *    is a permutation of the old (every old item appears in new) — skip the
 *    5-phase algorithm entirely. Build one `Map<key, mapped>` from the old,
 *    reshuffle into the new positions in a single pass. Catches `reverse`,
 *    `sort`, `shuffle`. Falls through to the general case if the fast probe
 *    fails (e.g. items added/removed).
 *
 * 6. **Per-row owner scope (Phase 5)**. Each new row is built inside a
 *    `createRoot` so any effects/signals/onCleanup the row registers
 *    live in their own subtree of the owner-tree. When the row is
 *    removed mid-reconcile, `disposers[i]()` runs cleanNode on JUST
 *    that subtree — sibling rows are untouched, and dead observers are
 *    detached from their source signals immediately (no zombie effects
 *    firing on subsequent writes). Matches Solid `array.ts:90,102,158`.
 *    The whole-list cleanup goes through an `onCleanup` registered at
 *    construction so the outer scope's disposal cascades naturally.
 */
export function mapArrayKeyed<T, U>(
  list: Accessor<readonly T[] | null | undefined>,
  mapFn: (item: T, index: number) => U,
  keyFn?: (item: T) => unknown,
): Accessor<U[]> {
  let items: T[] = [];
  let mapped: U[] = [];
  let disposers: Array<() => void> = [];
  let len = 0;

  // Whole-list dispose hook. Fires when the surrounding owner unmounts
  // (e.g., the outer For-thunk effect re-runs or the component tears down),
  // so per-row roots don't outlive their conceptual parent.
  v2OnCleanup(() => {
    for (let i = 0; i < disposers.length; i++) disposers[i]!();
    disposers = [];
    items = [];
    mapped = [];
    len = 0;
  });

  // Resolve key for a single item — branchless when keyFn is identity.
  // Inlined into hot loops below via the `identity` constant in the closure
  // so V8 can predict the branch instead of calling through.
  const identity = keyFn === undefined;
  const k = (item: T): unknown => (identity ? (item as unknown) : keyFn!(item));

  /** Build a row inside its own detached root so the row's effects/cleanups
   *  form a subtree that can be disposed independently of siblings. */
  function makeRow(item: T, index: number): { mapped: U; dispose: () => void } {
    let dispose: () => void = NO_OP;
    const result = v2CreateRoot((d) => {
      dispose = d;
      return mapFn(item, index);
    });
    return { mapped: result, dispose };
  }

  return () => {
    const newItems = list() || [];
    const newLen = newItems.length;

    return untrack(() => {
      // Fast path 1: emptied list.
      if (newLen === 0) {
        if (len !== 0) {
          for (let i = 0; i < disposers.length; i++) disposers[i]!();
          disposers = [];
          items = [];
          mapped = [];
          len = 0;
        }
        return mapped;
      }

      // Fast path 2: first create — no existing items to reconcile.
      if (len === 0) {
        mapped = new Array(newLen);
        disposers = new Array(newLen);
        items = new Array(newLen);
        for (let j = 0; j < newLen; j++) {
          const item = newItems[j]!;
          items[j] = item;
          const row = makeRow(item, j);
          mapped[j] = row.mapped;
          disposers[j] = row.dispose;
        }
        len = newLen;
        return mapped;
      }

      // Fast path 3: pure reorder. When `newLen === len` and the new array
      // is a permutation of the old (each old key appears exactly once in
      // new, no new keys introduced) — skip the 5-phase algorithm. One
      // Map<key, oldIndex> + one walk through `newItems` builds the index
      // permutation; we apply it in a final pass.
      //
      // Catches `reverse`, `sort`, `shuffle`. Bails out (without mutating
      // state) if any of: duplicate key in old, new key not in old,
      // duplicate key in new.
      if (newLen === len) {
        const oldByKey = new Map<unknown, number>();
        let dup = false;
        for (let i = 0; i < len; i++) {
          const key = k(items[i]!);
          if (oldByKey.has(key)) { dup = true; break; }
          oldByKey.set(key, i);
        }
        if (!dup) {
          const remap: number[] = new Array(newLen);
          const seen = new Set<unknown>();
          let ok = true;
          for (let j = 0; j < newLen; j++) {
            const key = k(newItems[j]!);
            const oldIdx = oldByKey.get(key);
            if (oldIdx === undefined || seen.has(key)) { ok = false; break; }
            seen.add(key);
            remap[j] = oldIdx;
          }
          if (ok) {
            // Apply the permutation in a fresh pass. Allocate three new
            // arrays and rewrite refs — cheaper than swap-in-place for
            // arbitrary cycle structures, and reuse the underlying mapped
            // values verbatim so downstream udomdiff sees identical Node
            // references at the same positions.
            const nextMapped: U[] = new Array(newLen);
            const nextDisp: Array<() => void> = new Array(newLen);
            const nextItems: T[] = new Array(newLen);
            for (let j = 0; j < newLen; j++) {
              const i = remap[j]!;
              nextMapped[j] = mapped[i]!;
              nextDisp[j] = disposers[i]!;
              nextItems[j] = newItems[j]!;
            }
            mapped = nextMapped;
            disposers = nextDisp;
            items = nextItems;
            return mapped;
          }
        }
        // Bail — fall through to general 5-phase keyed reorder below.
      }

      // General case: common prefix/suffix + 5-phase keyed reorder.
      // `temp` collects the suffix + moved-into-place items; we then copy
      // temp into `mapped` in phase 2. (Solid's approach — we kept it.)
      const temp: U[] = new Array(newLen);
      const tempDisposers: Array<() => void> = new Array(newLen);

      let start = 0;
      const minLen = Math.min(len, newLen);
      // Identity fast path: skip the function call.
      if (identity) {
        while (start < minLen && (items[start] as unknown) === (newItems[start] as unknown)) start++;
      } else {
        while (start < minLen && keyFn!(items[start]!) === keyFn!(newItems[start]!)) start++;
      }

      let end = len - 1;
      let newEnd = newLen - 1;
      if (identity) {
        while (end >= start && newEnd >= start && (items[end] as unknown) === (newItems[newEnd] as unknown)) {
          temp[newEnd] = mapped[end]!;
          tempDisposers[newEnd] = disposers[end]!;
          end--;
          newEnd--;
        }
      } else {
        while (end >= start && newEnd >= start && keyFn!(items[end]!) === keyFn!(newItems[newEnd]!)) {
          temp[newEnd] = mapped[end]!;
          tempDisposers[newEnd] = disposers[end]!;
          end--;
          newEnd--;
        }
      }

      // Phase 0: build key → newIndex map (with duplicate chain).
      const newIndices = new Map<unknown, number>();
      const newIndicesNext = new Array(newEnd + 1);
      for (let j = newEnd; j >= start; j--) {
        const key = k(newItems[j]!);
        const i = newIndices.get(key);
        newIndicesNext[j] = i === undefined ? -1 : i;
        newIndices.set(key, j);
      }

      // Phase 1: walk old items; copy mapped to temp slot if key matches,
      // otherwise dispose.
      for (let i = start; i <= end; i++) {
        const key = k(items[i]!);
        const j = newIndices.get(key);
        if (j !== undefined && j !== -1) {
          temp[j] = mapped[i]!;
          tempDisposers[j] = disposers[i]!;
          const next = newIndicesNext[j];
          if (next !== undefined && next !== -1) newIndices.set(key, next);
          else newIndices.delete(key);
        } else {
          disposers[i]!();
        }
      }

      // Phase 2: resize `mapped` in place (no `out`/`outDisposers` parallel
      // arrays), fill from `temp` where present, otherwise create.
      // Trim/grow `mapped` and `disposers` to newLen before writing.
      if (mapped.length !== newLen) {
        mapped.length = newLen;
        disposers.length = newLen;
      }
      for (let j = start; j < newLen; j++) {
        if (j in temp) {
          mapped[j] = temp[j]!;
          disposers[j] = tempDisposers[j]!;
        } else {
          const row = makeRow(newItems[j]!, j);
          mapped[j] = row.mapped;
          disposers[j] = row.dispose;
        }
      }

      // Save snapshot of newItems for next reconcile.
      items = newItems.slice(0);
      len = newLen;
      return mapped;
    });
  };
}

// Default per-item disposer. mapFn callbacks here are called untracked
// (whole reconcile is wrapped in `untrack`), so if a row builds a
// signal/effect, it attaches to the outer injector. Per-row scopes would
// require a `createRoot` per item — costs Set/Tracker allocation that 99%
// of rows never use.
const NO_OP = (): void => {};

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
 * `<Otherwise>` if nothing matched.
 *
 * Memoised: only re-evaluates the chosen branch's body when which branch is
 * active changes — not on every signal change inside `when` expressions.
 */
export const Switch = mark(function Switch(props: SwitchProps): unknown {
  // Compiler may wrap children list in a `() => [...]` thunk
  const childrenList = derived(() => {
    const raw = read<unknown>(props.children);
    return Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  });

  // Memoise active branch index — flips only when condition truthiness changes.
  const activeIndex = derived(() => {
    const list = childrenList.value;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<symbol, unknown>;
      if (rec[MATCH]) {
        const m = item as { when: unknown };
        const cond = read<unknown>(m.when);
        if (cond) return i;
      } else if (rec[OTHERWISE]) {
        // Otherwise is the fallback — remember but keep scanning for a Match
        if (!list.slice(i + 1).some((x) => x && (x as Record<symbol, unknown>)[MATCH])) {
          // No further Match could win → take Otherwise
          return i;
        }
      }
    }
    return -1;
  });

  return () => {
    const i = activeIndex.value;
    if (i < 0) return null;
    const item = childrenList.value[i] as { children: unknown };
    return invokeChildren(item.children, undefined as unknown as NonNullable<unknown>);
  };
});

// ─── <Dynamic> — runtime-selected component ────────────────────────────────

export interface DynamicProps<P extends object = object> {
  /**
   * The component to render. May be:
   *  - **function component** — called with forwarded props
   *  - **string** (e.g. `"div"`, `"h1"`, `"my-tag"`) — built via
   *    `document.createElement` with forwarded props applied as
   *    attributes / properties / event handlers / class / style
   *  - `null` / `undefined` — renders nothing
   *
   * Re-evaluated reactively — flipping `component` swaps the rendered
   * subtree.
   */
  component: ((props: P) => unknown) | string | null | undefined;
  /** Any remaining props are forwarded verbatim to the chosen component. */
  [key: string]: unknown;
}

/**
 * Render a component whose type is dynamic. Equivalent to Solid's
 * `<Dynamic component={X} ...rest>`:
 *
 * ```tsx
 * const heading = signal('h1' as 'h1' | 'h2');
 * // Function-component variant: heading is a () => Element function.
 * <Dynamic component={HeadingComponent} text="Hi" />
 * ```
 *
 * Caveats:
 *   - Only **function components** are supported. For dynamic intrinsic
 *     tags (`<div>` vs `<span>` by signal), use `<Switch>`/`<Match>` —
 *     that's a different problem from "swap function components" and
 *     deserves its own primitive.
 *   - The function receives the props object as-is — all non-`component`
 *     props are forwarded. Reading them inside the function reactively
 *     tracks the parent's getter sources.
 */
export const Dynamic = mark(function Dynamic<P extends object>(
  props: DynamicProps<P>,
): unknown {
  // Memoise the component reference so we only swap subtrees when the
  // type actually changes (not on every read of `props.component`).
  const compRef = derived(() => props.component);

  return () => {
    const Comp = compRef.value;
    if (Comp == null) return null;
    // Strip `component` from the forwarded props by building a thin proxy
    // that reflects everything else. Avoids materialising a copy on each
    // render — reads pass through the parent's getters lazily.
    const forwarded = new Proxy(props as Record<string, unknown>, {
      get(target, key) {
        return key === 'component' ? undefined : target[key as string];
      },
      has(target, key) {
        return key !== 'component' && key in target;
      },
      ownKeys(target) {
        return Object.keys(target).filter((k) => k !== 'component');
      },
      getOwnPropertyDescriptor(target, key) {
        if (key === 'component') return undefined;
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });

    if (typeof Comp === 'function') {
      return untrack(() => (Comp as (p: unknown) => unknown)(forwarded));
    }
    if (typeof Comp === 'string') {
      return untrack(() => createDynamicElement(Comp, forwarded));
    }
    return null;
  };
});

/**
 * Minimal "apply props to a freshly-created element" — covers the common
 * cases (class, style, event handlers, children, attributes/properties)
 * without dragging in @flint/dom-runtime as a dep. For sophisticated
 * needs (reactive style diff, spread reactivity), the consumer should
 * use a function component instead of a string tag.
 *
 * Property vs attribute routing here mirrors what _$spread in dom-runtime
 * does — kept minimal because Dynamic-with-string is the simple opt-in
 * path; advanced apps stay on function components.
 */
function createDynamicElement(
  tag: string,
  props: Record<string, unknown>,
): Element {
  const el = document.createElement(tag);
  for (const key of Object.keys(props)) {
    const val = props[key];
    if (key === 'children') {
      if (val == null || val === true || val === false) continue;
      if (val instanceof Node) el.appendChild(val);
      else if (Array.isArray(val)) {
        for (const c of val) {
          if (c instanceof Node) el.appendChild(c);
          else if (c != null && c !== true && c !== false) {
            el.appendChild(document.createTextNode(String(c)));
          }
        }
      } else {
        el.appendChild(document.createTextNode(String(val)));
      }
      continue;
    }
    if (key === 'ref') { /* refs require dom-runtime; skip */ continue; }
    if (key === 'class' || key === 'className') {
      if (val != null) (el as HTMLElement).className = String(val);
      continue;
    }
    if (key === 'style') {
      if (typeof val === 'string') (el as HTMLElement).style.cssText = val;
      else if (val && typeof val === 'object') {
        for (const k of Object.keys(val)) {
          (el as HTMLElement).style.setProperty(k, String((val as Record<string, unknown>)[k] ?? ''));
        }
      }
      continue;
    }
    if (key.length > 2 && key.startsWith('on') && /[A-Z]/.test(key[2]!)) {
      if (typeof val === 'function') {
        const evName = key.slice(2)[0]!.toLowerCase() + key.slice(3);
        el.addEventListener(evName, val as EventListener);
      }
      continue;
    }
    // Default routing: attribute for primitives, property for everything
    // else. Mirrors the heuristic in _$spread without all the bells.
    if (val == null) el.removeAttribute(key);
    else if (typeof val === 'string' || typeof val === 'number') el.setAttribute(key, String(val));
    else if (typeof val === 'boolean') {
      if (val) el.setAttribute(key, '');
      else el.removeAttribute(key);
    } else {
      (el as unknown as Record<string, unknown>)[key] = val;
    }
  }
  return el;
}

// ─── <ErrorBoundary> — declarative error containment ───────────────────────

export interface ErrorBoundaryProps {
  /**
   * Rendered when a descendant throws. May be:
   *  - a plain value/Node — used as-is
   *  - `(err, retry) => Renderable` — receives the caught error and a
   *    `retry()` thunk that re-runs `children`.
   */
  fallback?: unknown | ((error: unknown, retry: () => void) => unknown);
  children: unknown;
}

/**
 * Render `children` inside a try/catch + reactive error scope. If a child
 * component's render throws OR a child effect throws asynchronously, the
 * caught error flips a local signal; the boundary's outer thunk re-runs
 * and renders `fallback` instead.
 *
 * Pass a function fallback to receive the error and a `retry()` thunk for
 * "try again" UI. The retry resets the error signal so children re-render.
 *
 * ```tsx
 * <ErrorBoundary
 *   fallback={(err, retry) => (
 *     <div class="error">
 *       Oops: {err.message}
 *       <button onClick={retry}>Try again</button>
 *     </div>
 *   )}
 * >
 *   <RiskySubtree />
 * </ErrorBoundary>
 * ```
 *
 * Replaces the CE-based `<error-boundary>` from @flint/template. Works
 * uniformly across both render runtimes (template + dom-runtime).
 */
export const ErrorBoundary = mark(function ErrorBoundary(props: ErrorBoundaryProps): unknown {
  const error = signal<unknown>(null);
  const retry = () => { error.value = null; };

  return () => {
    const e = error.value;
    if (e !== null) {
      // Error state — render fallback. Skip the children's catchError
      // wrapper this cycle; we'll re-enter children on retry().
      const f = props.fallback;
      if (typeof f === 'function') {
        return untrack(() => (f as (err: unknown, retry: () => void) => unknown)(e, retry));
      }
      return f ?? null;
    }
    // Healthy state — run children inside catchError so:
    //   - sync throw during this render → flips signal → next tick we
    //     render fallback
    //   - any effect created in `children()` captured this handler at
    //     construction; their async throws come here too.
    return catchError(
      () => (typeof props.children === 'function'
        ? (props.children as () => unknown)()
        : props.children),
      (err) => { error.value = err; },
    );
  };
});

// ─── Detection helper used by jsx-mount ────────────────────────────────────

export function isControlFlow(type: unknown): type is ControlFlowFn {
  return typeof type === 'function'
    && (type as unknown as { [CONTROL_FLOW]?: true })[CONTROL_FLOW] === true;
}
