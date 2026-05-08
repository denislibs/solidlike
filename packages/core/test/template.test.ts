import { describe, it, expect } from 'vitest';
import { html, parseTemplate, resolvePath, mount } from '../src/template.js';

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
    const a = parseTemplate(html`<p class=${'x'}></p>`);
    expect(a.parts.length).toBe(1);
    expect(a.parts[0]?.kind).toBe('attribute');
    expect(a.parts[0]?.name).toBe('class');

    const b = parseTemplate(html`<p ?hidden=${true}></p>`);
    expect(b.parts.length).toBe(1);
    expect(b.parts[0]?.kind).toBe('boolean');
    expect(b.parts[0]?.name).toBe('hidden');

    const c = parseTemplate(html`<p .foo=${1}></p>`);
    expect(c.parts.length).toBe(1);
    expect(c.parts[0]?.kind).toBe('property');
    expect(c.parts[0]?.name).toBe('foo');

    const d = parseTemplate(html`<p @click=${() => {}}></p>`);
    expect(d.parts.length).toBe(1);
    expect(d.parts[0]?.kind).toBe('event');
    expect(d.parts[0]?.name).toBe('click');
  });

  it('records exactly one part per attribute hole on multi-attr elements', () => {
    const parsed = parseTemplate(html`<p class=${'x'} ?disabled=${true} @click=${() => {}}></p>`);
    expect(parsed.parts.length).toBe(3);
    expect(parsed.parts.map(p => ({ kind: p.kind, name: p.name }))).toEqual([
      { kind: 'attribute', name: 'class' },
      { kind: 'boolean',   name: 'disabled' },
      { kind: 'event',     name: 'click' }
    ]);
  });

  it('resolvePath navigates to nested nodes', () => {
    const parsed = parseTemplate(html`<div><span><em>${'x'}</em></span></div>`);
    // Marker comment is the (only) child of <em>
    const node = resolvePath(parsed.fragment, parsed.parts[0]!.path);
    expect(node.nodeType).toBe(Node.COMMENT_NODE);
  });

  it('caches parsed templates by strings identity', () => {
    const make = (n: number) => html`<p>${n}</p>`;
    const a = parseTemplate(make(1));
    const b = parseTemplate(make(2));
    expect(a).toBe(b);
  });

  it('records ref= as attribute part with name "ref" and strips from DOM', () => {
    const r = html`<input ref=${'placeholder'}>`;
    const parsed = parseTemplate(r);
    expect(parsed.parts).toContainEqual(expect.objectContaining({ kind: 'attribute', name: 'ref' }));
    const fragment = parsed.fragment.cloneNode(true) as DocumentFragment;
    expect(fragment.querySelector('input')!.hasAttribute('ref')).toBe(false);
  });
});

describe('mount', () => {
  it('inserts cloned template into host', () => {
    const host = document.createElement('div');
    mount(host, html`<p>hi</p>`);
    expect(host.innerHTML).toBe('<p>hi</p>');
  });

  it('renders a string interpolated as a child', () => {
    const host = document.createElement('div');
    mount(host, html`<p>${'world'}</p>`);
    expect(host.textContent).toBe('world');
  });

  it('combines literal text with one interpolation in class attribute', () => {
    const host = document.createElement('div');
    mount(host, html`<p class="static ${'dynamic'}"></p>`);
    expect(host.querySelector('p')!.getAttribute('class')).toBe('static dynamic');
  });

  it('combines multiple interpolations with literals in class attribute', () => {
    const host = document.createElement('div');
    mount(host, html`<p class="${'a'} mid ${'b'}"></p>`);
    expect(host.querySelector('p')!.getAttribute('class')).toBe('a mid b');
  });

  it('treats false/null in mixed-class attribute as empty string', () => {
    const host = document.createElement('div');
    mount(host, html`<p class="base ${false} ${null} end"></p>`);
    expect(host.querySelector('p')!.getAttribute('class')).toBe('base   end');
  });

  it('throws clearer error when mixing literal text with interpolation in event/boolean/property', () => {
    expect(() => parseTemplate(html`<p ?hidden="x ${true}"></p>`)).toThrow(/cannot mix literal text/);
    expect(() => parseTemplate(html`<p .foo="x ${1}"></p>`)).toThrow(/cannot mix literal text/);
    expect(() => parseTemplate(html`<p @click="x ${() => {}}"></p>`)).toThrow(/cannot mix literal text/);
  });
});
