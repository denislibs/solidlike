/**
 * Reactive keyed list — port of Solid's `mapArray`
 * (solid/packages/solid/src/reactive/array.ts:49).
 *
 * Original copyright notice (preserved per algorithm provenance):
 *
 *   The MIT License (MIT)
 *   Copyright (c) 2018 Adam Haile, adam.haile@gmail.com
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is furnished
 *   to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all
 *   copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 *
 * Differences from upstream:
 *   - identity-based diff is replaced with explicit key extraction via `keyFn`
 *     (matches Flint's `key=` attribute model, more forgiving than passing
 *     stable object references)
 *   - per-item disposer is just an `effect()` returned dispose, not a
 *     `createRoot` scope — we lean on the parent's injector chain for
 *     ownership rather than nested roots
 */
import { effect, untrack } from '@flint/core';

type Accessor<T> = () => T;

/**
 * Returns a thunk that, when read reactively, produces a stable-keyed
 * array of mapped values. Reuses outputs across renders when keys match;
 * disposes mapped values whose keys disappear.
 */
export function _$mapArray<T, U>(
  list: Accessor<readonly T[] | null | undefined>,
  mapFn: (item: T, index: number) => U,
  keyFn: (item: T) => unknown,
): Accessor<U[]> {
  let items: T[] = [];
  let mapped: U[] = [];
  let disposers: Array<() => void> = [];
  let len = 0;

  return () => {
    const newItems = list() || [];
    const newLen = newItems.length;

    return untrack(() => {
      // Fast path: emptied list
      if (newLen === 0) {
        if (len !== 0) {
          for (const d of disposers) d();
          disposers = [];
          items = [];
          mapped = [];
          len = 0;
        }
        return mapped;
      }

      // Fast path: first create
      if (len === 0) {
        mapped = new Array(newLen);
        for (let j = 0; j < newLen; j++) {
          items[j] = newItems[j]!;
          mapped[j] = createMapped(newItems[j]!, j, mapFn, disposers);
        }
        len = newLen;
        return mapped;
      }

      // General case: prefix/suffix + 5-phase reorder
      const temp: U[] = new Array(newLen);
      const tempDisposers: Array<() => void> = new Array(newLen);

      // Skip common prefix (by key)
      let start = 0;
      const minLen = Math.min(len, newLen);
      while (start < minLen && keyFn(items[start]!) === keyFn(newItems[start]!)) start++;

      // Common suffix
      let end = len - 1;
      let newEnd = newLen - 1;
      while (end >= start && newEnd >= start && keyFn(items[end]!) === keyFn(newItems[newEnd]!)) {
        temp[newEnd] = mapped[end]!;
        tempDisposers[newEnd] = disposers[end]!;
        end--;
        newEnd--;
      }

      // Phase 0: build a key→newIndex map (with duplicate chain)
      const newIndices = new Map<unknown, number>();
      const newIndicesNext = new Array(newEnd + 1);
      for (let j = newEnd; j >= start; j--) {
        const key = keyFn(newItems[j]!);
        const i = newIndices.get(key);
        newIndicesNext[j] = i === undefined ? -1 : i;
        newIndices.set(key, j);
      }

      // Phase 1: walk old items; if found in new, copy mapped+disposer to temp;
      // otherwise dispose
      for (let i = start; i <= end; i++) {
        const key = keyFn(items[i]!);
        let j = newIndices.get(key);
        if (j !== undefined && j !== -1) {
          temp[j] = mapped[i]!;
          tempDisposers[j] = disposers[i]!;
          const next = newIndicesNext[j];
          // duplicate keys: chain to the next occurrence in newItems
          if (next !== undefined) newIndices.set(key, next);
          else newIndices.delete(key);
        } else {
          disposers[i]!();
        }
      }

      // Phase 2: write new mapped array; create new items where temp is empty
      for (let j = start; j < newLen; j++) {
        if (j in temp) {
          mapped[j] = temp[j]!;
          disposers[j] = tempDisposers[j]!;
        } else {
          mapped[j] = createMapped(newItems[j]!, j, mapFn, disposers, j);
        }
      }

      // Phase 3: trim mapped if shorter
      mapped = mapped.slice(0, (len = newLen));
      // Phase 4: snapshot items for next round
      items = newItems.slice(0);
      return mapped;
    });
  };
}

function createMapped<T, U>(
  item: T,
  index: number,
  mapFn: (item: T, index: number) => U,
  disposers: Array<() => void>,
  insertAt?: number,
): U {
  let result: U;
  // Capture an effect-style dispose so we can clean per-item state if mapFn
  // happens to register effects internally. Most map functions just return a
  // Node; in that case the effect is empty and the disposer is cheap.
  const dispose = effect(() => {
    result = untrack(() => mapFn(item, index));
  });
  if (insertAt !== undefined) disposers[insertAt] = dispose;
  else disposers.push(dispose);
  return result!;
}
