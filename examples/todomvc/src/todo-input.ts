import { Component, signal, html, css, define, ref } from '@flint/core';

export class TodoInput extends Component {
  static override tagName = 'todo-input';
  static override styles = css`
    :host { display: block; }
    input { font-size: 18px; padding: 8px; width: 100%; }
  `;
  text = signal('');
  inputRef = ref<HTMLInputElement>();

  protected override onMount(): void {
    this.inputRef.current?.focus();
  }

  protected override render() {
    return html`
      <input
        ref=${this.inputRef}
        .value=${this.text}
        @input=${(e: InputEvent) => { this.text.value = (e.target as HTMLInputElement).value; }}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Enter' && this.text.peek().trim()) {
            this.dispatchEvent(new CustomEvent('add', { detail: this.text.peek().trim(), bubbles: true, composed: true }));
            this.text.value = '';
          }
        }}
        placeholder="What needs to be done?"
      >`;
  }
}
define(TodoInput);
