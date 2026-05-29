import { describe, it, expect } from 'vitest';
import { flint } from '../src/index.js';
import type { Plugin } from 'vite';

function mainPluginOf(arr: Plugin[]): Plugin {
  const p = arr.find(x => x.name === 'flint');
  if (!p) throw new Error('flint plugin not found in returned array');
  return p;
}

describe('flint() plugin factory', () => {
  it('returns an array of Vite plugins (Vite flattens these)', () => {
    const r = flint();
    expect(Array.isArray(r)).toBe(true);
    expect(r.length).toBeGreaterThan(0);
  });

  it('includes the main "flint" plugin', () => {
    const r = flint();
    expect(r.find(p => p.name === 'flint')).toBeDefined();
  });

  it('runs the main plugin early (enforce: pre)', () => {
    const main = mainPluginOf(flint());
    expect(main.enforce).toBe('pre');
  });

  it('config() disables Vite built-in esbuild (we replace it with SWC)', () => {
    const main = mainPluginOf(flint());
    expect(main.config).toBeTypeOf('function');
    const result = (main.config as () => { esbuild?: unknown })();
    expect(result.esbuild).toBe(false);
  });

  it('exposes a transform hook on the main plugin', () => {
    const main = mainPluginOf(flint());
    expect(main.transform).toBeTypeOf('function');
  });

  it('includes vite-plugin-checker by default (typecheck enabled)', () => {
    const r = flint();
    expect(r.find(p => p.name?.includes('vite-plugin-checker'))).toBeDefined();
  });

  it('omits vite-plugin-checker when typecheck: false', () => {
    const r = flint({ typecheck: false });
    expect(r.find(p => p.name?.includes('vite-plugin-checker'))).toBeUndefined();
  });

  it('returns a fresh array on each call (no shared state)', () => {
    expect(flint()).not.toBe(flint());
  });
});
