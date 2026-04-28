import { describe, it, expect } from 'vitest';
import { context } from '../src/context.js';
import { Component } from '../src/component.js';
import { html } from '../src/template.js';
import { define } from '../src/define.js';
import { signal as makeSignal, derived, untrack } from '../src/signal.js';

describe('context() factory', () => {
  it('creates a token with name', () => {
    const t = context<string>('theme');
    expect(t._name).toBe('theme');
    expect(t._hasDefault).toBe(false);
  });

  it('records default value when provided', () => {
    const t = context<string>('theme', 'light');
    expect(t._hasDefault).toBe(true);
    expect(t._default).toBe('light');
  });

  it('two calls with same name produce different tokens', () => {
    const a = context<string>('theme');
    const b = context<string>('theme');
    expect(a).not.toBe(b);
  });
});

describe('useContext (default only, no provider)', () => {
  it('returns a Signal with the default value when no provider is found', () => {
    const ThemeContext = context<string>('theme', 'light');
    class Stub extends Component {
      static override tagName = 'flint-ctx-stub-1';
      theme = this.useContext(ThemeContext);
      protected override render() { return html`<div></div>`; }
    }
    define(Stub);
    const el = new Stub();
    document.body.appendChild(el);
    expect(el.theme.peek()).toBe('light');
    el.remove();
  });

  it('returns Signal<T | undefined> when no default and no provider', () => {
    const NoDefault = context<string>('no-default');
    class Stub extends Component {
      static override tagName = 'flint-ctx-stub-2';
      val = this.useContext(NoDefault);
      protected override render() { return html`<div></div>`; }
    }
    define(Stub);
    const el = new Stub();
    document.body.appendChild(el);
    expect(el.val.peek()).toBeUndefined();
    el.remove();
  });
});

