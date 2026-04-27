import { Component, signal, html, css, define } from '@flint/core';

export class TodoItem extends Component {
  static override tagName = 'todo-item';
  static override styles = css`
    :host { display: flex; gap: 8px; align-items: center; }
    span.done { text-decoration: line-through; opacity: 0.6; }
    button { border: none; background: transparent; cursor: pointer; color: #b00; }
  `;
  text = signal('');
  done = signal(false);
  id = signal(0);

  protected override render() {
    return html`
      <input type="checkbox" .checked=${this.done} @change=${(e: Event) => {
        this.done.value = (e.target as HTMLInputElement).checked;
        this.dispatchEvent(new CustomEvent('toggle', { detail: this.id.peek(), bubbles: true, composed: true }));
      }}>
      <span class=${() => this.done.value ? 'done' : ''}>${this.text}</span>
      <button @click=${() => this.dispatchEvent(new CustomEvent('remove', { detail: this.id.peek(), bubbles: true, composed: true }))}>×</button>`;
  }
}
define(TodoItem);
