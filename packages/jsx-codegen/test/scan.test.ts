import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanFile, scanDirectory, findConflicts } from '../src/scan.js';
import { validateJsxTags } from '../src/validate.js';

const FIXTURES = join(fileURLToPath(import.meta.url), '..', 'fixtures');

describe('scanFile', () => {
  it('finds single @Component({ selector }) export', () => {
    const found = scanFile(join(FIXTURES, 'single.ts'));
    expect(found).toEqual([
      {
        selector: 'my-card',
        className: 'MyCard',
        filePath: join(FIXTURES, 'single.ts'),
        exported: true,
        imports: [],
        jsxTagsUsed: [],
      },
    ]);
  });

  it('finds multiple Components and marks export status', () => {
    const found = scanFile(join(FIXTURES, 'multiple.ts'));
    expect(found).toHaveLength(3);
    expect(found.map(d => [d.selector, d.className, d.exported])).toEqual([
      ['app-header', 'Header', true],
      ['app-footer', 'Footer', true],
      ['app-internal', 'Internal', false],
    ]);
  });

  it('skips non-literal selector values (e.g. variable references)', () => {
    const found = scanFile(join(FIXTURES, 'dynamic-selector.ts'));
    expect(found).toEqual([]);
  });

  it('ignores classes with non-Component decorators', () => {
    const found = scanFile(join(FIXTURES, 'multiple.ts'));
    expect(found.find(d => d.className === 'Bare')).toBeUndefined();
  });
});

describe('scanDirectory', () => {
  it('walks the fixture tree and aggregates all Components', () => {
    const all = scanDirectory(FIXTURES);
    const selectors = all.map(d => d.selector).sort();
    expect(selectors).toContain('my-card');
    expect(selectors).toContain('app-header');
    expect(selectors).toContain('app-footer');
    expect(selectors).toContain('shared-tag'); // from both conflict-a and conflict-b
    // dynamic-selector.ts contributes nothing
    expect(selectors).not.toContain('dynamic-tag');
  });
});

describe('findConflicts', () => {
  it('detects selectors declared on more than one class', () => {
    const all = scanDirectory(FIXTURES);
    const conflicts = findConflicts(all);
    expect(conflicts.has('shared-tag')).toBe(true);
    const classes = conflicts.get('shared-tag')!.map(d => d.className).sort();
    expect(classes).toEqual(['CompA', 'CompB']);
  });

  it('returns empty map when selectors are unique', () => {
    const filtered = scanDirectory(FIXTURES).filter(d => d.selector !== 'shared-tag');
    expect(findConflicts(filtered).size).toBe(0);
  });
});

describe('scanFile — imports + JSX tags', () => {
  it('captures imports class identifiers from @Component options', () => {
    const found = scanFile(join(FIXTURES, 'with-jsx.tsx'));
    expect(found).toHaveLength(1);
    expect(found[0]!.imports).toEqual(['MyButton', 'MyIcon']);
  });

  it('captures dashed JSX tag names from the class body', () => {
    const found = scanFile(join(FIXTURES, 'with-jsx.tsx'));
    expect(found[0]!.jsxTagsUsed.sort()).toEqual(['my-button', 'my-icon']);
  });

  it('ignores plain HTML tags (no dash) and only collects custom elements', () => {
    const found = scanFile(join(FIXTURES, 'with-jsx.tsx'));
    expect(found[0]!.jsxTagsUsed).not.toContain('div');
    expect(found[0]!.jsxTagsUsed).not.toContain('span');
  });

  it('defaults imports and jsxTagsUsed to [] for non-JSX components', () => {
    const found = scanFile(join(FIXTURES, 'single.ts'));
    expect(found[0]!.imports).toEqual([]);
    expect(found[0]!.jsxTagsUsed).toEqual([]);
  });
});

describe('validateJsxTags', () => {
  it('reports `not-imported` when a tag is used without being in imports', () => {
    const broken = scanFile(join(FIXTURES, 'missing-import.tsx'));
    const decls = [...broken, ...scanFile(join(FIXTURES, 'declared-tags.ts'))];
    const issues = validateJsxTags(decls);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      tag: 'my-button',
      reason: 'not-imported',
      owningClass: 'MyButton',
    });
    expect(issues[0]!.component.className).toBe('AppBroken');
  });

  it('passes when every used tag has its class in imports', () => {
    const ok = scanFile(join(FIXTURES, 'with-jsx.tsx'));
    const decls = [...ok, ...scanFile(join(FIXTURES, 'declared-tags.ts'))];
    expect(validateJsxTags(decls)).toEqual([]);
  });

  it('reports `unknown` for tags whose class is nowhere in the project', () => {
    // Same broken fixture, but without the declared-tags file in the set —
    // <my-button> can't be resolved anywhere → unknown.
    const issues = validateJsxTags(scanFile(join(FIXTURES, 'missing-import.tsx')));
    const unknown = issues.filter(i => i.reason === 'unknown');
    expect(unknown.map(i => i.tag).sort()).toEqual(['my-button', 'my-icon']);
  });
});
