import { describe, it, expect } from 'vitest';
import { ref } from '../src/ref.js';
import { html, mount } from '../src/template.js';
import { commitPart, disposePart } from '../src/parts.js';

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
