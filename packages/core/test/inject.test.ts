import { describe, it, expect, beforeEach } from 'vitest';
import { inject, provideRoot, InjectionToken } from '../src/inject.js';
import { Injector, parseProviders, setCurrentInjector, getRootInjector } from '../src/injector.js';

beforeEach(() => {
  // reset root injector cache and currentInjector to root
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

describe('inject()', () => {
  it('throws when called outside an injection context', () => {
    setCurrentInjector(null);
    class S {}
    expect(() => inject(S)).toThrow(/injection context/i);
  });

  it('auto-instantiates class with no providers from root', () => {
    class S { tag = 'auto'; }
    expect(inject(S).tag).toBe('auto');
  });

  it('returns same root singleton', () => {
    class S {}
    expect(inject(S)).toBe(inject(S));
  });

  it('provideRoot registers a value', () => {
    class S {}
    const i = new S();
    provideRoot(S, i);
    expect(inject(S)).toBe(i);
  });

  it('provideRoot accepts a factory', () => {
    class S { constructor(public x: number) {} }
    provideRoot(S, () => new S(7));
    expect(inject(S).x).toBe(7);
  });

  it('hierarchical: child injector overrides root', () => {
    class S { tag = 'root'; }
    provideRoot(S, { tag: 'root' } as S);
    class S2 { tag = 'child'; }
    const child = new Injector(getRootInjector(), parseProviders([{ provide: S, useClass: S2 }]));
    setCurrentInjector(child);
    expect(inject(S).tag).toBe('child');
  });

  it('optional returns undefined for missing token', () => {
    const TOKEN = new InjectionToken<string>('OPT');
    expect(inject(TOKEN, { optional: true })).toBeUndefined();
  });

  it('optional throws when token not optional', () => {
    const TOKEN = new InjectionToken<string>('REQ');
    expect(() => inject(TOKEN)).toThrow(/no provider/i);
  });

  it('skipSelf walks past current injector', () => {
    class S { tag = 'parent'; }
    class S2 { tag = 'child'; }
    const parent = new Injector(getRootInjector(), parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    setCurrentInjector(child);
    expect(inject(S, { skipSelf: true }).tag).toBe('parent');
  });

  it('InjectionToken with providedIn:root + factory auto-resolves', () => {
    const TOKEN = new InjectionToken<string>('T', { providedIn: 'root', factory: () => 'hello' });
    expect(inject(TOKEN)).toBe('hello');
    expect(inject(TOKEN)).toBe('hello'); // cached
  });

  it('InjectionToken without provider+factory throws', () => {
    const TOKEN = new InjectionToken<string>('NOFACT');
    expect(() => inject(TOKEN)).toThrow(/no provider/i);
  });
});
