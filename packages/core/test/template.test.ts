import { describe, it, expect } from 'vitest';
import { html, parseTemplate } from '../src/template.js';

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

describe('parseTemplate', () => {
  it('produces a DocumentFragment from a static template', () => {
    const r = html`<p>hi</p>`;
    const parsed = parseTemplate(r);
    expect(parsed.fragment.firstChild).toBeInstanceOf(globalThis.HTMLParagraphElement);
  });

  it('records a child binding location', () => {
    const r = html`<p>${'x'}</p>`;
    const parsed = parseTemplate(r);
    expect(parsed.parts.length).toBe(1);
    expect(parsed.parts[0]?.kind).toBe('child');
  });

  it('records attribute / boolean / property / event prefixes', () => {
    expect(parseTemplate(html`<p class=${'x'}></p>`).parts[0]?.kind).toBe('attribute');
    expect(parseTemplate(html`<p ?hidden=${true}></p>`).parts[0]?.kind).toBe('boolean');
    expect(parseTemplate(html`<p .foo=${1}></p>`).parts[0]?.kind).toBe('property');
    expect(parseTemplate(html`<p @click=${() => {}}></p>`).parts[0]?.kind).toBe('event');
  });

  it('caches parsed templates by strings identity', () => {
    const make = (n: number) => html`<p>${n}</p>`;
    const a = parseTemplate(make(1));
    const b = parseTemplate(make(2));
    expect(a).toBe(b);
  });
});
