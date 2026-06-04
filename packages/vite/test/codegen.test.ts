import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCodegen, runCodegen } from '../src/codegen.js';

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

describe('runCodegen — JSX static validation', () => {
  function makeProject(files: Record<string, string>) {
    const root = mkdtempSync(join(tmpdir(), 'flint-codegen-'));
    const src = join(root, 'src');
    mkdirSync(src, { recursive: true });
    for (const [name, content] of Object.entries(files)) {
      const path = join(src, name);
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, content);
    }
    return { root, src, cleanup: () => rmSync(root, { recursive: true, force: true }) };
  }

  it('warns when a dashed JSX tag is used without being in imports', () => {
    const { root, src, cleanup } = makeProject({
      'button.tsx': `
        import { Component } from '@flint/element';
        @Component({ selector: 'my-button' })
        export class MyButton {}
      `,
      'app.tsx': `
        import { Component } from '@flint/element';
        @Component({ selector: 'my-app', imports: [] })
        export class MyApp {
          render() {
            return <div><my-button label="x" /></div>;
          }
        }
      `,
    });
    const logs: string[] = [];
    try {
      runCodegen(
        { src, out: join(root, 'flint-jsx.d.ts'), module: '@flint/core/jsx-runtime' },
        (m) => logs.push(m),
      );
    } finally {
      cleanup();
    }
    const all = logs.join('\n');
    expect(all).toMatch(/JSX tag.*without imports declaration/i);
    expect(all).toMatch(/<my-button>.*<my-app>.*add MyButton/);
  });

  it('stays quiet when every dashed JSX tag is in imports', () => {
    const { root, src, cleanup } = makeProject({
      'button.tsx': `
        import { Component } from '@flint/element';
        @Component({ selector: 'my-button' })
        export class MyButton {}
      `,
      'app.tsx': `
        import { Component } from '@flint/element';
        import { MyButton } from './button.js';
        @Component({ selector: 'my-app', imports: [MyButton] })
        export class MyApp {
          render() { return <my-button label="x" />; }
        }
      `,
    });
    const logs: string[] = [];
    try {
      runCodegen(
        { src, out: join(root, 'flint-jsx.d.ts'), module: '@flint/core/jsx-runtime' },
        (m) => logs.push(m),
      );
    } finally {
      cleanup();
    }
    expect(logs.join('\n')).not.toMatch(/without imports declaration/i);
  });
});
