import { describe, it, expect, vi } from 'vitest';
import { Component } from '../src/decorator.js';
import { Component as ComponentBase } from '../src/component.js';
import { input } from '../src/input.js';
import { output } from '../src/output.js';
import { inject } from '../src/inject.js';
import { setCurrentInjector, getRootInjector } from '../src/injector.js';
import { html } from '../src/template.js';
import { signal } from '../src/signal.js';
import { css } from '../src/styles.js';
import type { OnMount, OnUnmount } from '../src/component.js';

let counter = 0;
const uniqueSelector = () => `x-comp-${++counter}`;

const flushMicrotasks = () => new Promise<void>((r) => queueMicrotask(() => r()));

describe('Component', () => {
  it('mounts shadow DOM with rendered template on connect', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Hello extends ComponentBase {
      render() { return html`<p>hi</p>`; }
    }
    void Hello;
    await flushMicrotasks();

    const el = document.createElement(sel) as Hello;
    document.body.appendChild(el);
    const sr = el.shadowRoot!;
    expect(sr.querySelector('p')!.textContent).toBe('hi');
    el.remove();
  });

  it('adopts styles from @Component config into shadow root', async () => {
    const sel = uniqueSelector();
    const sheet = css`:host { display: block; }`;
    @Component({ selector: sel, styles: sheet })
    class Styled extends ComponentBase {
      render() { return html`<p>x</p>`; }
    }
    void Styled;
    await flushMicrotasks();

    const el = document.createElement(sel) as Styled;
    document.body.appendChild(el);
    expect(el.shadowRoot!.adoptedStyleSheets).toContain(sheet);
    el.remove();
  });
});

describe('Component lifecycle (Stage 4)', () => {
  it('calls onMount only when implements OnMount', async () => {
    const sel = uniqueSelector();
    const onMountSpy = vi.fn();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnMount {
      onMount() { onMountSpy(); }
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel);
    document.body.append(el);
    expect(onMountSpy).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('does not crash when class does not implement OnMount/OnUnmount', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel);
    document.body.append(el);
    el.remove();
    // no errors expected
  });

  it('calls onUnmount when implements OnUnmount', async () => {
    const sel = uniqueSelector();
    const onUnmountSpy = vi.fn();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnUnmount {
      onUnmount() { onUnmountSpy(); }
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel);
    document.body.append(el);
    el.remove();
    expect(onUnmountSpy).toHaveBeenCalledTimes(1);
  });

  it('output() emits CustomEvent that bubbles', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      changed = output<number>();
      onClick = () => this.changed.emit(42);
      render() { return html`<button @click=${this.onClick}>x</button>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    const handler = vi.fn();
    el.addEventListener('changed', handler);
    el.shadowRoot!.querySelector('button')!.click();
    expect(handler).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('input is reflected to attribute', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      count = input(0);
      render() { return html`<span>${this.count}</span>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    el.setAttribute('count', '5');
    expect(el.count.value).toBe(5);
    el.remove();
  });

  it('inject() returns service instance in field initializer', async () => {
    (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
    (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
    setCurrentInjector(getRootInjector());
    class Logger { log = vi.fn(); }
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnMount {
      logger = inject(Logger);
      onMount() { this.logger.log('hi'); }
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    expect(el.logger).toBeInstanceOf(Logger);
    expect(el.logger.log).toHaveBeenCalledWith('hi');
    el.remove();
  });

  it('shadow: "none" renders to light DOM', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class TestEl extends ComponentBase {
      render() { return html`<span class="light">x</span>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel);
    document.body.append(el);
    expect(el.shadowRoot).toBeNull();
    expect(el.querySelector('.light')).toBeTruthy();
    el.remove();
  });

  it('input.required() throws when value is undefined after mount', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      name = input.required<string>();
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await flushMicrotasks();

    const el = document.createElement(sel);
    expect(() => document.body.append(el)).toThrow(/required/i);
    if (el.isConnected) el.remove();
  });
});

describe('Component — lifecycle (legacy, migrated)', () => {
  it('calls onMount on connect, onUnmount on disconnect', async () => {
    const sel = uniqueSelector();
    let mounts = 0;
    let unmounts = 0;
    @Component({ selector: sel })
    class Lifed extends ComponentBase implements OnMount, OnUnmount {
      count = signal(0);
      onMount() { mounts++; }
      onUnmount() { unmounts++; }
      render() { return html`<span>${this.count}</span>`; }
    }
    void Lifed;
    await flushMicrotasks();

    const el = document.createElement(sel) as Lifed;
    document.body.appendChild(el);
    expect(mounts).toBe(1);
    el.remove();
    expect(unmounts).toBe(1);
  });

  it('this.effect is disposed on unmount', async () => {
    const sel = uniqueSelector();
    let runs = 0;
    @Component({ selector: sel })
    class Watch extends ComponentBase implements OnMount {
      n = signal(0);
      onMount() {
        this.effect(() => { void this.n.value; runs++; });
      }
      render() { return html`<span></span>`; }
    }
    void Watch;
    await flushMicrotasks();

    const el = document.createElement(sel) as Watch;
    document.body.appendChild(el);
    expect(runs).toBe(1);
    el.n.value = 5;
    await Promise.resolve();
    expect(runs).toBe(2);
    el.remove();
    el.n.value = 99;
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('mount-time reactive bindings are disposed on disconnect', async () => {
    const sel = uniqueSelector();
    let renders = 0;
    @Component({ selector: sel })
    class Counter extends ComponentBase {
      n = signal(0);
      render() {
        return html`<span>${() => { renders++; return this.n.value; }}</span>`;
      }
    }
    void Counter;
    await flushMicrotasks();

    const el = document.createElement(sel) as Counter;
    document.body.appendChild(el);
    expect(renders).toBe(1);
    el.n.value = 1;
    await Promise.resolve();
    expect(renders).toBe(2);
    el.remove();
    el.n.value = 999;
    await Promise.resolve();
    expect(renders).toBe(2); // would be 3 if leak persists
  });

  it('disposes per-item effects in array bindings on disconnect', async () => {
    const sel = uniqueSelector();
    let renders = 0;
    @Component({ selector: sel })
    class TodoApp extends ComponentBase {
      items = signal([{ id: 1, txt: signal('a') }, { id: 2, txt: signal('b') }]);
      render() {
        return html`<ul>${() => this.items.value.map(it => html`<li key=${it.id}>${() => { renders++; return it.txt.value; }}</li>`)}</ul>`;
      }
    }
    void TodoApp;
    await flushMicrotasks();

    const el = document.createElement(sel) as TodoApp;
    document.body.appendChild(el);
    // Initial: 2 items, each renders once. Plus the array-thunk runs once.
    // Don't assert exact count — just that it's > 0 and stable.
    const initialRenders = renders;
    expect(initialRenders).toBeGreaterThan(0);

    // Mutate inner signals — each item re-renders
    el.items.peek()[0]!.txt.value = 'a2';
    await Promise.resolve();
    const afterMutate = renders;
    expect(afterMutate).toBeGreaterThan(initialRenders);

    // Detach
    el.remove();
    // Mutate again — should NOT re-render (effects disposed)
    el.items.peek()[0]!.txt.value = 'a3';
    el.items.peek()[1]!.txt.value = 'b2';
    await Promise.resolve();
    expect(renders).toBe(afterMutate); // would increase if leak persists
  });
});
