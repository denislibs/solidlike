import { describe, it, expect, beforeEach } from 'vitest';
import '@flint/template';
import { html, signal } from '@flint/core';
import { Component, FlintElement, input } from '@flint/element';
import { mount } from '../src/mount.js';

let counter = 0;
const uniqueSelector = () => `mt-${++counter}`;
const flushMicrotasks = () => new Promise<void>((r) => queueMicrotask(() => r()));

beforeEach(() => { /* nothing — each test uses its own selector */ });

describe('mount', () => {
  it('mounts a component with default props and triggers connectedCallback', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Greeter extends FlintElement {
      render() { return html`<p>hello</p>`; }
    }
    void Greeter;
    await flushMicrotasks();

    const handle = mount<Greeter>(Greeter);
    expect(handle.el.shadowRoot!.querySelector('p')!.textContent).toBe('hello');
    handle.unmount();
    expect(handle.el.isConnected).toBe(false);
  });

  it('applies initial props before first render via input signals', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Counter extends FlintElement {
      count = input<number>(0, { type: Number });
      render() { return html`<span>${() => this.count.value}</span>`; }
    }
    void Counter;
    await flushMicrotasks();

    const handle = mount<Counter>(Counter, { props: { count: 7 } });
    expect(handle.el.shadowRoot!.querySelector('span')!.textContent).toBe('7');
    handle.unmount();
  });

  it('update() reactively writes new props', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Echo extends FlintElement {
      text = input<string>('');
      render() { return html`<span>${() => this.text.value}</span>`; }
    }
    void Echo;
    await flushMicrotasks();

    const handle = mount<Echo>(Echo, { props: { text: 'one' } });
    expect(handle.el.shadowRoot!.querySelector('span')!.textContent).toBe('one');
    handle.update({ text: 'two' });
    await flushMicrotasks();
    expect(handle.el.shadowRoot!.querySelector('span')!.textContent).toBe('two');
    handle.unmount();
  });

  it('writes to non-input properties directly', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Direct extends FlintElement {
      label = signal('start');
      render() { return html`<span>${() => this.label.value}</span>`; }
    }
    void Direct;
    await flushMicrotasks();

    const handle = mount<Direct>(Direct);
    handle.update({ label: 'changed' });
    // Direct property assignment to a signal field replaces it — happens because
    // it isn't marked as INPUT. We verify the assignment didn't throw and
    // the prop is now the new value.
    expect((handle.el as Direct).label).toBe('changed');
    handle.unmount();
  });
});
