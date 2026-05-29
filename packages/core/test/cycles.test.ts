import { describe, it, expect, beforeEach } from 'vitest';
import { inject, forwardRef, InjectionToken } from '../src/inject.js';
import {
  Injector,
  parseProviders,
  setCurrentInjector,
  getRootInjector,
} from '../src/injector.js';

beforeEach(() => {
  // Reset root injector + currentInjector between tests so module-level cache
  // doesn't leak across cases.
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

describe('cycle detection — error path', () => {
  it('throws with the full path A → B → A on direct cycle via factories', () => {
    class A {}
    class B {}
    const inj = new Injector(null, parseProviders([
      { provide: A, useFactory: () => inj.get(B) },
      { provide: B, useFactory: () => inj.get(A) },
    ]));
    expect(() => inj.get(A)).toThrow(/cyclic DI: A → B → A/);
  });

  it('throws with the full chain on a 3-step cycle', () => {
    class A {} class B {} class C {}
    const inj = new Injector(null, parseProviders([
      { provide: A, useFactory: () => inj.get(B) },
      { provide: B, useFactory: () => inj.get(C) },
      { provide: C, useFactory: () => inj.get(A) },
    ]));
    expect(() => inj.get(A)).toThrow(/cyclic DI: A → B → C → A/);
  });

  it('detects useExisting cycle with full path', () => {
    class A {} class B {}
    const inj = new Injector(null, parseProviders([
      { provide: A, useExisting: B },
      { provide: B, useExisting: A },
    ]));
    expect(() => inj.get(A)).toThrow(/cyclic DI: A → B → A/);
  });

  it('detects cross-injector cycle (parent ↔ child via factory)', () => {
    class A {} class B {}
    let parent: Injector;
    let child: Injector;
    parent = new Injector(null, parseProviders([
      { provide: A, useFactory: () => child!.get(B) },
    ]));
    child = new Injector(parent, parseProviders([
      { provide: B, useFactory: () => parent.get(A) },
    ]));
    expect(() => child.get(B)).toThrow(/cyclic DI:/);
  });

  it('mentions forwardRef in the error suggestion', () => {
    class A {} class B {}
    const inj = new Injector(null, parseProviders([
      { provide: A, useFactory: () => inj.get(B) },
      { provide: B, useFactory: () => inj.get(A) },
    ]));
    expect(() => inj.get(A)).toThrow(/forwardRef/);
  });
});

describe('cycle detection — non-cycles must still pass', () => {
  it('linear chain A → B → C resolves', () => {
    class C { tag = 'c'; }
    class B { c = inject(C); }
    class A { b = inject(B); }
    const inj = new Injector(null, parseProviders([A, B, C]));
    setCurrentInjector(inj);
    const a = inj.get(A);
    expect(a.b.c.tag).toBe('c');
  });

  it('resolving the same token twice in sequence is not a cycle', () => {
    class S { id = Math.random(); }
    const inj = new Injector(null, parseProviders([S]));
    const a = inj.get(S);
    const b = inj.get(S);
    expect(a).toBe(b);
  });

  it('parent + child with same token is not a cycle', () => {
    class S { tag = 'parent'; }
    class S2 { tag = 'child'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    expect(parent.get(S).tag).toBe('parent');
    expect(child.get(S).tag).toBe('child');
  });
});

describe('rootFallback cycle detection', () => {
  it('throws cyclic DI instead of recursing infinitely for fallback classes', () => {
    class A { b = inject(B); }
    class B { a = inject(A); }
    expect(() => inject(A)).toThrow(/cyclic DI: A → B → A/);
  });

  it('throws cyclic DI for InjectionToken root factories that recurse', () => {
    const T1: InjectionToken<unknown> = new InjectionToken<unknown>('T1', {
      providedIn: 'root',
      factory: () => inject(T2),
    });
    const T2: InjectionToken<unknown> = new InjectionToken<unknown>('T2', {
      providedIn: 'root',
      factory: () => inject(T1),
    });
    expect(() => inject(T1)).toThrow(/cyclic DI: T1 → T2 → T1/);
  });
});

describe('forwardRef breaks cycles', () => {
  it('breaks A ↔ B cycle when A uses forwardRef(B)', () => {
    // A injects B via forwardRef, so B is resolved lazily on first access.
    class A {
      b = inject(forwardRef(() => B));
      callB(): string { return this.b.greet(); }
    }
    class B {
      a = inject(A);
      greet(): string { return 'hi from B (A.tag=' + this.a.tag + ')'; }
      get tag(): string { return 'B'; }
    }
    // Apply override on A to add `tag` for the assertion:
    (A.prototype as { tag?: string }).tag = 'A';

    const inj = new Injector(null, parseProviders([A, B]));
    setCurrentInjector(inj);

    const a = inj.get(A);
    expect(a.callB()).toBe('hi from B (A.tag=A)');
  });

  it('proxy auto-binds methods so `this` is the real instance', () => {
    class Service {
      private _val = 42;
      getVal(): number { return this._val; }
    }
    class Consumer {
      svc = inject(forwardRef(() => Service));
    }

    const inj = new Injector(null, parseProviders([Service, Consumer]));
    setCurrentInjector(inj);

    const c = inj.get(Consumer);
    // Detach the method from the proxy — should still work because the proxy
    // bound it to the real instance.
    const fn = c.svc.getVal;
    expect(fn()).toBe(42);
  });

  it('proxy supports property reads and writes', () => {
    class Counter { n = 0; }
    class Holder { c = inject(forwardRef(() => Counter)); }

    const inj = new Injector(null, parseProviders([Counter, Holder]));
    setCurrentInjector(inj);

    const h = inj.get(Holder);
    expect(h.c.n).toBe(0);
    h.c.n = 5;
    expect(h.c.n).toBe(5);
    // Real instance was mutated, not the proxy:
    expect(inj.get(Counter).n).toBe(5);
  });

  it('forwardRef does NOT trigger resolve until first access', () => {
    let bResolved = false;
    class B {
      constructor() { bResolved = true; }
    }
    class A {
      b = inject(forwardRef(() => B));
    }

    const inj = new Injector(null, parseProviders([A, B]));
    setCurrentInjector(inj);

    inj.get(A);
    expect(bResolved).toBe(false); // A was constructed without resolving B
  });
});

describe('OnDestroy lifecycle for services', () => {
  it('calls onDestroy() on cached service instances when injector disposes', () => {
    let destroyed = false;
    class Realtime {
      onDestroy(): void { destroyed = true; }
    }
    const inj = new Injector(null, parseProviders([Realtime]));
    inj.get(Realtime); // instantiate + cache
    inj.dispose();
    expect(destroyed).toBe(true);
  });

  it('continues disposing other services if one onDestroy throws', () => {
    const calls: string[] = [];
    class A { onDestroy(): void { calls.push('A'); throw new Error('A blew up'); } }
    class B { onDestroy(): void { calls.push('B'); } }
    const inj = new Injector(null, parseProviders([A, B]));
    inj.get(A); inj.get(B);
    inj.dispose();
    expect(calls).toContain('A');
    expect(calls).toContain('B');
  });
});
