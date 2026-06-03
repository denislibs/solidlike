import { describe, it, expect, beforeEach } from 'vitest';
import { html, setCurrentInjector, getRootInjector, ensureRegistered } from '@flint/core';
import { Component, FlintElement } from '@flint/element';
import { control } from '../src/factories.js';
import { FormField } from '../src/form-field.js';

ensureRegistered(FormField);

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  setCurrentInjector(getRootInjector());
});

let counter = 0;
const uniqSel = () => `x-ff-${++counter}`;
async function flush() {
  return new Promise<void>(r => queueMicrotask(() => r()));
}

describe('<form-field>', () => {
  it('binds slotted input value to control', async () => {
    const ctrl = control('hello');
    const sel = uniqSel();

    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test">
          <input type="text">
        </form-field>`;
      }
    }
    ensureRegistered(Host);

    const el = document.createElement(sel);
    document.body.append(el);
    await flush();
    await Promise.resolve();

    const input = el.querySelector('input')!;
    expect(input).toBeTruthy();
    expect(input.value).toBe('hello');

    input.value = 'world';
    input.dispatchEvent(new Event('input'));
    expect(ctrl.value.value).toBe('world');

    input.dispatchEvent(new Event('blur'));
    expect(ctrl.touched.value).toBe(true);

    el.remove();
  });

  it('renders error when touched and invalid', async () => {
    const ctrl = control('', undefined, {
      validators: [(v: string) => (v ? null : 'required')],
    });
    const sel = uniqSel();

    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test">
          <input type="text">
        </form-field>`;
      }
    }
    ensureRegistered(Host);

    const el = document.createElement(sel);
    document.body.append(el);
    await flush();

    const ff = el.querySelector('form-field')!;
    expect(ff).toBeTruthy();
    expect(ff.shadowRoot?.textContent ?? '').not.toContain('required');

    const input = el.querySelector('input')!;
    input.dispatchEvent(new Event('blur'));
    await Promise.resolve();

    expect(ff.shadowRoot?.textContent ?? '').toContain('required');

    el.remove();
  });

  it('updates input value when control value changes programmatically', async () => {
    const ctrl = control('initial');
    const sel = uniqSel();

    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test">
          <input type="text">
        </form-field>`;
      }
    }
    ensureRegistered(Host);

    const el = document.createElement(sel);
    document.body.append(el);
    await flush();
    await Promise.resolve();

    const input = el.querySelector('input')!;
    expect(input.value).toBe('initial');

    ctrl.setValue('updated');
    expect(input.value).toBe('updated');

    el.remove();
  });

  it('disables input when control is disabled', async () => {
    const ctrl = control('test', undefined, { disabled: true });
    const sel = uniqSel();

    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test">
          <input type="text">
        </form-field>`;
      }
    }
    ensureRegistered(Host);

    const el = document.createElement(sel);
    document.body.append(el);
    await flush();
    await Promise.resolve();

    const input = el.querySelector('input')!;
    expect(input.disabled).toBe(true);

    ctrl.enable();
    expect(input.disabled).toBe(false);

    el.remove();
  });

  it('shows error in always mode even when not touched', async () => {
    const ctrl = control('', undefined, {
      validators: [(v: string) => (v ? null : 'required')],
    });
    const sel = uniqSel();

    @Component({ selector: sel, shadow: 'none' })
    class Host extends FlintElement {
      ctrl = ctrl;
      render() {
        return html`<form-field .control=${this.ctrl} label="Test" show-error-on="always">
          <input type="text">
        </form-field>`;
      }
    }
    ensureRegistered(Host);

    const el = document.createElement(sel);
    document.body.append(el);
    await flush();
    await Promise.resolve();

    const ff = el.querySelector('form-field')!;
    expect(ff.shadowRoot?.textContent ?? '').toContain('required');

    el.remove();
  });
});
