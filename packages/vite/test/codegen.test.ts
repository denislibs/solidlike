import { describe, it, expect } from 'vitest';
import { resolveCodegen } from '../src/codegen.js';

const ROOT = '/abs/project';

describe('resolveCodegen', () => {
  it('returns null when opt is false (codegen disabled)', () => {
    expect(resolveCodegen(false, ROOT)).toBeNull();
  });

  it('defaults to src + src/flint-jsx.d.ts when opt is true', () => {
    const r = resolveCodegen(true, ROOT);
    expect(r).toEqual({
      src: '/abs/project/src',
      out: '/abs/project/src/flint-jsx.d.ts',
      module: '@flint/core/jsx-runtime',
    });
  });

  it('defaults to src + src/flint-jsx.d.ts when opt is undefined', () => {
    const r = resolveCodegen(undefined, ROOT);
    expect(r?.src).toBe('/abs/project/src');
  });

  it('honours custom src / out / module', () => {
    const r = resolveCodegen(
      { src: 'app', out: 'types/flint.d.ts', module: 'custom-jsx-runtime' },
      ROOT,
    );
    expect(r).toEqual({
      src: '/abs/project/app',
      out: '/abs/project/types/flint.d.ts',
      module: 'custom-jsx-runtime',
    });
  });

  it('absolute paths in options are preserved', () => {
    const r = resolveCodegen({ src: '/elsewhere/src', out: '/elsewhere/out.d.ts' }, ROOT);
    expect(r?.src).toBe('/elsewhere/src');
    expect(r?.out).toBe('/elsewhere/out.d.ts');
  });
});
