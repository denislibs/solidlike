import { Component, FlintElement, input, output } from "@flint/core";
import type { HTMLButtonAttributes } from "@flint/core/jsx-runtime";

/**
 * Universal `<my-button>` — a thin wrapper over native `<button>`.
 *
 * - `label`: visible text (required).
 * - `extra`: any native button attribute or event handler. Accepts signals
 *   on every value (so `disabled={busy}` re-renders without a thunk).
 * - `pressed`: typed output emitted after each click, alongside any
 *   `extra.onClick` the caller passed.
 *
 * Examples:
 *   <my-button label="Save" onPressed={onSave} />
 *   <my-button label="Submit" extra={{ type: "submit", autofocus: true }} onPressed={...} />
 *   <my-button label="Delete" extra={{ disabled: busy, "aria-label": "Delete row" }} onPressed={...} />
 */
@Component({ selector: "my-button", shadow: "none" })
export class MyButton extends FlintElement {
  label = input.required<string>();
  pressed = output<string>();

  extra = input<HTMLButtonAttributes>({});

  #onClick = (event: MouseEvent) => {
    const userClick = this.extra.value.onClick;
    if (typeof userClick === "function") userClick(event);
    this.pressed.emit(this.label.value);
  };

  render() {
    return (
      <button
        type="button"
        {...this.extra.value}
        onClick={this.#onClick}
      >
        {this.label}
      </button>
    );
  }
}
