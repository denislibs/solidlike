import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRouter } from '../src/create-router.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;
const routes: RouteRecord[] = [
  { path: '/', name: 'home', component: Stub },
  { path: '/about', name: 'about', component: Stub }
];

beforeEach(() => { history.replaceState({}, '', '/'); });

describe('scroll restoration', () => {
  it('default behavior: new push scrolls to top', async () => {
    const spy = vi.spyOn(window, 'scrollTo' as keyof Window);
    const r = createRouter(routes);
    await r.push('/about');
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith({ top: 0, left: 0 });
    spy.mockRestore();
  });

  it('custom scrollBehavior is invoked', async () => {
    const calls: Array<[string, string]> = [];
    const r = createRouter(routes, {
      scrollBehavior: (to, from) => {
        calls.push([from.path, to.path]);
        return { top: 100, left: 0 };
      }
    });
    const spy = vi.spyOn(window, 'scrollTo' as keyof Window);
    await r.push('/about');
    await Promise.resolve();
    expect(calls).toEqual([['/', '/about']]);
    expect(spy).toHaveBeenCalledWith({ top: 100, left: 0 });
    spy.mockRestore();
  });

  it('returning false from scrollBehavior skips scrolling', async () => {
    const r = createRouter(routes, { scrollBehavior: () => false });
    const spy = vi.spyOn(window, 'scrollTo' as keyof Window);
    await r.push('/about');
    await Promise.resolve();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
