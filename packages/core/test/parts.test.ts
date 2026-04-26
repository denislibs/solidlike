import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';

describe('child binding — reactive', () => {
  it('updates DOM when signal changes', async () => {
    const count = signal(0);
    const host = document.createElement('div');
    mount(host, html`<span>${count}</span>`);
    expect(host.textContent).toBe('0');
    count.value = 5;
    await Promise.resolve();
    expect(host.textContent).toBe('5');
  });

  it('updates when a function-thunk reactive expression changes', async () => {
    const a = signal(2);
    const host = document.createElement('div');
    mount(host, html`<span>${() => a.value * 3}</span>`);
    expect(host.textContent).toBe('6');
    a.value = 4;
    await Promise.resolve();
    expect(host.textContent).toBe('12');
  });
});
