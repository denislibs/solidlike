import { describe, it, expect } from 'vitest';
import { context } from '../src/context.js';
import { Component } from '../src/component.js';
import { html } from '../src/template.js';
import { define } from '../src/define.js';

describe('context() factory', () => {
  it('creates a token with name', () => {
    const t = context<string>('theme');
    expect(t._name).toBe('theme');
    expect(t._hasDefault).toBe(false);
  });

  it('records default value when provided', () => {
    const t = context<string>('theme', 'light');
    expect(t._hasDefault).toBe(true);
    expect(t._default).toBe('light');
  });

  it('two calls with same name produce different tokens', () => {
    const a = context<string>('theme');
    const b = context<string>('theme');
    expect(a).not.toBe(b);
  });
});

describe('useContext (default only, no provider)', () => {
  it('returns a Signal with the default value when no provider is found', () => {
    const ThemeContext = context<string>('theme', 'light');
    class Stub extends Component {
      static override tagName = 'flint-ctx-stub-1';
      theme = this.useContext(ThemeContext);
      protected override render() { return html`<div></div>`; }
    }
    define(Stub);
    const el = new Stub();
    document.body.appendChild(el);
    expect(el.theme.peek()).toBe('light');
    el.remove();
  });

  it('returns Signal<T | undefined> when no default and no provider', () => {
    const NoDefault = context<string>('no-default');
    class Stub extends Component {
      static override tagName = 'flint-ctx-stub-2';
      val = this.useContext(NoDefault);
      protected override render() { return html`<div></div>`; }
    }
    define(Stub);
    const el = new Stub();
    document.body.appendChild(el);
    expect(el.val.peek()).toBeUndefined();
    el.remove();
  });
});
