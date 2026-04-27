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
});
