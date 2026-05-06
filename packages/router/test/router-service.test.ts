import { describe, it, expect, beforeEach } from 'vitest';
import { inject, setCurrentInjector, getRootInjector } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterService } from '../src/router-service.js';

const Stub = class extends HTMLElement {} as unknown as typeof import('@flint/core').Component;
const routes = [{ path: '/', component: Stub }];

function resetRoot(): void {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
}

describe('RouterService', () => {
  beforeEach(() => resetRoot());

  it('createRouter registers RouterService via provideRoot', () => {
    createRouter(routes);
    const svc = inject(RouterService);
    expect(svc).toBeInstanceOf(RouterService);
    expect(typeof svc.push).toBe('function');
    expect(typeof svc.replace).toBe('function');
    expect(typeof svc.resolve).toBe('function');
    expect(typeof svc.back).toBe('function');
    expect(typeof svc.forward).toBe('function');
    expect(typeof svc.route.peek).toBe('function');
  });

  it('inject(RouterService) returns the same instance on repeated calls', () => {
    createRouter(routes);
    const svc1 = inject(RouterService);
    const svc2 = inject(RouterService);
    expect(svc1).toBe(svc2);
  });

  it('RouterService.route reflects the current route', () => {
    history.replaceState({}, '', '/');
    createRouter(routes);
    const svc = inject(RouterService);
    expect(svc.route.peek().path).toBe('/');
  });
});
