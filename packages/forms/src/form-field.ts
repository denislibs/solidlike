import { Component, FlintElement, input } from '@flint/element';
import type { OnMount, OnUnmount } from '@flint/element';
import { html, untrack } from '@flint/core';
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
    // All bindSlottedInput() calls are wrapped in untrack() so that signal
    // reads inside (this.control.value, ctrl.value.value, ctrl.disabled.value)
    // do NOT register the caller's reactive scope as a tracker. Without this,
    // when the parent's render runs and synchronously sets .control=
    // (commitProperty → __setFromAttr → SignalImpl.set value → subs notify
    // → THIS callback fires under the parent's activeTracker), the parent
    // thunk would track every form-field's control InputSignal AND each
    // FormControl's value signal — causing the entire parent template to
    // re-mount on every keystroke. That destroys the focused <input> and
    // forces the user to refocus per character.
    untrack(() => this.#bindSlottedInput());

    // Re-bind when children change (e.g. slotted input added later)
    this.#observer = new MutationObserver(() => untrack(() => this.#bindSlottedInput()));
    this.#observer.observe(this, { childList: true, subtree: true });

    // Re-bind when the control input is (re-)set after onMount.
    // This handles the case where .control= property binding runs after
    // connectedCallback → onMount (which is normal for children mounted
    // from a parent template: commitPart runs after mount() returns).
    this.#controlDispose = this.control.subscribe(() => {
      untrack(() => this.#bindSlottedInput());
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
