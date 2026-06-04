import { derived } from '@flint/core';
import { Component, FlintElement, input, output } from '@flint/element';
import type { HTMLButtonAttributes } from "@flint/core/jsx-runtime";
import { cn } from "@flint/utils";
import classes from "./button.module.css";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

/**
 * Universal `<my-button>` — a thin wrapper over native `<button>`.
 *
 * - `label`: visible text (required).
 * - `variant`: visual style (`primary` | `secondary` | `ghost` | `danger`).
 * - `size`: button size (`sm` | `md` | `lg`).
 * - `extra`: any native button attribute or event handler. `class`/`className`
 *   are owned by the component — use `variant`/`size` for styling.
 * - `pressed`: typed output, fires after every click alongside `extra.onClick`.
 *
 * Examples:
 *   <my-button label="Save" onPressed={onSave} />
 *   <my-button label="Cancel" variant="ghost" size="sm" onPressed={...} />
 *   <my-button label="Delete" variant="danger" extra={{ disabled: busy }} onPressed={...} />
 */
@Component({ selector: "my-button", shadow: "none" })
export class MyButton extends FlintElement {
  label = input.required<string>();
  variant = input<Variant>("primary");
  size = input<Size>("md");
  extra = input<Omit<HTMLButtonAttributes, "class" | "className">>({});
  pressed = output<string>();

  #onClick = (event: MouseEvent) => {
    const userClick = this.extra.value.onClick;
    if (typeof userClick === "function") userClick(event);
    this.pressed.emit(this.label.value);
  };

  #className = derived(() => cn(
    classes.btn,
    this.variant.value !== "primary" && classes[this.variant.value],
    this.size.value !== "md" && classes[this.size.value],
  ));

  render() {
    return (
      <button
        type="button"
        {...this.extra.value}
        class={this.#className}
        onClick={this.#onClick}
      >
        {this.label}
      </button>
    );
  }
}
