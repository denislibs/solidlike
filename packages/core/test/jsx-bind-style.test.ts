import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { mountJSX } from '../src/jsx-mount.js';
import { jsx } from '../src/jsx-runtime.js';

function root(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('JSX bind:value (two-way)', () => {
  it('sets the input value from the signal initially', () => {
    const r = root();
    const text = signal('hello');
    // `bind:value` is a string prop; pass via plain `jsx()` call so TS
    // doesn't choke on the unrecognised attribute name.
    mountJSX(jsx('input', { 'bind:value': text } as Record<string, unknown>), r);
    const input = r.querySelector('input')!;
    expect(input.value).toBe('hello');
  });

  it('updates the input when the signal changes', async () => {
    const r = root();
    const text = signal('a');
    mountJSX(jsx('input', { 'bind:value': text } as Record<string, unknown>), r);
    const input = r.querySelector('input')!;
    text.value = 'b';
    await flush();
    expect(input.value).toBe('b');
  });

  it('updates the signal when the user types', () => {
    const r = root();
    const text = signal('start');
    mountJSX(jsx('input', { 'bind:value': text } as Record<string, unknown>), r);
    const input = r.querySelector('input')!;
    input.value = 'typed';
    input.dispatchEvent(new Event('input'));
    expect(text.value).toBe('typed');
  });

  it('works for checkbox.checked', () => {
    const r = root();
    const checked = signal(false);
    mountJSX(
      jsx('input', {
        type: 'checkbox',
        'bind:checked': checked,
      } as Record<string, unknown>),
      r,
    );
    const cb = r.querySelector('input')! as HTMLInputElement;
    expect(cb.checked).toBe(false);

    cb.checked = true;
    cb.dispatchEvent(new Event('input'));
    expect(checked.value).toBe(true);
  });

  it('throws when bind: receives a non-Signal value', () => {
    const r = root();
    expect(() =>
      mountJSX(jsx('input', { 'bind:value': 'plain string' } as Record<string, unknown>), r),
    ).toThrow(/expects a Signal/);
  });
});

describe('JSX style:--var and style:property', () => {
  it('sets a CSS custom property reactively', async () => {
    const r = root();
    const hue = signal(180);
    mountJSX(
      jsx('div', { 'style:--hue': hue } as Record<string, unknown>),
      r,
    );
    const div = r.querySelector('div')! as HTMLElement;
    expect(div.style.getPropertyValue('--hue')).toBe('180');
    hue.value = 240;
    await flush();
    expect(div.style.getPropertyValue('--hue')).toBe('240');
  });

  it('sets a regular CSS property reactively', async () => {
    const r = root();
    const color = signal('red');
    mountJSX(
      jsx('div', { 'style:color': color } as Record<string, unknown>),
      r,
    );
    const div = r.querySelector('div')! as HTMLElement;
    expect(div.style.color).toBe('red');
    color.value = 'blue';
    await flush();
    expect(div.style.color).toBe('blue');
  });

  it('accepts a thunk and re-runs on signal change', async () => {
    const r = root();
    const angle = signal(0);
    mountJSX(
      jsx('div', {
        'style:--angle': () => `${angle.value}deg`,
      } as Record<string, unknown>),
      r,
    );
    const div = r.querySelector('div')! as HTMLElement;
    expect(div.style.getPropertyValue('--angle')).toBe('0deg');
    angle.value = 45;
    await flush();
    expect(div.style.getPropertyValue('--angle')).toBe('45deg');
  });

  it('removes the property when the value becomes null or false', async () => {
    const r = root();
    const active = signal<string | null>('1px solid red');
    mountJSX(
      jsx('div', { 'style:border': active } as Record<string, unknown>),
      r,
    );
    const div = r.querySelector('div')! as HTMLElement;
    expect(div.style.border).toBe('1px solid red');
    active.value = null;
    await flush();
    expect(div.style.border).toBe('');
  });

  it('accepts a static value (no signal, no effect)', () => {
    const r = root();
    mountJSX(
      jsx('div', { 'style:--static': '42' } as Record<string, unknown>),
      r,
    );
    const div = r.querySelector('div')! as HTMLElement;
    expect(div.style.getPropertyValue('--static')).toBe('42');
  });
});
