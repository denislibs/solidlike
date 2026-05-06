import { describe, it, expect } from 'vitest';
import * as Router from '../src/index.js';

describe('public API', () => {
  it('exports new surface', () => {
    expect(typeof Router.createRouter).toBe('function');
    expect(typeof Router.RouterService).toBe('function');
    expect(typeof Router.RouterOutlet).toBe('function');
    expect(typeof Router.RouterLink).toBe('function');
    expect(typeof Router.OutletDepthContext).toBe('object'); // context tokens are objects
  });

  it('does not export removed contexts', () => {
    expect((Router as any).RouterContext).toBeUndefined();
    expect((Router as any).RouteContext).toBeUndefined();
  });
});
