import { describe, it, expect } from 'vitest';
import { Component } from '../src/component.js';
import { html } from '../src/template.js';
import { signal } from '../src/signal.js';
import { css } from '../src/styles.js';

class Hello extends Component {
  static override tagName = 'flint-hello';
  protected override render() { return html`<p>hi</p>`; }
}
customElements.define('flint-hello', Hello);

describe('Component', () => {
  it('mounts shadow DOM with rendered template on connect', () => {
    const el = document.createElement('flint-hello') as Hello;
    document.body.appendChild(el);
    const sr = el.shadowRoot!;
    expect(sr.querySelector('p')!.textContent).toBe('hi');
    el.remove();
  });

  it('adopts static styles into shadow root', () => {
    class Styled extends Component {
      static override tagName = 'flint-styled';
      static override styles = css`:host { display: block; }`;
      protected override render() { return html`<p>x</p>`; }
    }
    customElements.define('flint-styled', Styled);

    const el = new Styled();
    document.body.appendChild(el);
    expect(el.shadowRoot!.adoptedStyleSheets).toContain(Styled.styles);
    el.remove();
  });
});

class Lifed extends Component {
  static override tagName = 'flint-lifed';
  static mounts = 0;
  static unmounts = 0;
  count = signal(0);
  protected override onMount() { (this.constructor as typeof Lifed).mounts++; }
  protected override onUnmount() { (this.constructor as typeof Lifed).unmounts++; }
  protected override render() { return html`<span>${this.count}</span>`; }
}
customElements.define('flint-lifed', Lifed);

describe('Component — lifecycle', () => {
  it('calls onMount on connect, onUnmount on disconnect', () => {
    Lifed.mounts = 0; Lifed.unmounts = 0;
    const el = new Lifed();
    document.body.appendChild(el);
    expect(Lifed.mounts).toBe(1);
    el.remove();
    expect(Lifed.unmounts).toBe(1);
  });

  it('this.effect is disposed on unmount', async () => {
    let runs = 0;
    class Watch extends Component {
      static override tagName = 'flint-watch';
      n = signal(0);
      protected override onMount() {
        this.effect(() => { void this.n.value; runs++; });
      }
      protected override render() { return html`<span></span>`; }
    }
    customElements.define('flint-watch', Watch);

    const el = new Watch();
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
    let renders = 0;
    class Counter extends Component {
      static override tagName = 'flint-counter-leak';
      n = signal(0);
      protected override render() {
        return html`<span>${() => { renders++; return this.n.value; }}</span>`;
      }
    }
    customElements.define('flint-counter-leak', Counter);

    const el = new Counter();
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
    let renders = 0;
    class TodoApp extends Component {
      static override tagName = 'flint-todo-leak';
      items = signal([{ id: 1, txt: signal('a') }, { id: 2, txt: signal('b') }]);
      protected override render() {
        return html`<ul>${() => this.items.value.map(it => html`<li key=${it.id}>${() => { renders++; return it.txt.value; }}</li>`)}</ul>`;
      }
    }
    customElements.define('flint-todo-leak', TodoApp);

    const el = new TodoApp();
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
