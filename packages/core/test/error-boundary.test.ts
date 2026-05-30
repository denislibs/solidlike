import { describe, it, expect, vi } from 'vitest';
import { Component } from '../src/decorator.js';
import { Component as ComponentBase } from '../src/component.js';
import { ensureRegistered } from '../src/decorator.js';
import { html } from '../src/template.js';
import { ErrorBoundary } from '../src/error-boundary.js';
import type { TemplateResult } from '../src/types.js';

let SEQ = 0;
function uniqueSelector(): string { return `test-eb-${++SEQ}`; }

// Register the boundary once for the suite. It's a singleton in the global
// CustomElementRegistry; subsequent ensureRegistered calls are no-ops.
ensureRegistered(ErrorBoundary);

async function flushMicrotasks(n = 4): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

type FallbackFn = (err: unknown, retry: () => void) => unknown;
type ContentFn = () => unknown;

/**
 * Build a configured `<error-boundary>` element. Required inputs are
 * checked at connect time, so we have to install them via the input
 * signals' trusted-write path BEFORE appending to a host — same code
 * path the JSX runtime uses for property bindings on Custom Elements.
 */
function makeBoundary(opts: { fallback: FallbackFn; content: ContentFn }): ErrorBoundary {
  const el = document.createElement('error-boundary') as ErrorBoundary;
  type Settable = { __setFromAttr: (v: unknown) => void };
  (el.fallback as unknown as Settable).__setFromAttr(opts.fallback);
  (el.content as unknown as Settable).__setFromAttr(opts.content);
  return el;
}

describe('<error-boundary>', () => {
  it('catches a descendant render() throw and renders the fallback', async () => {
    const childSel = uniqueSelector();
    @Component({ selector: childSel, shadow: 'none' })
    class Boom extends ComponentBase {
      render() { throw new Error('boom from child'); }
    }
    ensureRegistered(Boom);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
      const boundary = makeBoundary({
        fallback: (err) => html`<div class="caught">caught: ${(err as Error).message}</div>`,
        content: () => html`${document.createElement(childSel)}`,
      });
      host.appendChild(boundary);
      await flushMicrotasks();
      const caught = host.querySelector('.caught');
      expect(caught).not.toBeNull();
      expect(caught!.textContent).toContain('boom from child');
    } finally {
      host.remove();
      errSpy.mockRestore();
    }
  });

  it('renders normal content when no error occurs', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const boundary = makeBoundary({
      fallback: () => html`<div class="should-not-show"></div>`,
      content: () => html`<p class="ok">healthy</p>`,
    });
    host.appendChild(boundary);
    await flushMicrotasks();
    expect(host.querySelector('.ok')!.textContent).toBe('healthy');
    expect(host.querySelector('.should-not-show')).toBeNull();
    host.remove();
  });

  it('catches synchronous throws from inside the content thunk itself', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const boundary = makeBoundary({
      fallback: (err) => html`<div class="caught2">${(err as Error).message}</div>`,
      content: () => { throw new Error('thunk threw'); },
    });
    host.appendChild(boundary);
    await flushMicrotasks();
    expect(host.querySelector('.caught2')!.textContent).toContain('thunk threw');
    host.remove();
  });

  it('retry() clears the error and re-runs content', async () => {
    let shouldThrow = true;
    const childSel = uniqueSelector();
    @Component({ selector: childSel, shadow: 'none' })
    class Flaky extends ComponentBase {
      render() {
        if (shouldThrow) throw new Error('flaky');
        return html`<span class="recovered">recovered!</span>`;
      }
    }
    ensureRegistered(Flaky);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');
    document.body.appendChild(host);
    let capturedRetry: (() => void) | null = null;
    try {
      const boundary = makeBoundary({
        fallback: (err, retry) => {
          capturedRetry = retry;
          return html`<button class="retry">retry: ${(err as Error).message}</button>`;
        },
        content: () => html`${document.createElement(childSel)}`,
      });
      host.appendChild(boundary);
      await flushMicrotasks();
      expect(host.querySelector('.retry')).not.toBeNull();

      shouldThrow = false;
      capturedRetry!();
      await flushMicrotasks();
      expect(host.querySelector('.recovered')!.textContent).toBe('recovered!');
    } finally {
      host.remove();
      errSpy.mockRestore();
    }
  });

  it('nested boundary: inner catches, outer is untouched', async () => {
    const childSel = uniqueSelector();
    @Component({ selector: childSel, shadow: 'none' })
    class Boom extends ComponentBase {
      render() { throw new Error('inner boom'); }
    }
    ensureRegistered(Boom);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
      const outer = makeBoundary({
        fallback: () => html`<div class="outer-fb">OUTER</div>`,
        content: () => {
          const inner = makeBoundary({
            fallback: (err) => html`<div class="inner-fb">INNER: ${(err as Error).message}</div>`,
            content: () => html`${document.createElement(childSel)}`,
          });
          return html`${inner}`;
        },
      });
      host.appendChild(outer);
      await flushMicrotasks();
      // Inner caught — outer fallback NOT rendered.
      expect(host.querySelector('.inner-fb')).not.toBeNull();
      expect(host.querySelector('.outer-fb')).toBeNull();
    } finally {
      host.remove();
      errSpy.mockRestore();
    }
  });

  it('without a boundary, the local fallback shows (back-compat)', () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class Lonely extends ComponentBase {
      render() { throw new Error('alone'); }
    }
    ensureRegistered(Lonely);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const el = document.createElement(sel);
      document.body.appendChild(el);
      expect(el.innerHTML).toContain('Render error');
      el.remove();
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe('ErrorBoundary exports', () => {
  it('is exported and registered under "error-boundary"', () => {
    expect(typeof ErrorBoundary).toBe('function');
    expect(customElements.get('error-boundary')).toBe(ErrorBoundary);
  });

  it('typed fallback returns a TemplateResult', () => {
    const f = (err: unknown): TemplateResult => html`<div>${String(err)}</div>`;
    expect(typeof f).toBe('function');
  });
});
