import { describe, it, expect, beforeEach } from 'vitest';
import { inject, provideRoot, InjectionToken, __resetInjectionRegistry, __pushInjectionFrame, __popInjectionFrame } from '../src/inject.js';

describe('inject()', () => {
  beforeEach(() => __resetInjectionRegistry());

  it('throws when called outside injection context', () => {
    class Service {}
    expect(() => inject(Service)).toThrow(/field initializers/i);
  });

  it('auto-instantiates a class token with zero-args constructor', () => {
    class Service { greet() { return 'hi'; } }
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const s = inject(Service);
      expect(s).toBeInstanceOf(Service);
      expect(s.greet()).toBe('hi');
    } finally { __popInjectionFrame(frame); }
  });

  it('returns the same singleton on subsequent calls', () => {
    class Service {}
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const a = inject(Service);
      const b = inject(Service);
      expect(a).toBe(b);
    } finally { __popInjectionFrame(frame); }
  });

  it('provideRoot registers a value, inject returns it', () => {
    class Service {}
    const instance = new Service();
    provideRoot(Service, instance);
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      expect(inject(Service)).toBe(instance);
    } finally { __popInjectionFrame(frame); }
  });

  it('provideRoot accepts a factory', () => {
    class Service { constructor(public x: number) {} }
    provideRoot(Service, () => new Service(7));
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      expect(inject(Service).x).toBe(7);
    } finally { __popInjectionFrame(frame); }
  });

  it('throws for InjectionToken without provider', () => {
    const TOKEN = new InjectionToken<string>('CONFIG');
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      expect(() => inject(TOKEN)).toThrow(/no provider/i);
    } finally { __popInjectionFrame(frame); }
  });

  it('returns provided value for InjectionToken', () => {
    const TOKEN = new InjectionToken<string>('CONFIG');
    provideRoot(TOKEN, 'hello');
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      expect(inject(TOKEN)).toBe('hello');
    } finally { __popInjectionFrame(frame); }
  });

  it('provideRoot allows overwrite', () => {
    class Service {}
    const a = new Service();
    const b = new Service();
    provideRoot(Service, a);
    provideRoot(Service, b);
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      expect(inject(Service)).toBe(b);
    } finally { __popInjectionFrame(frame); }
  });

  it('a service can inject another service via field initializer', () => {
    class Inner { tag = 'inner'; }
    class Outer { inner = inject(Inner); }
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const o = inject(Outer);
      expect(o.inner.tag).toBe('inner');
    } finally { __popInjectionFrame(frame); }
  });
});
