import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';
import { jsx } from '../src/jsx-runtime.js';
import '../src/jsx-mount.js'; // registers JSX with reconciler + parts

function root(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

/** Snapshot top-level child elements (text nodes filtered) so we can compare
 *  DOM identity before/after a reorder. */
function snapshot(parent: HTMLElement): Element[] {
  return Array.from(parent.children);
}

describe('JSX keyed reconciliation — basic', () => {
  it('reorders JSX items by key, preserving DOM identity', async () => {
    const r = root();
    const items = signal([
      { id: 'a', label: 'Apple' },
      { id: 'b', label: 'Banana' },
      { id: 'c', label: 'Cherry' },
    ]);

    mount(r, html`<ul>${() => items.value.map(it => jsx('li', { key: it.id, children: it.label }))}</ul>`);

    const ul = r.querySelector('ul')!;
    const before = snapshot(ul);
    expect(before.map(el => el.textContent)).toEqual(['Apple', 'Banana', 'Cherry']);

    // Reorder: rotate
    items.value = [items.value[2]!, items.value[0]!, items.value[1]!];
    await Promise.resolve();

    const after = snapshot(ul);
    expect(after.map(el => el.textContent)).toEqual(['Cherry', 'Apple', 'Banana']);
    // DOM identity check — same nodes, just reordered
    expect(after).toContain(before[0]);
    expect(after).toContain(before[1]);
    expect(after).toContain(before[2]);
  });

  it('inserts new item at the end without destroying existing items', async () => {
    const r = root();
    const items = signal([{ id: 'a' }, { id: 'b' }]);
    mount(r, html`<ul>${() => items.value.map(it => jsx('li', { key: it.id, children: it.id }))}</ul>`);

    const ul = r.querySelector('ul')!;
    const a = ul.children[0]!;
    const b = ul.children[1]!;

    items.value = [...items.value, { id: 'c' }];
    await Promise.resolve();

    expect(ul.children).toHaveLength(3);
    expect(ul.children[0]).toBe(a);
    expect(ul.children[1]).toBe(b);
    expect(ul.children[2]!.textContent).toBe('c');
  });

  it('inserts new item at the start without destroying existing items', async () => {
    const r = root();
    const items = signal([{ id: 'a' }, { id: 'b' }]);
    mount(r, html`<ul>${() => items.value.map(it => jsx('li', { key: it.id, children: it.id }))}</ul>`);

    const ul = r.querySelector('ul')!;
    const a = ul.children[0]!;
    const b = ul.children[1]!;

    items.value = [{ id: 'z' }, ...items.value];
    await Promise.resolve();

    expect(ul.children).toHaveLength(3);
    expect(ul.children[0]!.textContent).toBe('z');
    expect(ul.children[1]).toBe(a);
    expect(ul.children[2]).toBe(b);
  });

  it('removes a middle item without destroying its neighbours', async () => {
    const r = root();
    const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    mount(r, html`<ul>${() => items.value.map(it => jsx('li', { key: it.id, children: it.id }))}</ul>`);

    const ul = r.querySelector('ul')!;
    const a = ul.children[0]!;
    const c = ul.children[2]!;

    items.value = [items.value[0]!, items.value[2]!];
    await Promise.resolve();

    expect(ul.children).toHaveLength(2);
    expect(ul.children[0]).toBe(a);
    expect(ul.children[1]).toBe(c);
  });

  it('swaps two items preserving DOM identity for both', async () => {
    const r = root();
    const items = signal([{ id: 'a' }, { id: 'b' }]);
    mount(r, html`<ul>${() => items.value.map(it => jsx('li', { key: it.id, children: it.id }))}</ul>`);

    const ul = r.querySelector('ul')!;
    const a = ul.children[0]!;
    const b = ul.children[1]!;

    items.value = [items.value[1]!, items.value[0]!];
    await Promise.resolve();

    expect(ul.children[0]).toBe(b);
    expect(ul.children[1]).toBe(a);
  });

  it('updates content when key matches but value differs', async () => {
    const r = root();
    const items = signal([{ id: 'a', label: 'Apple' }]);
    mount(r, html`<ul>${() => items.value.map(it => jsx('li', { key: it.id, children: it.label }))}</ul>`);

    const ul = r.querySelector('ul')!;
    const li = ul.children[0]!;
    expect(li.textContent).toBe('Apple');

    items.value = [{ id: 'a', label: 'Apricot' }];
    await Promise.resolve();

    expect(ul.children[0]!.textContent).toBe('Apricot');
    // Same element — the update was in place (well, re-mounted into the same
    // anchor; the outer <li> identity may differ but the position holds).
  });
});

describe('JSX keyed reconciliation — interop with templates', () => {
  it('mixed array of template + JSX items reconciles each by key', async () => {
    const r = root();
    const items = signal<Array<{ id: string; kind: 'jsx' | 'tpl'; label: string }>>([
      { id: '1', kind: 'tpl', label: 'first (template)' },
      { id: '2', kind: 'jsx', label: 'second (jsx)' },
      { id: '3', kind: 'tpl', label: 'third (template)' },
    ]);

    mount(r, html`<ul>${() => items.value.map(it =>
      it.kind === 'tpl'
        ? html`<li key=${it.id}>${it.label}</li>`
        : jsx('li', { key: it.id, children: it.label })
    )}</ul>`);

    const ul = r.querySelector('ul')!;
    expect(ul.children).toHaveLength(3);
    expect(Array.from(ul.children).map(el => el.textContent)).toEqual([
      'first (template)', 'second (jsx)', 'third (template)',
    ]);

    // Reverse
    items.value = [...items.value].reverse();
    await Promise.resolve();

    expect(Array.from(ul.children).map(el => el.textContent)).toEqual([
      'third (template)', 'second (jsx)', 'first (template)',
    ]);
  });
});

describe('JSX keyed reconciliation — unkeyed fallback still works', () => {
  it('falls back to indexed reconciliation when keys are missing', async () => {
    const r = root();
    const items = signal(['x', 'y', 'z']);
    mount(r, html`<ul>${() => items.value.map(item => jsx('li', { children: item }))}</ul>`);

    const ul = r.querySelector('ul')!;
    expect(Array.from(ul.children).map(el => el.textContent)).toEqual(['x', 'y', 'z']);

    items.value = ['x', 'y'];
    await Promise.resolve();
    expect(Array.from(ul.children).map(el => el.textContent)).toEqual(['x', 'y']);
  });
});