describe('provide / useContext same-tree resolution', () => {
  it('consumer finds provider registered in parent constructor', async () => {
    const ThemeContext = context<string>('theme', 'light');

    class Child extends Component {
      static override tagName = 'flint-ctx-child-1';
      theme = this.useContext(ThemeContext);
      protected override render() { return html`<span>${this.theme}</span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-parent-1';
      themeSignal = makeSignal('dark');
      constructor() {
        super();
        this.provide(ThemeContext, this.themeSignal);
      }
      protected override render() { return html`<flint-ctx-child-1></flint-ctx-child-1>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-1') as Child;
    expect(child.theme.peek()).toBe('dark');
    el.remove();
  });

  it('provide accepts plain value (wraps in signal internally)', async () => {
    const T = context<number>('n', 0);

    class Child extends Component {
      static override tagName = 'flint-ctx-child-2';
      n = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-parent-2';
      constructor() { super(); this.provide(T, 42); }
      protected override render() { return html`<flint-ctx-child-2></flint-ctx-child-2>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-2') as Child;
    expect(child.n.peek()).toBe(42);
    el.remove();
  });
});

describe('provide after consumer mounted (bidirectional)', () => {
  it('provider in onMount: consumer reactively gets the value', async () => {
    const T = context<string>('t', 'default');

    class Child extends Component {
      static override tagName = 'flint-ctx-child-3';
      v = this.useContext(T);
      protected override render() { return html`<span>${this.v}</span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-parent-3';
      sig = makeSignal('provided');
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-child-3></flint-ctx-child-3>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-3') as Child;
    expect(child.v.peek()).toBe('provided');
    el.remove();
  });

  it('provider mutates its signal: consumer sees new value', async () => {
    const T = context<string>('t', 'default');

    class Child extends Component {
      static override tagName = 'flint-ctx-child-4';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-parent-4';
      sig = makeSignal('first');
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-child-4></flint-ctx-child-4>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-4') as Child;
    expect(child.v.peek()).toBe('first');
    el.sig.value = 'second';
    await Promise.resolve();
    expect(child.v.peek()).toBe('second');
    el.remove();
  });
});

describe('multiple providers — nearest wins', () => {
  it('inner provider overrides outer for descendants', async () => {
    const T = context<string>('layered', 'default');

    class Leaf extends Component {
      static override tagName = 'flint-ctx-leaf';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Leaf);

    class Inner extends Component {
      static override tagName = 'flint-ctx-inner';
      protected override onMount(): void { this.provide(T, 'inner'); }
      protected override render() { return html`<flint-ctx-leaf></flint-ctx-leaf>`; }
    }
    define(Inner);

    class Outer extends Component {
      static override tagName = 'flint-ctx-outer';
      protected override onMount(): void { this.provide(T, 'outer'); }
      protected override render() { return html`<flint-ctx-inner></flint-ctx-inner>`; }
    }
    define(Outer);

    const el = new Outer();
    document.body.appendChild(el);
    await Promise.resolve();
    const inner = el.shadowRoot!.querySelector('flint-ctx-inner') as Inner;
    const leaf = inner.shadowRoot!.querySelector('flint-ctx-leaf') as Leaf;
    expect(leaf.v.peek()).toBe('inner');
    el.remove();
  });
});

describe('context disposal', () => {
  it('consumer disconnect disposes provider subscription', async () => {
    const T = context<string>('t', 'default');

    class Child extends Component {
      static override tagName = 'flint-ctx-child-disp';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-parent-disp';
      sig = makeSignal('a');
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-child-disp></flint-ctx-child-disp>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-disp') as Child;
    expect(child.v.peek()).toBe('a');

    child.remove();

    el.sig.value = 'b';
    await Promise.resolve();
    expect(child.v.peek()).toBe('a');

    el.remove();
  });
});

describe('context with custom-equals provider', () => {
  it('does not infinite-loop when provider uses structural equals', async () => {
    const T = context<{ n: number }>('eq', { n: 0 });
    const deepEq = (a: { n: number }, b: { n: number }) => a.n === b.n;

    class Child extends Component {
      static override tagName = 'flint-ctx-eq-child';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-eq-parent';
      sig = makeSignal({ n: 1 }, { equals: deepEq });
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-eq-child></flint-ctx-eq-child>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-eq-child') as Child;
    expect(child.v.peek().n).toBe(1);

    // mutate the consumer-side signal with a structurally-equal value:
    // provider's deepEq says they're equal → no notify back
    child.v.value = { n: 1 };
    await Promise.resolve();
    expect(child.v.peek().n).toBe(1);
    expect(el.sig.peek().n).toBe(1);

    // mutate with a different value:
    child.v.value = { n: 5 };
    await Promise.resolve();
    expect(el.sig.peek().n).toBe(5);
    expect(child.v.peek().n).toBe(5);

    el.remove();
  });
});

describe('context regression tests', () => {
  it('late provider for token without default updates consumer from undefined to value', async () => {
    const T = context<string>('late-no-default');

    class Child extends Component {
      static override tagName = 'flint-ctx-late-child';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-late-parent';
      protected override onMount(): void { this.provide(T, 'arrived'); }
      protected override render() { return html`<flint-ctx-late-child></flint-ctx-late-child>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-late-child') as Child;
    expect(child.v.peek()).toBe('arrived');
    el.remove();
  });

  it('derived provider does not crash on consumer write attempt', async () => {
    const T = context<number>('derived-prov', 0);

    class Child extends Component {
      static override tagName = 'flint-ctx-derived-child';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-derived-parent';
      base = makeSignal(10);
      computed = derived(() => this.base.value * 2);
      protected override onMount(): void { this.provide(T, this.computed); }
      protected override render() { return html`<flint-ctx-derived-child></flint-ctx-derived-child>`; }
    }
    define(Parent);

    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-derived-child') as Child;
    expect(child.v.peek()).toBe(20);
    // Consumer write should NOT throw; should be silently ignored:
    expect(() => { child.v.value = 999; }).not.toThrow();
    // Mutating base propagates:
    el.base.value = 50;
    await Promise.resolve();
    expect(child.v.peek()).toBe(100);
    el.remove();
  });

  it('provider unmount: consumer falls back to default if no upstream provider', async () => {
    const T = context<string>('unmount-test', 'default');

    class Child extends Component {
      static override tagName = 'flint-ctx-unmount-child';
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    define(Child);

    class Parent extends Component {
      static override tagName = 'flint-ctx-unmount-parent';
      protected override onMount(): void { this.provide(T, 'parent-value'); }
      protected override render() { return html`<flint-ctx-unmount-child></flint-ctx-unmount-child>`; }
    }
    define(Parent);

    // Stage the parent + child first:
    const el = new Parent();
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-unmount-child') as Child;
    expect(child.v.peek()).toBe('parent-value');

    // Move child OUT of the parent (so re-resolve has no upstream provider):
    document.body.appendChild(child);
    // Now disconnect the parent — provider-removed broadcast should reach the child:
    el.remove();
    await Promise.resolve();
    expect(child.v.peek()).toBe('default');

    child.remove();
  });

  it('untrack works inside derived', () => {
    const a = makeSignal(1);
    const b = makeSignal(100);
    const d = derived(() => a.value + untrack(() => b.value));
    expect(d.peek()).toBe(101);
    b.value = 200;
    // d's deps: only a. b should not have triggered recompute.
    expect(d.peek()).toBe(101);
    a.value = 2;
    expect(d.peek()).toBe(202); // recomputes; b is now 200
  });
});
