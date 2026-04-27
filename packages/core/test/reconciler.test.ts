import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';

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
