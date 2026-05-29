import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitDeclarations } from '../src/emit.js';
import type { ComponentDecl } from '../src/scan.js';

const FIXTURES = join(fileURLToPath(import.meta.url), '..', 'fixtures');

describe('emitDeclarations', () => {
  it('produces a module augmentation block with all components', () => {
    const decls: ComponentDecl[] = [
      { selector: 'my-card', className: 'MyCard', filePath: join(FIXTURES, 'card.ts'), exported: true },
      { selector: 'app-header', className: 'Header', filePath: join(FIXTURES, 'header.ts'), exported: true },
    ];
    const out = emitDeclarations(decls, { outFile: join(FIXTURES, '..', 'gen.d.ts') });

    expect(out).toContain("declare module \"@flint/core/jsx-runtime\"");
    expect(out).toContain('interface CustomElements');
    expect(out).toContain('"my-card": MyCard');
    expect(out).toContain('"app-header": Header');
    expect(out).toContain("import type { MyCard } from './fixtures/card.js'");
    expect(out).toContain("import type { Header } from './fixtures/header.js'");
  });

  it('groups multiple classes from one file into a single import', () => {
    const decls: ComponentDecl[] = [
      { selector: 'a-tag', className: 'A', filePath: join(FIXTURES, 'multi.ts'), exported: true },
      { selector: 'b-tag', className: 'B', filePath: join(FIXTURES, 'multi.ts'), exported: true },
    ];
    const out = emitDeclarations(decls, { outFile: join(FIXTURES, '..', 'gen.d.ts') });
    // Both names in one import statement
    expect(out).toMatch(/import type \{ A, B \} from '\.\/fixtures\/multi\.js'/);
  });

  it('omits non-exported classes from the emitted file', () => {
    const decls: ComponentDecl[] = [
      { selector: 'pub', className: 'Pub', filePath: join(FIXTURES, 'x.ts'), exported: true },
      { selector: 'priv', className: 'Priv', filePath: join(FIXTURES, 'y.ts'), exported: false },
    ];
    const out = emitDeclarations(decls, { outFile: join(FIXTURES, '..', 'gen.d.ts') });
    expect(out).toContain('"pub": Pub');
    expect(out).not.toContain('"priv"');
    expect(out).not.toContain('Priv');
  });

  it('honours --module override for the augmentation target', () => {
    const decls: ComponentDecl[] = [
      { selector: 'foo', className: 'Foo', filePath: join(FIXTURES, 'x.ts'), exported: true },
    ];
    const out = emitDeclarations(decls, {
      outFile: join(FIXTURES, '..', 'gen.d.ts'),
      module: 'my-jsx-runtime',
    });
    expect(out).toContain('declare module "my-jsx-runtime"');
  });

  it('handles empty input — emits a no-op block', () => {
    const out = emitDeclarations([], { outFile: join(FIXTURES, '..', 'gen.d.ts') });
    expect(out).toContain('interface CustomElements');
    expect(out).toContain('declare module');
    // No imports, no tag lines
    expect(out).not.toMatch(/import type/);
  });
});
