import { signal } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { MyCounter } from './counter.js';

@Component({ selector: 'jsx-counter-app', shadow: 'none', imports: [MyCounter] })
export class JsxCounterApp extends FlintElement {
  #lastValue = signal<number | null>(null);

  #onChanged = (e: CustomEvent<number>) => {
    console.log('onChanged', e.detail);
    this.#lastValue.value = e.detail;
  };

  render() {
    return (
      <div>
        <div class="card">
          <h2>Counter A (starts at 0)</h2>
          <my-counter onChanged={this.#onChanged} />
        </div>
        <div class="card">
          <h2>Counter B (starts at 100)</h2>
          <my-counter start={100} onChanged={this.#onChanged} />
        </div>
        <div class="card">
          <strong>Last change: </strong>
          {() => (this.#lastValue.value === null ? "—" : this.#lastValue.value)}
        </div>
      </div>
    );
  }
}
