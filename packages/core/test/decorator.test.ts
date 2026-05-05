import { describe, it, expect } from 'vitest';
import { Component, getComponentConfig, getComponentSelector } from '../src/decorator.js';
import { css } from '../src/styles.js';

// NOTE: We call Component({...})(Class) as a plain function instead of using
// @Decorator syntax, because the Vitest/esbuild pipeline in this repo is not
// yet configured to transpile Stage-3 native decorators. The runtime behaviour
// is identical — the decorator factory is just a higher-order function.

describe('Component decorator', () => {
  let counter = 0;
  const uniqueSelector = () => `x-deco-${++counter}`;

  it('registers Custom Element with given selector', () => {
    const sel = uniqueSelector();
    class TestEl extends HTMLElement {}
    Component({ selector: sel })(TestEl);
    // microtask-flushing — the registration happens via queueMicrotask
    return new Promise<void>((resolve) => {
      queueMicrotask(() => {
        expect(customElements.get(sel)).toBe(TestEl);
        resolve();
      });
    });
  });

  it('stores config on the class via WeakMap', () => {
    const sel = uniqueSelector();
    const styles = css`:host { color: red; }`;
    class TestEl extends HTMLElement {}
    Component({ selector: sel, styles })(TestEl);
    const cfg = getComponentConfig(TestEl);
    expect(cfg).toBeDefined();
    expect(cfg!.selector).toBe(sel);
    expect(cfg!.styles).toBe(styles);
    expect(getComponentSelector(TestEl)).toBe(sel);
  });

  it('throws for invalid selector (no dash)', () => {
    expect(() => {
      class _T extends HTMLElement {}
      Component({ selector: 'invalid' })(_T);
    }).toThrow(/selector.*dash/i);
  });

  it('throws for selector with uppercase', () => {
    expect(() => {
      class _T extends HTMLElement {}
      Component({ selector: 'BadName' })(_T);
    }).toThrow(/selector/i);
  });

  it('no-op when re-registering same class with same selector', async () => {
    const sel = uniqueSelector();
    class TestEl extends HTMLElement {}
    Component({ selector: sel })(TestEl);
    await new Promise(r => queueMicrotask(() => r(undefined)));
    // Applying the decorator again to the same class should not throw synchronously
    expect(() => {
      Component({ selector: sel })(TestEl);
    }).not.toThrow();
    // After the second microtask, the first class is still registered
    await new Promise(r => queueMicrotask(() => r(undefined)));
    expect(customElements.get(sel)).toBe(TestEl);
  });

  it('throws when registering different class on same selector', async () => {
    // The implementation uses a synchronous internal registry, so the conflict
    // is detected synchronously in the decorator call (not inside queueMicrotask).
    // This makes the test straightforward: expect(() => ...).toThrow().
    const sel = uniqueSelector();
    class TestEl extends HTMLElement {}
    Component({ selector: sel })(TestEl);
    await new Promise(r => queueMicrotask(() => r(undefined)));

    class TestEl2 extends HTMLElement {}
    expect(() => {
      Component({ selector: sel })(TestEl2);
    }).toThrow(/already registered/i);

    // The first class must still be the registered one
    expect(customElements.get(sel)).toBe(TestEl);
  });
});
