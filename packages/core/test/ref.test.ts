import { describe, it, expect } from 'vitest';
import { ref } from '../src/ref.js';
import { html, mount } from '../src/template.js';
import { commitPart, disposePart } from '../src/parts.js';
import { signal } from '../src/signal.js';

describe('ref() factory', () => {
  it('returns an object with current: null', () => {
    const r = ref<HTMLDivElement>();
    expect(r).toEqual({ current: null });
  });

  it('current is mutable', () => {
    const r = ref<HTMLDivElement>();
    const el = document.createElement('div');
    r.current = el;
    expect(r.current).toBe(el);
  });
});

describe('ref= attribute (object form)', () => {
  it('sets ref.current to the element on mount', () => {
    const r = ref<HTMLInputElement>();
    const host = document.createElement('div');
    mount(host, html`<input ref=${r} type="text">`);
    expect(r.current).toBeInstanceOf(globalThis.HTMLInputElement);
    expect(r.current).toBe(host.querySelector('input'));
  });

  it('clears ref.current on disposePart', () => {
    const r = ref<HTMLInputElement>();
    const host = document.createElement('div');
    const m = mount(host, html`<input ref=${r}>`);
    expect(r.current).not.toBeNull();
    for (const p of m.parts) disposePart(p);
    expect(r.current).toBeNull();
  });

  it('rebinding from one ref-object to another updates correctly', () => {
    const r1 = ref<HTMLInputElement>();
    const r2 = ref<HTMLInputElement>();
    const host = document.createElement('div');
    const m = mount(host, html`<input ref=${r1}>`);
    expect(r1.current).not.toBeNull();
    commitPart(m.parts[0]!, r2);
    expect(r1.current).toBeNull();
    expect(r2.current).toBe(host.querySelector('input'));
  });
});

describe('ref= attribute (callback form)', () => {
  it('calls callback with element on mount and null on dispose', () => {
    const calls: Array<HTMLInputElement | null> = [];
    const cb = (el: HTMLInputElement | null) => calls.push(el);
    const host = document.createElement('div');
    const m = mount(host, html`<input ref=${cb}>`);
    expect(calls.length).toBe(1);
    expect(calls[0]).toBe(host.querySelector('input'));
    for (const p of m.parts) disposePart(p);
    expect(calls.length).toBe(2);
    expect(calls[1]).toBeNull();
  });

  it('rebinding callback to object updates correctly', () => {
    const calls: Array<HTMLInputElement | null> = [];
    const cb = (el: HTMLInputElement | null) => calls.push(el);
    const r = ref<HTMLInputElement>();
    const host = document.createElement('div');
    const m = mount(host, html`<input ref=${cb}>`);
    expect(calls.length).toBe(1);
    commitPart(m.parts[0]!, r);
    expect(calls.length).toBe(2);
    expect(calls[1]).toBeNull();
    expect(r.current).toBe(host.querySelector('input'));
  });
});

describe('ref= with reactive signal', () => {
  it('binds to the current ref-object inside the signal', () => {
    const r1 = ref<HTMLInputElement>();
    const refSig = signal<typeof r1>(r1);
    const host = document.createElement('div');
    mount(host, html`<input ref=${refSig}>`);
    expect(r1.current).toBe(host.querySelector('input'));
  });

  it('re-attaches to the new ref-object when the signal value changes', async () => {
    const r1 = ref<HTMLInputElement>();
    const r2 = ref<HTMLInputElement>();
    const refSig = signal<typeof r1>(r1);
    const host = document.createElement('div');
    mount(host, html`<input ref=${refSig}>`);
    const input = host.querySelector('input')!;
    expect(r1.current).toBe(input);
    expect(r2.current).toBeNull();

    refSig.value = r2;
    await Promise.resolve();

    // Old ref cleared, new one populated.
    expect(r1.current).toBeNull();
    expect(r2.current).toBe(input);
  });

  it('re-attaches to a new callback ref when the signal value changes', async () => {
    const calls: Array<{ cb: 'a' | 'b'; el: HTMLInputElement | null }> = [];
    const cbA = (el: HTMLInputElement | null) => calls.push({ cb: 'a', el });
    const cbB = (el: HTMLInputElement | null) => calls.push({ cb: 'b', el });
    const refSig = signal<typeof cbA>(cbA);
    const host = document.createElement('div');
    mount(host, html`<input ref=${refSig}>`);
    expect(calls).toEqual([{ cb: 'a', el: host.querySelector('input') }]);

    refSig.value = cbB;
    await Promise.resolve();
    // cbA should have been detached (called with null) and cbB attached.
    expect(calls).toEqual([
      { cb: 'a', el: host.querySelector('input') },
      { cb: 'a', el: null },
      { cb: 'b', el: host.querySelector('input') },
    ]);
  });
});
