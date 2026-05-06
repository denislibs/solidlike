import { describe, it, expect, beforeEach } from 'vitest';
import { __resetInjectionRegistry, inject, __pushInjectionFrame, __popInjectionFrame } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterService } from '../src/router-service.js';

const Stub = class extends HTMLElement {} as unknown as typeof import('@flint/core').Component;
const routes = [{ path: '/', component: Stub }];

describe('RouterService', () => {
  beforeEach(() => __resetInjectionRegistry());

  it('createRouter registers RouterService via provideRoot', () => {
    createRouter(routes);
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const svc = inject(RouterService);
      expect(svc).toBeInstanceOf(RouterService);
      expect(typeof svc.push).toBe('function');
      expect(typeof svc.replace).toBe('function');
      expect(typeof svc.resolve).toBe('function');
      expect(typeof svc.back).toBe('function');
      expect(typeof svc.forward).toBe('function');
      expect(typeof svc.route.peek).toBe('function');
    } finally {
      __popInjectionFrame(frame);
    }
  });

  it('inject(RouterService) returns the same instance on repeated calls', () => {
    createRouter(routes);
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const svc1 = inject(RouterService);
      const svc2 = inject(RouterService);
      expect(svc1).toBe(svc2);
    } finally {
      __popInjectionFrame(frame);
    }
  });

  it('RouterService.route reflects the current route', () => {
    history.replaceState({}, '', '/');
    createRouter(routes);
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const svc = inject(RouterService);
      expect(svc.route.peek().path).toBe('/');
    } finally {
      __popInjectionFrame(frame);
    }
  });
});
