import { describe, it, expect } from 'vitest';
import { Component } from '../src/component.js';
import { html } from '../src/template.js';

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
});
