import { Component, FlintElement, html, input } from '@flint/core';
import type { OnMount, OnUnmount } from '@flint/core';
import type { FormControl } from './form-control.js';

@Component({ selector: 'form-field' })
export class FormField extends FlintElement implements OnMount, OnUnmount {
  control = input<FormControl<unknown> | null>(null, { type: Object });
  label = input<string>('');
  hint = input<string>('');
  showErrorOn = input<'touched' | 'always' | 'submitted'>('touched');

  #disposers: Array<() => void> = [];
  #observer: MutationObserver | null = null;
  #controlDispose: (() => void) | null = null;

  onMount(): void {
    this.#bindSlottedInput();

    // Re-bind when children change (e.g. slotted input added later)
    this.#observer = new MutationObserver(() => this.#bindSlottedInput());
    this.#observer.observe(this, { childList: true, subtree: true });

    // Re-bind when the control input is (re-)set after onMount.
    // This handles the case where .control= property binding runs after
    // connectedCallback → onMount (which is normal for children mounted
    // from a parent template: commitPart runs after mount() returns).
    this.#controlDispose = this.control.subscribe(() => {
      this.#bindSlottedInput();
    });
  }

  onUnmount(): void {
    for (const d of this.#disposers.splice(0)) d();
    this.#observer?.disconnect();
    this.#observer = null;
    this.#controlDispose?.();
    this.#controlDispose = null;
  }

  #bindSlottedInput(): void {
    for (const d of this.#disposers.splice(0)) d();
    const ctrl = this.control.value;
    if (!ctrl) return;
    const el = this.querySelector('input, textarea, select') as
      | HTMLInputElement
      | HTMLTextAreaElement
      | HTMLSelectElement
      | null;
    if (!el) return;

    el.value = String(ctrl.value.value ?? '');
    el.disabled = ctrl.disabled.value;

    const onInput = (e: Event) =>
      ctrl.setValue((e.target as HTMLInputElement).value as never);
    const onBlur = () => ctrl.markTouched();

    el.addEventListener('input', onInput);
    el.addEventListener('blur', onBlur);

    const dispose1 = ctrl.value.subscribe((v: unknown) => {
      const next = String(v ?? '');
      if (el.value !== next) el.value = next;
    });
    const dispose2 = ctrl.disabled.subscribe((d: boolean) => {
      el.disabled = d;
    });

    this.#disposers.push(
      () => el.removeEventListener('input', onInput),
      () => el.removeEventListener('blur', onBlur),
      dispose1,
      dispose2,
    );
  }

  render() {
    return html`
      <label class="form-field">
        ${() =>
          this.label.value
            ? html`<span class="form-field__label">${this.label}</span>`
            : null}
        <slot></slot>
        ${() => {
          const c = this.control.value;
          if (!c) return null;
          const mode = this.showErrorOn.value;
          const shouldShow =
            mode === 'always' ||
            (mode === 'touched' && c.touched.value);
          if (!shouldShow) return null;
          const err = c.error.value;
          return err
            ? html`<span class="form-field__error">${err}</span>`
            : null;
        }}
      </label>
    `;
  }
}
