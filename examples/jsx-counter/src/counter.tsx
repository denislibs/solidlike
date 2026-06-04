import { signal, derived, effect } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import { MyButton } from './button.js';

/**
 * A reusable counter widget written in JSX. Note:
 *   - signal in {} expressions reactively updates the DOM
 *   - onClick (camelCase) maps to the native 'click' event
 *   - input<T>() field becomes a typed prop (start={5})
 *   - output<T>() field becomes a typed event (onChanged={...}), where the
 *     event name == the field name verbatim (no kebab conversion)
 */
@Component({ selector: 'my-counter', shadow: 'none', imports: [MyButton] })
export class MyCounter extends FlintElement {
  start = input<number>(0);
  changed = output<number>();

  #count = signal(0);

  onMount() {
    this.#count.value = this.start.value;
    effect(() => {
      console.log('start', this.start.peek());
    })
  }

  #inc = () => {
    this.#count.value++;
    this.changed.emit(this.#count.peek());
  };

  #dec = (event: CustomEvent<string>) => {
    console.log('dec', event.detail);
    this.#count.value--;
    this.changed.emit(this.#count.peek());
  };

  #reset = () => {
    this.#count.value = this.start.peek();
    this.changed.emit(this.#count.peek());
  };

  // Reactive disabled bindings — the wrapper forwards them straight to the
  // native <button disabled> via extra spread, so changes re-render without
  // any extra plumbing in this component.
  #atStart = derived(() => this.#count.value === this.start.value);
  #cannotDec = derived(() => this.#count.value <= 0);

  render() {
    return (
      <div class="row">
        <my-button
          label="−"
          variant={"secondary"}
          size={"sm"}
          extra={{ disabled: this.#cannotDec, "aria-label": "Decrement" }}
          onPressed={this.#dec}
        />
        <span class="count">{this.#count}</span>
        <my-button
          label="+"
          size="sm"
          extra={{ "aria-label": "Increment" }}
          onPressed={this.#inc}
        />
        <my-button
          label="reset"
          variant="ghost"
          size="sm"
          extra={{ disabled: this.#atStart, "aria-label": "Reset counter" }}
          onPressed={this.#reset}
        />
        {() => this.#count.value > 10 && <em>(high)</em>}
      </div>
    );
  }
}
