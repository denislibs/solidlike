import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanFile, scanDirectory, findConflicts } from '../src/scan.js';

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
