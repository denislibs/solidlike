import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Component } from '../src/decorator.js';
import { Component as ComponentBase } from '../src/component.js';
import { ensureRegistered } from '../src/decorator.js';
import { signal } from '../src/signal.js';
import { input } from '../src/input.js';
import { output } from '../src/output.js';
import { setCurrentInjector, getRootInjector } from '../src/injector.js';
import { jsx, Fragment } from '../src/jsx-runtime.js';
import '../src/jsx-mount.js'; // side-effect: registers JSX renderer with Component

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

let counter = 0;
const uniqueSelector = () => `x-jsx-${++counter}`;

describe('Component.render() returning JSX', () => {
  it('renders a static JSX tree in shadow root', () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class MyEl extends ComponentBase {
      render() { return jsx('p', { children: 'hello jsx' }); }
    }
    ensureRegistered(MyEl);

    const el = document.createElement(sel);
    document.body.appendChild(el);
    expect(el.shadowRoot!.querySelector('p')!.textContent).toBe('hello jsx');
    el.remove();
  });

  it('reactive child re-renders on signal change', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Counter extends ComponentBase {
      count = signal(0);
      render() { return jsx('span', { children: this.count }); }
    }
    ensureRegistered(Counter);

    const el = document.createElement(sel) as Counter;
    document.body.appendChild(el);
    const span = el.shadowRoot!.querySelector('span')!;
    expect(span.textContent).toBe('0');
    el.count.value = 7;
    await Promise.resolve();
    expect(span.textContent).toBe('7');
    el.remove();
  });

  it('event handler attached via onClick fires', () => {
    const sel = uniqueSelector();
    const handler = vi.fn();
    @Component({ selector: sel })
    class Btn extends ComponentBase {
      onClick = handler;
      render() { return jsx('button', { onClick: this.onClick, children: 'x' }); }
    }
    ensureRegistered(Btn);

    const el = document.createElement(sel);
    document.body.appendChild(el);
    el.shadowRoot!.querySelector('button')!.click();
    expect(handler).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('output() event listened via onXxx in JSX matches field name verbatim', () => {
    // Round-trip: output field name → DOM event name → JSX onXxx handler.
    // Confirms Sprint 0 (no kebab) + JSX event routing line up.
    const childSel = uniqueSelector();
    @Component({ selector: childSel })
    class Child extends ComponentBase {
      itemAdded = output<number>();
      onClick = () => this.itemAdded.emit(42);
      render() { return jsx('button', { onClick: this.onClick, children: 'add' }); }
    }
    ensureRegistered(Child);

    const parentSel = uniqueSelector();
    const captured = vi.fn();
    @Component({ selector: parentSel, imports: [Child] })
    class Parent extends ComponentBase {
      render() {
        return jsx(childSel, { onItemAdded: (e: CustomEvent<number>) => captured(e.detail) });
      }
    }
    ensureRegistered(Parent);

    const el = document.createElement(parentSel);
    document.body.appendChild(el);
    const child = el.shadowRoot!.querySelector(childSel)!;
    child.shadowRoot!.querySelector('button')!.click();
    expect(captured).toHaveBeenCalledWith(42);
    el.remove();
  });

  it('input() prop passed via JSX property routing', () => {
    const childSel = uniqueSelector();
    @Component({ selector: childSel })
    class Child extends ComponentBase {
      label = input<string>('default');
      render() { return jsx('span', { children: this.label }); }
    }
    ensureRegistered(Child);

    const parentSel = uniqueSelector();
    @Component({ selector: parentSel, imports: [Child] })
    class Parent extends ComponentBase {
      render() { return jsx(childSel, { label: 'from-parent' }); }
    }
    ensureRegistered(Parent);

    const el = document.createElement(parentSel);
    document.body.appendChild(el);
    const child = el.shadowRoot!.querySelector(childSel) as Child;
    expect(child.shadowRoot!.querySelector('span')!.textContent).toBe('from-parent');
    el.remove();
  });

  it('Fragment as root renders multiple children into shadow root', () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Many extends ComponentBase {
      render() {
        return jsx(Fragment, { children: [jsx('a', {}), jsx('b', {})] });
      }
    }
    ensureRegistered(Many);

    const el = document.createElement(sel);
    document.body.appendChild(el);
    expect(el.shadowRoot!.querySelector('a')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('b')).not.toBeNull();
    el.remove();
  });

  it('disconnect tears down JSX subscriptions', async () => {
    const sel = uniqueSelector();
    const reads: number[] = [];
    @Component({ selector: sel })
    class C extends ComponentBase {
      count = signal(0);
      render() {
        return jsx('span', { children: () => { reads.push(this.count.value); return this.count.value; } });
      }
    }
    ensureRegistered(C);

    const el = document.createElement(sel) as C;
    document.body.appendChild(el);
    expect(reads).toEqual([0]);

    el.remove();
    el.count.value = 99;
    await Promise.resolve();
    // After disconnect, the reactive subscription should have stopped firing.
    expect(reads).toEqual([0]);
  });
});
