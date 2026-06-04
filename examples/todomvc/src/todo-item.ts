import { html, css } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';

@Component({
  selector: 'todo-item',
  styles: css`
    :host { display: flex; gap: 8px; align-items: center; }
    span.done { text-decoration: line-through; opacity: 0.6; }
    button { border: none; background: transparent; cursor: pointer; color: #b00; }
  `,
})
export class TodoItem extends FlintElement {
  text = input('');
  done = input(false);
  toggle = output<void>();
  remove = output<void>();

  protected override render() {
    return html`
      <input type="checkbox" .checked=${this.done} @change=${() => {
        this.toggle.emit();
      }}>
      <span class=${() => this.done.value ? 'done' : ''}>${this.text}</span>
      <button @click=${() => this.remove.emit()}>×</button>`;
  }
}
