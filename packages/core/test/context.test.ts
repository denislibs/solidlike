import { describe, it, expect } from 'vitest';
import { context } from '../src/context.js';
import { Component } from '../src/component.js';
import { Component as Decorator } from '../src/decorator.js';
import { html } from '../src/template.js';
import { signal as makeSignal, derived, untrack } from '../src/signal.js';

const flushMicrotasks = () => new Promise<void>((r) => queueMicrotask(() => r()));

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
  it('returns a Signal with the default value when no provider is found', async () => {
    const ThemeContext = context<string>('theme', 'light');
    @Decorator({ selector: 'flint-ctx-stub-1' })
    class Stub extends Component {
      theme = this.useContext(ThemeContext);
      protected override render() { return html`<div></div>`; }
    }
    void Stub;
    await flushMicrotasks();

    const el = document.createElement('flint-ctx-stub-1') as Stub;
    document.body.appendChild(el);
    expect(el.theme.peek()).toBe('light');
    el.remove();
  });

  it('returns Signal<T | undefined> when no default and no provider', async () => {
    const NoDefault = context<string>('no-default');
    @Decorator({ selector: 'flint-ctx-stub-2' })
    class Stub extends Component {
      val = this.useContext(NoDefault);
      protected override render() { return html`<div></div>`; }
    }
    void Stub;
    await flushMicrotasks();

    const el = document.createElement('flint-ctx-stub-2') as Stub;
    document.body.appendChild(el);
    expect(el.val.peek()).toBeUndefined();
    el.remove();
  });
});

describe('provide / useContext same-tree resolution', () => {
  it('consumer finds provider registered in parent constructor', async () => {
    const ThemeContext = context<string>('theme', 'light');

    @Decorator({ selector: 'flint-ctx-child-1' })
    class Child extends Component {
      theme = this.useContext(ThemeContext);
      protected override render() { return html`<span>${this.theme}</span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-parent-1' })
    class Parent extends Component {
      themeSignal = makeSignal('dark');
      constructor() {
        super();
        this.provide(ThemeContext, this.themeSignal);
      }
      protected override render() { return html`<flint-ctx-child-1></flint-ctx-child-1>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-parent-1') as Parent;
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-1') as Child;
    expect(child.theme.peek()).toBe('dark');
    el.remove();
  });

  it('provide accepts plain value (wraps in signal internally)', async () => {
    const T = context<number>('n', 0);

    @Decorator({ selector: 'flint-ctx-child-2' })
    class Child extends Component {
      n = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-parent-2' })
    class Parent extends Component {
      constructor() { super(); this.provide(T, 42); }
      protected override render() { return html`<flint-ctx-child-2></flint-ctx-child-2>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-parent-2') as Parent;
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

    @Decorator({ selector: 'flint-ctx-child-3' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span>${this.v}</span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-parent-3' })
    class Parent extends Component {
      sig = makeSignal('provided');
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-child-3></flint-ctx-child-3>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-parent-3') as Parent;
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-child-3') as Child;
    expect(child.v.peek()).toBe('provided');
    el.remove();
  });

  it('provider mutates its signal: consumer sees new value', async () => {
    const T = context<string>('t', 'default');

    @Decorator({ selector: 'flint-ctx-child-4' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-parent-4' })
    class Parent extends Component {
      sig = makeSignal('first');
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-child-4></flint-ctx-child-4>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-parent-4') as Parent;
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

    @Decorator({ selector: 'flint-ctx-leaf' })
    class Leaf extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Leaf;

    @Decorator({ selector: 'flint-ctx-inner' })
    class Inner extends Component {
      protected override onMount(): void { this.provide(T, 'inner'); }
      protected override render() { return html`<flint-ctx-leaf></flint-ctx-leaf>`; }
    }
    void Inner;

    @Decorator({ selector: 'flint-ctx-outer' })
    class Outer extends Component {
      protected override onMount(): void { this.provide(T, 'outer'); }
      protected override render() { return html`<flint-ctx-inner></flint-ctx-inner>`; }
    }
    void Outer;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-outer') as Outer;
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

    @Decorator({ selector: 'flint-ctx-child-disp' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-parent-disp' })
    class Parent extends Component {
      sig = makeSignal('a');
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-child-disp></flint-ctx-child-disp>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-parent-disp') as Parent;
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

    @Decorator({ selector: 'flint-ctx-eq-child' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-eq-parent' })
    class Parent extends Component {
      sig = makeSignal({ n: 1 }, { equals: deepEq });
      protected override onMount(): void { this.provide(T, this.sig); }
      protected override render() { return html`<flint-ctx-eq-child></flint-ctx-eq-child>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-eq-parent') as Parent;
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

    @Decorator({ selector: 'flint-ctx-late-child' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-late-parent' })
    class Parent extends Component {
      protected override onMount(): void { this.provide(T, 'arrived'); }
      protected override render() { return html`<flint-ctx-late-child></flint-ctx-late-child>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-late-parent') as Parent;
    document.body.appendChild(el);
    await Promise.resolve();
    const child = el.shadowRoot!.querySelector('flint-ctx-late-child') as Child;
    expect(child.v.peek()).toBe('arrived');
    el.remove();
  });

  it('derived provider does not crash on consumer write attempt', async () => {
    const T = context<number>('derived-prov', 0);

    @Decorator({ selector: 'flint-ctx-derived-child' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-derived-parent' })
    class Parent extends Component {
      base = makeSignal(10);
      computed = derived(() => this.base.value * 2);
      protected override onMount(): void { this.provide(T, this.computed); }
      protected override render() { return html`<flint-ctx-derived-child></flint-ctx-derived-child>`; }
    }
    void Parent;

    await flushMicrotasks();
    const el = document.createElement('flint-ctx-derived-parent') as Parent;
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

    @Decorator({ selector: 'flint-ctx-unmount-child' })
    class Child extends Component {
      v = this.useContext(T);
      protected override render() { return html`<span></span>`; }
    }
    void Child;

    @Decorator({ selector: 'flint-ctx-unmount-parent' })
    class Parent extends Component {
      protected override onMount(): void { this.provide(T, 'parent-value'); }
      protected override render() { return html`<flint-ctx-unmount-child></flint-ctx-unmount-child>`; }
    }
    void Parent;

    // Stage the parent + child first:
    await flushMicrotasks();
    const el = document.createElement('flint-ctx-unmount-parent') as Parent;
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
