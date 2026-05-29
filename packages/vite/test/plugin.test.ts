import { describe, it, expect } from 'vitest';
import { flint } from '../src/index.js';

describe('flint() plugin factory', () => {
  it('returns a Vite plugin with the expected name', () => {
    const p = flint();
    expect(p.name).toBe('flint');
  });

  it('runs the config hook early (enforce: pre)', () => {
    const p = flint();
    expect(p.enforce).toBe('pre');
  });

  it('config() disables Vite built-in esbuild (we replace it with SWC)', () => {
    const p = flint();
    expect(p.config).toBeTypeOf('function');
    const result = (p.config as () => { esbuild?: unknown })();
    expect(result.esbuild).toBe(false);
  });

  it('exposes a transform hook for .ts/.tsx files', () => {
    const p = flint();
    expect(p.transform).toBeTypeOf('function');
  });

  it('returns a fresh plugin object on each call (no shared state)', () => {
    const a = flint();
    const b = flint();
    expect(a).not.toBe(b);
  });
});
