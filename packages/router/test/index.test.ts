import { describe, it, expect } from 'vitest';
import * as router from '../src/index.js';

describe('public API', () => {
  it('exports the documented surface', () => {
    expect(typeof router.createRouter).toBe('function');
    expect(typeof router.RouterContext).toBe('object');
    expect(typeof router.RouteContext).toBe('object');
    expect(typeof router.RouterOutlet).toBe('function');
    expect(typeof router.RouterLink).toBe('function');
  });
});
