import { describe, it, expect } from 'vitest';
import { html } from '../src/template.js';

describe('html`` tag', () => {
  it('returns a TemplateResult with strings and values', () => {
    const r = html`<p>Hello, ${'world'}</p>`;
    expect(r.strings).toEqual(['<p>Hello, ', '</p>']);
    expect(r.values).toEqual(['world']);
  });

  it('two calls with same literal share the same strings array', () => {
    const make = (n: number) => html`<p>${n}</p>`;
    const a = make(1);
    const b = make(2);
    expect(a.strings).toBe(b.strings);
  });
});
