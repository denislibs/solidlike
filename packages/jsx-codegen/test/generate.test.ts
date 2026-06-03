import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generate } from '../src/index.js';

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'flint-jsx-codegen-'));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function srcFile(rel: string, contents: string): void {
  const full = join(workDir, 'src', rel);
  mkdirSync(join(workDir, 'src', rel, '..'), { recursive: true });
  writeFileSync(full, contents);
}

describe('generate() — end-to-end', () => {
  it('writes a .d.ts that references discovered components', () => {
    srcFile('card.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'my-card' })
      export class MyCard {}
    `);

    const out = join(workDir, 'flint-jsx.d.ts');
    const r = generate({ src: join(workDir, 'src'), out });

    expect(r.decls).toHaveLength(1);
    expect(r.conflicts.size).toBe(0);
    expect(existsSync(out)).toBe(true);

    const text = readFileSync(out, 'utf8');
    expect(text).toContain('"my-card": MyCard');
    expect(text).toContain('import type { MyCard }');
  });

  it('reports conflicts but still writes the file', () => {
    srcFile('a.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'dup-tag' })
      export class A {}
    `);
    srcFile('b.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'dup-tag' })
      export class B {}
    `);

    const out = join(workDir, 'flint-jsx.d.ts');
    const r = generate({ src: join(workDir, 'src'), out });

    expect(r.conflicts.has('dup-tag')).toBe(true);
    expect(existsSync(out)).toBe(true);
  });

  it('creates intermediate output directories', () => {
    srcFile('x.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'x-tag' })
      export class X {}
    `);

    const out = join(workDir, 'nested', 'dir', 'flint-jsx.d.ts');
    generate({ src: join(workDir, 'src'), out });
    expect(existsSync(out)).toBe(true);
  });

  it('skips node_modules / dist / hidden dirs', () => {
    srcFile('keep.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'keep-it' })
      export class Keep {}
    `);
    // These should NOT be picked up
    srcFile('node_modules/lib/a.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'skip-me' })
      export class Skip {}
    `);
    srcFile('dist/b.ts', `
      import { Component } from '@flint/element';
      @Component({ selector: 'skip-dist' })
      export class Skip2 {}
    `);

    const out = join(workDir, 'flint-jsx.d.ts');
    const r = generate({ src: join(workDir, 'src'), out });

    expect(r.decls.map(d => d.selector).sort()).toEqual(['keep-it']);
  });
});
