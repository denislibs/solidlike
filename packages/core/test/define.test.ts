import { describe, it, expect } from 'vitest';
import { Component } from '../src/component.js';
import { signal } from '../src/signal.js';
import { html } from '../src/template.js';
import { define } from '../src/define.js';

class Counter extends Component {
  static override tagName = 'flint-counter';
  count = signal(0);
  step = signal(1);
  #internal = signal('hidden');
  protected override render() { return html`<span>${this.count}</span>`; }
}
define(Counter);

describe('define + reflection', () => {
  it('discovers public signal fields', () => {
    expect((Counter as unknown as { observedAttributes: string[] }).observedAttributes).toEqual(['count', 'step']);
  });

  it('skips private (#) signal fields', () => {
    expect((Counter as unknown as { observedAttributes: string[] }).observedAttributes).not.toContain('internal');
  });

  it('attribute change writes into signal', async () => {
    const el = new Counter();
    document.body.appendChild(el);
    el.setAttribute('count', '7');
    await Promise.resolve();
    expect(el.count.peek()).toBe(7);
    el.remove();
  });

  it('signal write reflects to attribute', async () => {
    const el = new Counter();
    document.body.appendChild(el);
    el.count.value = 42;
    await Promise.resolve();
    expect(el.getAttribute('count')).toBe('42');
    el.remove();
  });

  it('throws on tagName missing dash', () => {
    class Bad extends Component {
      static override tagName = 'badname';
      protected override render() { return html``; }
    }
    expect(() => define(Bad)).toThrow();
  });

  it('throws when signal initial is null and no type hint provided', () => {
    class BadNull extends Component {
      static override tagName = 'flint-bad-null';
      nullable = signal<string | null>(null);
      protected override render() { return html``; }
    }
    expect(() => define(BadNull)).toThrow(/cannot infer attribute type/i);
  });

  it('honors explicit { type } when initial is null', async () => {
    class Nullable extends Component {
      static override tagName = 'flint-nullable';
      age = signal<number | null>(null, { type: Number });
      protected override render() { return html`<span>${() => String(this.age.value)}</span>`; }
    }
    define(Nullable);

    const el = new Nullable();
    document.body.appendChild(el);
    el.setAttribute('age', '30');
    await Promise.resolve();
    expect(el.age.peek()).toBe(30);
    el.remove();
  });
});
