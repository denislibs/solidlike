import { describe, it, expect, beforeEach } from 'vitest';
import {
  inject,
  runInInjectionContext,
  InjectionToken,
} from '../src/inject.js';
import {
  Injector,
  parseProviders,
  getRootInjector,
  setCurrentInjector,
} from '../src/injector.js';

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

describe('runInInjectionContext', () => {
  it('runs fn with the given injector active and returns its value', () => {
    class S { tag = 'inside'; }
    const inj = new Injector(null, parseProviders([S]));
    const out = runInInjectionContext(inj, () => inject(S));
    expect(out.tag).toBe('inside');
  });

  it('restores the previous injector after fn returns', () => {
    const root = getRootInjector();
    const inj = new Injector(null, new Map());
    runInInjectionContext(inj, () => {});
    // Read-without-mutating: swap to null, observe what was there, swap back.
    const after = setCurrentInjector(null);
    setCurrentInjector(after);
    expect(after).toBe(root);
  });

  it('restores the previous injector even when fn throws', () => {
    const root = getRootInjector();
    const inj = new Injector(null, new Map());
    expect(() =>
      runInInjectionContext(inj, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    const after = setCurrentInjector(null);
    setCurrentInjector(after);
    expect(after).toBe(root);
  });

  it('nests correctly', () => {
    class S { id = 0; }
    const outer = new Injector(null, parseProviders([{ provide: S, useFactory: () => ({ id: 1 }) }]));
    const inner = new Injector(null, parseProviders([{ provide: S, useFactory: () => ({ id: 2 }) }]));
    const result = runInInjectionContext(outer, () => {
      const o = inject(S);
      const i = runInInjectionContext(inner, () => inject(S));
      const o2 = inject(S);
      return [o.id, i.id, o2.id];
    });
    expect(result).toEqual([1, 2, 1]);
  });

  it('lets a service be exercised outside a component (test scenario)', () => {
    class Counter {
      n = 0;
      tick() { this.n++; }
    }
    class Doubler {
      #c = inject(Counter);
      result() { this.#c.tick(); return this.#c.n * 2; }
    }
    const inj = new Injector(null, parseProviders([Counter, Doubler]));
    const out = runInInjectionContext(inj, () => {
      const d = inject(Doubler);
      return d.result() + d.result();
    });
    expect(out).toBe(2 + 4); // n becomes 1 then 2
  });
});

describe('multi-providers', () => {
  const TOKEN = new InjectionToken<string[]>('PLUGINS');

  it('aggregates several multi values for the same token into an array', () => {
    const inj = new Injector(null, parseProviders([
      { provide: TOKEN, useValue: 'a', multi: true },
      { provide: TOKEN, useValue: 'b', multi: true },
      { provide: TOKEN, useValue: 'c', multi: true },
    ]));
    expect(inj.get(TOKEN)).toEqual(['a', 'b', 'c']);
  });

  it('preserves declaration order', () => {
    const inj = new Injector(null, parseProviders([
      { provide: TOKEN, useValue: 'second', multi: true },
      { provide: TOKEN, useValue: 'first',  multi: true },
    ]));
    expect(inj.get(TOKEN)).toEqual(['second', 'first']);
  });

  it('single multi provider still returns an array (1 element)', () => {
    const inj = new Injector(null, parseProviders([
      { provide: TOKEN, useValue: 'only', multi: true },
    ]));
    expect(inj.get(TOKEN)).toEqual(['only']);
  });

  it('supports useClass / useFactory / useExisting / useValue mixed in multi', () => {
    class A { tag = 'A'; }
    class B { tag = 'B'; }
    class C { tag = 'C'; }
    const ALIAS = new InjectionToken<C>('ALIAS');

    const T = new InjectionToken<Array<{ tag: string }>>('THINGS');
    const inj = new Injector(null, parseProviders([
      C,
      { provide: ALIAS, useExisting: C },
      { provide: T, useClass: A, multi: true },
      { provide: T, useValue: { tag: 'literal' }, multi: true },
      { provide: T, useFactory: () => new B(), multi: true },
      { provide: T, useExisting: ALIAS, multi: true },
    ]));
    const out = inj.get(T);
    expect(out.map(x => x.tag)).toEqual(['A', 'literal', 'B', 'C']);
  });

  it('throws when mixing multi+single for the same token (multi first)', () => {
    expect(() =>
      parseProviders([
        { provide: TOKEN, useValue: 'a', multi: true },
        { provide: TOKEN, useValue: 'b' }, // not multi
      ]),
    ).toThrow(/both multi and single/);
  });

  it('throws when mixing multi+single for the same token (single first)', () => {
    expect(() =>
      parseProviders([
        { provide: TOKEN, useValue: 'a' },
        { provide: TOKEN, useValue: 'b', multi: true },
      ]),
    ).toThrow(/both multi and single/);
  });

  it('does NOT merge multi providers across parent + child injectors', () => {
    // Angular semantics: child overrides parent — child's multi list is what
    // you get when resolving from the child. Parent retains its own list.
    const parent = new Injector(null, parseProviders([
      { provide: TOKEN, useValue: 'parent-a', multi: true },
      { provide: TOKEN, useValue: 'parent-b', multi: true },
    ]));
    const child = new Injector(parent, parseProviders([
      { provide: TOKEN, useValue: 'child-only', multi: true },
    ]));
    expect(parent.get(TOKEN)).toEqual(['parent-a', 'parent-b']);
    expect(child.get(TOKEN)).toEqual(['child-only']);
  });

  it('caches the resolved array (same reference on repeated get)', () => {
    const inj = new Injector(null, parseProviders([
      { provide: TOKEN, useValue: 'a', multi: true },
      { provide: TOKEN, useValue: 'b', multi: true },
    ]));
    expect(inj.get(TOKEN)).toBe(inj.get(TOKEN));
  });

  it('classic interceptor / plugin pattern', () => {
    interface Interceptor { name: string; }
    const INTERCEPTORS = new InjectionToken<Interceptor[]>('INTERCEPTORS');

    class AuthInt implements Interceptor { name = 'auth'; }
    class LoggingInt implements Interceptor { name = 'log'; }

    class HttpClient {
      interceptors = inject(INTERCEPTORS);
    }

    const inj = new Injector(null, parseProviders([
      HttpClient,
      { provide: INTERCEPTORS, useClass: AuthInt,    multi: true },
      { provide: INTERCEPTORS, useClass: LoggingInt, multi: true },
    ]));
    const client = runInInjectionContext(inj, () => inject(HttpClient));
    expect(client.interceptors.map(i => i.name)).toEqual(['auth', 'log']);
  });

  it('optional inject returns undefined (and consumer can `?? []`) when token has no providers', () => {
    const inj = new Injector(null, new Map());
    expect(inj.get(TOKEN, { optional: true })).toBeUndefined();
  });
});
