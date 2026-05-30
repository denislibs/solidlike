import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';
import { _resetWarnings } from '../src/dev.js';

describe('keyed reconciler', () => {
  it('preserves DOM identity on reorder', async () => {
    const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
    const before = [...host.querySelectorAll('li')];
    items.value = [{ id: 'c' }, { id: 'a' }, { id: 'b' }];
    await Promise.resolve();
    const after = [...host.querySelectorAll('li')];
    expect(after.map(li => li.textContent)).toEqual(['c', 'a', 'b']);
    expect(after[0]).toBe(before[2]);
    expect(after[1]).toBe(before[0]);
    expect(after[2]).toBe(before[1]);
  });

  it('strips key attribute from DOM', () => {
    const host = document.createElement('div');
    mount(host, html`<ul>${[{ id: 1 }].map(it => html`<li key=${it.id}>x</li>`)}</ul>`);
    expect(host.querySelector('li')!.hasAttribute('key')).toBe(false);
  });

  it('handles insert + delete + move together', async () => {
    const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
    items.value = [{ id: 'd' }, { id: 'a' }, { id: 'e' }];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['d', 'a', 'e']);
  });
});

describe('reconciler edges', () => {
  it('handles empty new array (clear all)', async () => {
    const items = signal([{ id: 'a' }, { id: 'b' }]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
    expect(host.querySelectorAll('li').length).toBe(2);
    items.value = [];
    await Promise.resolve();
    expect(host.querySelectorAll('li').length).toBe(0);
  });

  it('handles unkeyed-to-keyed transition (one render of indexed, then keyed)', async () => {
    // Start with values that have no keys
    type Item = { id?: string; v: string };
    const items = signal<Item[]>([{ v: 'a' }, { v: 'b' }]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(it => it.id !== undefined
        ? html`<li key=${it.id}>${it.v}</li>`
        : html`<li>${it.v}</li>`
    )}</ul>`);
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['a', 'b']);
    items.value = [{ id: 'x', v: 'X' }, { id: 'y', v: 'Y' }];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['X', 'Y']);
  });

  it('prefers Node.moveBefore over insertBefore when reordering existing items', async () => {
    // happy-dom doesn't ship moveBefore — install a spy and verify the
    // reconciler picks it up for reorders (not for fresh insertions).
    const NP = Node.prototype as Node & { moveBefore?: (n: Node, ref: Node) => void };
    const calls: Array<{ node: string; ref: string }> = [];
    NP.moveBefore = function (this: Node, node: Node, ref: Node) {
      calls.push({
        node: (node as Element).outerHTML ?? node.nodeName,
        ref: (ref as Element)?.outerHTML ?? ref?.nodeName ?? 'null',
      });
      // Behave like insertBefore so the DOM end state is correct.
      this.insertBefore(node, ref);
    };
    try {
      const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
      const host = document.createElement('div');
      mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
      // Initial render — items are NEW, must NOT use moveBefore.
      expect(calls.length).toBe(0);

      // Rotate: existing items b, c shift up, a goes to the end.
      items.value = [{ id: 'b' }, { id: 'c' }, { id: 'a' }];
      await Promise.resolve();

      // At least one move happened via moveBefore (existing items being
      // repositioned). Some reorders may be no-ops via the
      // last.nextSibling === cursor short-circuit — we only assert that
      // moveBefore was used at all.
      expect(calls.length).toBeGreaterThan(0);
      // End state still correct.
      expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['b', 'c', 'a']);
    } finally {
      delete NP.moveBefore;
    }
  });

  it('warns on duplicate keys in the new array', async () => {
    _resetWarnings();
    const messages: string[] = [];
    const orig = console.warn;
    console.warn = (msg, ...args) => { messages.push(String(msg)); };
    try {
      const items = signal([{ id: 'a' }, { id: 'a' }]);
      const host = document.createElement('div');
      mount(host, html`<ul>${() => items.value.map(it => html`<li key=${it.id}>${it.id}</li>`)}</ul>`);
      // need to trigger keyed mode — initial render uses index; mutate to enter keyed
      items.value = [{ id: 'a' }, { id: 'a' }, { id: 'b' }];
      await Promise.resolve();
      expect(messages.some(m => /duplicate key/i.test(m))).toBe(true);
    } finally {
      console.warn = orig;
    }
  });

  it('warns when a multi-item list is rendered without keys', () => {
    _resetWarnings();
    const messages: string[] = [];
    const orig = console.warn;
    console.warn = (msg) => { messages.push(String(msg)); };
    try {
      const host = document.createElement('div');
      mount(host, html`<ul>${[1, 2, 3].map(n => html`<li>${n}</li>`)}</ul>`);
      expect(messages.some(m => /rendered without keys/i.test(m))).toBe(true);
    } finally {
      console.warn = orig;
    }
  });

  it('warns when keys are mixed (some items have key, some do not)', () => {
    _resetWarnings();
    const messages: string[] = [];
    const orig = console.warn;
    console.warn = (msg) => { messages.push(String(msg)); };
    try {
      const host = document.createElement('div');
      mount(host, html`<ul>
        ${html`<li key=${'a'}>a</li>`}
        ${html`<li>b</li>`}
      </ul>`);
      // Top-level template has two separate ${} slots — combine into one
      // reconciled list via a single signal returning an array.
      const items = signal<unknown[]>([
        html`<li key=${'a'}>a</li>`,
        html`<li>b</li>`,
      ]);
      const host2 = document.createElement('div');
      mount(host2, html`<ul>${() => items.value}</ul>`);
      expect(messages.some(m => /keys on some items but not all/i.test(m))).toBe(true);
    } finally {
      console.warn = orig;
    }
  });

  it('does not warn for single-item lists', () => {
    _resetWarnings();
    const messages: string[] = [];
    const orig = console.warn;
    console.warn = (msg) => { messages.push(String(msg)); };
    try {
      const host = document.createElement('div');
      mount(host, html`<ul>${[1].map(n => html`<li>${n}</li>`)}</ul>`);
      expect(messages.some(m => /without keys/i.test(m))).toBe(false);
    } finally {
      console.warn = orig;
    }
  });
});
