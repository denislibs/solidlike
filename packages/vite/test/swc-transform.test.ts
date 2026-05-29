import { describe, it, expect } from 'vitest';
import { transformWithSwc } from '../src/swc-transform.js';

describe('transformWithSwc', () => {
  it('compiles Stage-3 decorators (which esbuild cannot)', async () => {
    const src = `
      function Component(_opts: object) {
        return function (target: unknown, _ctx: ClassDecoratorContext) { return target; };
      }
      @Component({ selector: 'x-y' })
      export class X {}
    `;
    const out = await transformWithSwc({ source: src, filename: 'in.ts', isProd: false });
    // The @Component decorator MUST be lowered to a runtime call — no `@` syntax left.
    expect(out.code).not.toMatch(/^\s*@Component/m);
    expect(out.code).toContain('Component');
  });

  it('compiles JSX with automatic runtime pointing at @flint/core', async () => {
    const src = `export const x = <div class="a">hi</div>;`;
    const out = await transformWithSwc({ source: src, filename: 'in.tsx', isProd: false });
    expect(out.code).toContain('@flint/core/jsx-dev-runtime');
  });

  it('uses prod jsx-runtime (no dev wrapper) when isProd is true', async () => {
    const src = `export const x = <div>hi</div>;`;
    const out = await transformWithSwc({ source: src, filename: 'in.tsx', isProd: true });
    expect(out.code).toContain('@flint/core/jsx-runtime');
    expect(out.code).not.toContain('jsx-dev-runtime');
  });

  it('keeps `import type` stripped (TypeScript-only syntax)', async () => {
    const src = `import type { Foo } from './foo'; export const x = 1;`;
    const out = await transformWithSwc({ source: src, filename: 'in.ts', isProd: false });
    expect(out.code).not.toContain('import type');
  });

  it('emits a source map', async () => {
    const out = await transformWithSwc({
      source: `export const x = 1;`,
      filename: 'in.ts',
      isProd: false,
    });
    expect(out.map).toBeTruthy();
    const parsed = JSON.parse(out.map!) as { version: number; sources: string[] };
    expect(parsed.version).toBe(3);
    expect(parsed.sources).toContain('in.ts');
  });
});
