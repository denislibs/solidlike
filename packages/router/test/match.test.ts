import { describe, it, expect } from 'vitest';
import { matchRoute } from '../src/match.js';
import type { RouteRecord } from '../src/types.js';

const Stub = class {} as unknown as typeof import('@flint/core').Component;

const routes: RouteRecord[] = [
  {
    path: '/',
    component: Stub,
    children: [
      { path: '', name: 'home', component: Stub },
      { path: 'about', name: 'about', component: Stub },
      {
        path: 'posts',
        component: Stub,
        children: [
          { path: '', name: 'posts.index', component: Stub },
          { path: ':id', name: 'post', component: Stub }
        ]
      }
    ]
  },
  { path: '*', name: '404', component: Stub }
];

describe('matchRoute', () => {
  it('matches root', () => {
    const m = matchRoute(routes, '/');
    expect(m).not.toBeNull();
    expect(m!.params).toEqual({});
    expect(m!.matched.length).toBe(2); // / + ''
    expect(m!.matched[m!.matched.length - 1]!.name).toBe('home');
  });

  it('matches a flat path', () => {
    const m = matchRoute(routes, '/about');
    expect(m!.matched.at(-1)!.name).toBe('about');
  });

  it('matches a nested layout + index', () => {
    const m = matchRoute(routes, '/posts');
    expect(m!.matched.length).toBe(3);
    expect(m!.matched.at(-1)!.name).toBe('posts.index');
  });

  it('captures :id param', () => {
    const m = matchRoute(routes, '/posts/123');
    expect(m!.params).toEqual({ id: '123' });
    expect(m!.matched.at(-1)!.name).toBe('post');
  });

  it('falls back to catch-all for unknown paths', () => {
    const m = matchRoute(routes, '/this/does/not/exist');
    expect(m!.matched.at(-1)!.name).toBe('404');
  });

  it('returns null when there is no catch-all and no match', () => {
    const onlyHome: RouteRecord[] = [{ path: '/', name: 'home', component: Stub }];
    const m = matchRoute(onlyHome, '/missing');
    expect(m).toBeNull();
  });
});
