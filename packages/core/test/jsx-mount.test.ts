import { describe, it, expect, vi } from 'vitest';
import { signal } from '../src/signal.js';
import { html } from '../src/template.js';
import { mount } from '../src/template.js';
import { jsx, jsxs, Fragment } from '../src/jsx-runtime.js';
import { mountJSX, disposeJSX } from '../src/jsx-mount.js';
import { ref } from '../src/ref.js';

function root(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

describe('JSX mount — static elements', () => {
  it('renders a single tag', () => {
    const r = root();
    mountJSX(jsx('span', { children: 'hi' }), r);
    expect(r.innerHTML).toBe('<span>hi</span>');
  });

  it('renders attributes', () => {
    const r = root();
    mountJSX(jsx('div', { class: 'box', id: 'x', children: null }), r);
    const div = r.querySelector('div')!;
    expect(div.getAttribute('class')).toBe('box');
    expect(div.getAttribute('id')).toBe('x');
  });

  it('renders nested elements', () => {
    const r = root();
    mountJSX(jsx('ul', {
      children: [
        jsx('li', { children: 'a' }),
        jsx('li', { children: 'b' }),
      ],
    }), r);
    expect(r.innerHTML).toBe('<ul><li>a</li><li>b</li></ul>');
  });

  it('Fragment renders children without wrapper', () => {
    const r = root();
    mountJSX(jsx(Fragment, { children: [jsx('a', {}), jsx('b', {})] }), r);
    expect(r.innerHTML).toBe('<a></a><b></b>');
  });

  it('skips null/false/true children', () => {
    const r = root();
    mountJSX(jsx('div', { children: ['a', null, false, true, 'b'] }), r);
    expect(r.innerHTML).toBe('<div>ab</div>');
  });
});

describe('JSX mount — props smart routing', () => {
  it('input.value sets the property (not the attribute)', () => {
    const r = root();
    mountJSX(jsx('input', { value: 'typed', children: null }), r);
    const inp = r.querySelector('input') as HTMLInputElement;
    expect(inp.value).toBe('typed');
  });

  it('boolean attribute toggles via toggleAttribute', () => {
    const r = root();
    mountJSX(jsx('button', { disabled: true, children: 'x' }), r);
    expect((r.querySelector('button') as HTMLButtonElement).hasAttribute('disabled')).toBe(true);

    const r2 = root();
    mountJSX(jsx('button', { disabled: false, children: 'x' }), r2);
    expect((r2.querySelector('button') as HTMLButtonElement).hasAttribute('disabled')).toBe(false);
  });

  it('attr:foo forces attribute even for property-only names', () => {
    const r = root();
    mountJSX(jsx('input', { 'attr:value': 'typed', children: null }), r);
    const inp = r.querySelector('input') as HTMLInputElement;
    expect(inp.getAttribute('value')).toBe('typed');
  });

  it('custom element props default to property', () => {
    const r = root();
    mountJSX(jsx('x-test', { foo: { a: 1 }, children: null }), r);
    const el = r.querySelector('x-test') as Element & { foo?: { a: number } };
    expect(el.foo).toEqual({ a: 1 });
    expect(el.hasAttribute('foo')).toBe(false);
  });
});

describe('JSX mount — events', () => {
  it('onclick attaches a click listener', () => {
    const r = root();
    const handler = vi.fn();
    mountJSX(jsx('button', { onclick: handler, children: 'x' }), r);
    (r.querySelector('button') as HTMLButtonElement).click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('onClick (camelCase) → lowercased "click"', () => {
    const r = root();
    const handler = vi.fn();
    mountJSX(jsx('button', { onClick: handler, children: 'x' }), r);
    (r.querySelector('button') as HTMLButtonElement).click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('onItemAdded → "itemAdded" custom event (lowerFirst only)', () => {
    const r = root();
    const handler = vi.fn();
    mountJSX(jsx('div', { onItemAdded: handler, children: null }), r);
    const div = r.querySelector('div')!;
    div.dispatchEvent(new CustomEvent('itemAdded'));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('JSX mount — reactivity', () => {
  it('signal in child reactively updates text', async () => {
    const r = root();
    const count = signal(0);
    mountJSX(jsx('span', { children: count }), r);
    const span = r.querySelector('span')!;
    expect(span.textContent).toBe('0');
    count.value = 5;
    await Promise.resolve();
    expect(span.textContent).toBe('5');
  });

  it('thunk child updates when its deps change', async () => {
    const r = root();
    const n = signal(1);
    mountJSX(jsx('div', { children: () => n.value * 10 }), r);
    const div = r.querySelector('div')!;
    expect(div.textContent).toBe('10');
    n.value = 3;
    await Promise.resolve();
    expect(div.textContent).toBe('30');
  });

  it('conditional thunk swaps in/out a JSX subtree', async () => {
    const r = root();
    const show = signal(false);
    mountJSX(jsx('div', { children: () => show.value ? jsx('em', { children: '!' }) : null }), r);
    const div = r.querySelector('div')!;
    expect(div.querySelector('em')).toBeNull();
    show.value = true;
    await Promise.resolve();
    expect(div.querySelector('em')!.textContent).toBe('!');
    show.value = false;
    await Promise.resolve();
    expect(div.querySelector('em')).toBeNull();
  });

  it('signal in attribute reactively updates', async () => {
    const r = root();
    const cls = signal('a');
    mountJSX(jsx('div', { class: cls, children: null }), r);
    const div = r.querySelector('div')!;
    expect(div.getAttribute('class')).toBe('a');
    cls.value = 'b';
    await Promise.resolve();
    expect(div.getAttribute('class')).toBe('b');
  });

  it('signal in property reactively updates', async () => {
    const r = root();
    const v = signal('first');
    mountJSX(jsx('input', { value: v, children: null }), r);
    const inp = r.querySelector('input') as HTMLInputElement;
    expect(inp.value).toBe('first');
    v.value = 'second';
    await Promise.resolve();
    expect(inp.value).toBe('second');
  });
});

describe('JSX mount — refs', () => {
  it('callback ref receives the element', () => {
    const r = root();
    let captured: Element | null = null;
    mountJSX(jsx('div', { ref: (el: Element) => { captured = el; }, children: null }), r);
    expect(captured).toBe(r.querySelector('div'));
  });

  it('RefObject ref binds .current', () => {
    const r = root();
    const myRef = ref<HTMLDivElement>();
    mountJSX(jsx('div', { ref: myRef, children: null }), r);
    expect(myRef.current).toBe(r.querySelector('div'));
  });
});

describe('JSX mount — disposal', () => {
  it('disposeJSX removes nodes and stops reactive subscriptions', async () => {
    const r = root();
    const count = signal(0);
    const writes: string[] = [];
    // Wrap signal access in a thunk that records each evaluation.
    const mounted = mountJSX(jsx('span', { children: () => { writes.push(`v${count.value}`); return count.value; } }), r);
    expect(writes).toEqual(['v0']);

    disposeJSX(mounted);
    count.value = 1;
    await Promise.resolve();
    // Should NOT have evaluated again after dispose.
    expect(writes).toEqual(['v0']);
  });
});

describe('JSX inside tagged template (and vice versa)', () => {
  it('JSX element embedded in a template ${} slot renders', () => {
    const r = root();
    mount(r, html`<section>${jsx('strong', { children: 'mixed' })}</section>`);
    expect(r.querySelector('section strong')!.textContent).toBe('mixed');
  });

  it('Template result returned from a JSX expression renders', () => {
    const r = root();
    mountJSX(jsx('section', { children: html`<strong>back</strong>` }), r);
    expect(r.querySelector('section strong')!.textContent).toBe('back');
  });
});

describe('jsxs (static-children variant)', () => {
  it('produces the same shape as jsx for arrays', () => {
    const a = jsx('div', { children: ['a', 'b'] });
    const b = jsxs('div', { children: ['a', 'b'] });
    expect(b.children).toEqual(a.children);
  });
});
