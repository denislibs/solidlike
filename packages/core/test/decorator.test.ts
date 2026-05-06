import { describe, it, expect } from 'vitest';
import { Component, getComponentConfig, getComponentSelector } from '../src/decorator.js';
import { css } from '../src/styles.js';

describe('Component decorator', () => {
  let counter = 0;
  const uniqueSelector = () => `x-deco-${++counter}`;

  it('registers Custom Element with given selector', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends HTMLElement {}
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
    expect(customElements.get(sel)).toBe(TestEl);
  });

  it('stores config on the class via WeakMap', () => {
    const sel = uniqueSelector();
    const styles = css`:host { color: red; }`;
    @Component({ selector: sel, styles })
    class TestEl extends HTMLElement {}
    const cfg = getComponentConfig(TestEl);
    expect(cfg).toBeDefined();
    expect(cfg!.selector).toBe(sel);
    expect(cfg!.styles).toBe(styles);
    expect(getComponentSelector(TestEl)).toBe(sel);
  });

  it('throws for invalid selector (no dash)', () => {
    expect(() => {
      @Component({ selector: 'invalid' })
      class _T extends HTMLElement {}
      void _T;
    }).toThrow(/selector.*dash/i);
  });

  it('throws for selector with uppercase', () => {
    expect(() => {
      @Component({ selector: 'BadName' })
      class _T extends HTMLElement {}
      void _T;
    }).toThrow(/selector/i);
  });

  it('no-op when re-registering same class with same selector', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends HTMLElement {}
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
    expect(() => {
      Component({ selector: sel })(TestEl);
    }).not.toThrow();
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
    expect(customElements.get(sel)).toBe(TestEl);
  });

  it('throws when registering different class on same selector', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends HTMLElement {}
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));

    expect(() => {
      @Component({ selector: sel })
      class TestEl2 extends HTMLElement {}
      void TestEl2;
    }).toThrow(/already registered/i);

    expect(customElements.get(sel)).toBe(TestEl);
  });

  it('stores providers in config', () => {
    class S {}
    const sel = uniqueSelector();
    @Component({ selector: sel, providers: [S] })
    class T extends HTMLElement {}
    const cfg = getComponentConfig(T);
    expect(cfg!.providers).toBeDefined();
    expect(cfg!.providers).toHaveLength(1);
    expect(cfg!.providers![0]).toBe(S);
  });

  it('accepts mixed provider configs', () => {
    class S {}
    const TOKEN = { name: 'TOK' };
    const sel = uniqueSelector();
    @Component({
      selector: sel,
      providers: [
        S,
        { provide: TOKEN, useValue: 42 },
        { provide: TOKEN, useFactory: () => 100 },
      ],
    })
    class T extends HTMLElement {}
    const cfg = getComponentConfig(T);
    expect(cfg!.providers).toHaveLength(3);
  });
});
