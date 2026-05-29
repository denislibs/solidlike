import { Component, FlintElement, signal, input, output } from '@flint/core';

/**
 * A reusable counter widget written in JSX. Note:
 *   - signal in {} expressions reactively updates the DOM
 *   - onClick (camelCase) maps to the native 'click' event
 *   - input<T>() field becomes a typed prop (start={5})
 *   - output<T>() field becomes a typed event (onChanged={...}), where the
 *     event name == the field name verbatim (no kebab conversion)
 */
@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start = input<number>(0);
  changed = output<number>();

  #count = signal(0);

  onMount() {
    this.#count.value = this.start.value;
  }

  #inc = () => {
    this.#count.value++;
    this.changed.emit(this.#count.peek());
  };

  #dec = () => {
    this.#count.value--;
    this.changed.emit(this.#count.peek());
  };

  #reset = () => {
    this.#count.value = this.start.peek();
    this.changed.emit(this.#count.peek());
  };

  render() {
    return (
      <div class="row">
        <button onClick={this.#dec}>−</button>
        <span class="count">{this.#count}</span>
        <button onClick={this.#inc}>+</button>
        <button onClick={this.#reset}>reset</button>
        {() => this.#count.value > 10 && <em>(high)</em>}
      </div>
    );
  }
}
