import { signal, html, css, ref } from '@flint/core';
import { Component, FlintElement, output } from '@flint/element';

@Component({
  selector: 'todo-input',
  styles: css`
    :host { display: block; }
    input { font-size: 18px; padding: 8px; width: 100%; }
  `,
})
export class TodoInput extends FlintElement {
  text = signal('');
  inputRef = ref<HTMLInputElement>();
  add = output<string>();

  onMount(): void {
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
            this.add.emit(this.text.peek().trim());
            this.text.value = '';
          }
        }}
        placeholder="What needs to be done?"
      >`;
  }
}
