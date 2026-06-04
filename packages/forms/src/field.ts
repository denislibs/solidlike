/**
 * `<Field>` — function-component form field wrapper.
 *
 * Replaces the slot-based `<form-field>` CE with a render-prop API. The
 * user supplies the input element via a render function; we provide it
 * the bound props (`value`, `onInput`, `onBlur`, `disabled`). Wrapper
 * markup renders the label + error message based on the FormControl
 * state.
 *
 * ```tsx
 * <Field control={ctrl} label="Email" showErrorOn="touched">
 *   {(p) => <input type="email" value={p.value} onInput={p.onInput} onBlur={p.onBlur} />}
 * </Field>
 * ```
 *
 * Why a render-prop instead of slot projection: the function model has no
 * slot equivalent. Render-props are the idiomatic alternative in
 * Solid/React-style frameworks — they let the user keep full control
 * over the input element while the wrapper supplies bound state.
 */
import { derived } from '@flint/core';
import type { FormControl } from './form-control.js';

export interface FieldBindings<T> {
  value: T;
  disabled: boolean;
  onInput: (e: Event) => void;
  onBlur: () => void;
}

export interface FieldProps<T> {
  control: FormControl<T>;
  label?: string;
  hint?: string;
  /** When to show errors. Default 'touched'. */
  showErrorOn?: 'touched' | 'always' | 'submitted';
  /** Render function receiving the bound props for the input element. */
  children: (bindings: FieldBindings<T>) => Node;
}

export const Field = <T,>(props: FieldProps<T>): HTMLLabelElement => {
  const root = document.createElement('label');
  root.className = 'form-field';

  // Label (optional).
  if (props.label) {
    const labelSpan = document.createElement('span');
    labelSpan.className = 'form-field__label';
    labelSpan.textContent = props.label;
    root.appendChild(labelSpan);
  }

  // Bindings handed to the render callback. Note: `value` and `disabled`
  // are PROXIED via getters so the user's input element re-renders
  // reactively when the FormControl updates. The render fn runs once;
  // any compiler that wraps `value={bind.value}` in an effect will
  // re-subscribe each tick.
  const ctrl = props.control;
  const bindings: FieldBindings<T> = {
    get value() { return ctrl.value.value; },
    get disabled() { return ctrl.disabled.value; },
    onInput(e: Event) {
      const target = e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      ctrl.setValue(target.value as unknown as T);
    },
    onBlur() { ctrl.markTouched(); },
  };

  // Caller-supplied input element.
  root.appendChild(props.children(bindings));

  // Error message (reactive — only rendered when shouldShow).
  const showMode = props.showErrorOn ?? 'touched';
  const errMsg = derived(() => {
    const shouldShow =
      showMode === 'always' ||
      (showMode === 'touched' && ctrl.touched.value);
    if (!shouldShow) return null;
    return ctrl.error.value;
  });

  // Mount error span reactively. Could also be a Text node + effect.
  const errSpan = document.createElement('span');
  errSpan.className = 'form-field__error';
  root.appendChild(errSpan);
  // Drive its textContent via the derived; hide entirely when null.
  errMsg.subscribe((v) => {
    if (v == null) {
      errSpan.style.display = 'none';
      errSpan.textContent = '';
    } else {
      errSpan.style.display = '';
      errSpan.textContent = String(v);
    }
  }, { immediate: true });

  return root;
};
