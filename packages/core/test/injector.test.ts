import { describe, it, expect } from 'vitest';
import { Injector, parseProviders, getRootInjector, getCurrentInjector, setCurrentInjector } from '../src/injector.js';
import { InjectionToken } from '../src/inject.js';

describe('Injector', () => {
  it('caches resolution within same injector', () => {
    class S { id = Math.random(); }
    const inj = new Injector(null, parseProviders([S]));
    expect(inj.get(S)).toBe(inj.get(S));
  });

  it('walks parent when token not found locally', () => {
    class S { tag = 'parent'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, new Map());
    expect(child.get(S).tag).toBe('parent');
  });

  it('child overrides parent', () => {
    class S { tag = 'default'; }
    class S2 extends S { override tag = 'child'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    expect(child.get(S).tag).toBe('child');
    expect(parent.get(S).tag).toBe('default');
  });

  it('useValue returns the literal', () => {
    const TOKEN = new InjectionToken<number>('NUM');
    const inj = new Injector(null, parseProviders([{ provide: TOKEN, useValue: 42 }]));
    expect(inj.get(TOKEN)).toBe(42);
  });

  it('useFactory invokes factory once and caches', () => {
    let count = 0;
    const TOKEN = new InjectionToken<number>('NUM');
    const inj = new Injector(null, parseProviders([{ provide: TOKEN, useFactory: () => ++count }]));
    expect(inj.get(TOKEN)).toBe(1);
    expect(inj.get(TOKEN)).toBe(1);
  });

  it('useExisting delegates to another token', () => {
    class A { tag = 'a'; }
    const ALIAS = new InjectionToken<A>('ALIAS');
    const inj = new Injector(null, parseProviders([A, { provide: ALIAS, useExisting: A }]));
    expect(inj.get(ALIAS)).toBe(inj.get(A));
  });

  it('detects cyclic dependency', () => {
    class A {}
    const inj = new Injector(null, parseProviders([
      { provide: A, useFactory: () => inj.get(A) },
    ]));
    expect(() => inj.get(A)).toThrow(/cyclic/i);
  });

  it('skipSelf walks past current injector', () => {
    class S { tag = 'parent'; }
    class S2 { tag = 'child'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    expect(child.get(S, { skipSelf: true }).tag).toBe('parent');
  });

  it('returns undefined for optional missing token', () => {
    const TOKEN = new InjectionToken<string>('MISSING');
    const inj = new Injector(null, new Map());
    expect(inj.get(TOKEN, { optional: true })).toBeUndefined();
  });

  it('throws for missing non-optional token', () => {
    const TOKEN = new InjectionToken<string>('MISSING');
    const inj = new Injector(null, new Map());
    expect(() => inj.get(TOKEN)).toThrow(/no provider/i);
  });

  it('factory runs in injector that owns it (cycle protection works per-injector)', () => {
    class P { tag = 'p'; }
    const TOKEN = new InjectionToken<string>('T');
    const parent = new Injector(null, parseProviders([
      P,
      { provide: TOKEN, useFactory: () => `wrap:${getCurrentInjector()!.get(P).tag}` },
    ]));
    expect(parent.get(TOKEN)).toBe('wrap:p');
  });
});

describe('currentInjector global', () => {
  it('initially is rootInjector', () => {
    expect(getCurrentInjector()).toBe(getRootInjector());
  });

  it('setCurrentInjector swaps and returns prev', () => {
    const root = getRootInjector();
    const fake = new Injector(null, new Map());
    const prev = setCurrentInjector(fake);
    expect(prev).toBe(root);
    expect(getCurrentInjector()).toBe(fake);
    setCurrentInjector(prev);
    expect(getCurrentInjector()).toBe(root);
  });
});

describe('parseProviders', () => {
  it('shorthand class becomes useClass', () => {
    class S {}
    const m = parseProviders([S]);
    expect(m.get(S)).toEqual({ kind: 'class', cls: S });
  });

  it('useValue', () => {
    const T = new InjectionToken<number>('N');
    const m = parseProviders([{ provide: T, useValue: 7 }]);
    expect(m.get(T)).toEqual({ kind: 'value', value: 7 });
  });

  it('useFactory', () => {
    const T = new InjectionToken<number>('N');
    const fn = () => 7;
    const m = parseProviders([{ provide: T, useFactory: fn }]);
    expect(m.get(T)).toEqual({ kind: 'factory', factory: fn });
  });

  it('useClass', () => {
    class A {} class B {}
    const m = parseProviders([{ provide: A, useClass: B }]);
    expect(m.get(A)).toEqual({ kind: 'class', cls: B });
  });

  it('useExisting', () => {
    class A {} class B {}
    const m = parseProviders([{ provide: A, useExisting: B }]);
    expect(m.get(A)).toEqual({ kind: 'existing', target: B });
  });

  it('later provider for same token wins', () => {
    const T = new InjectionToken<number>('N');
    const m = parseProviders([
      { provide: T, useValue: 1 },
      { provide: T, useValue: 2 },
    ]);
    expect((m.get(T) as { kind: string; value: number }).value).toBe(2);
  });
});
