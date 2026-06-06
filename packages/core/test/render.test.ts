import { describe, it, expect, vi } from 'vitest';
import {
  render,
  onCleanup,
  inject,
  InjectionToken,
  getCurrentInjector,
} from '../src/index.js';

describe('render()', () => {
  it('mounts a returned Node into the host', () => {
    const host = document.createElement('div');
    render(() => {
      const el = document.createElement('span');
      el.textContent = 'hi';
      return el;
    }, host);
    expect(host.children.length).toBe(1);
    expect(host.firstElementChild!.tagName).toBe('SPAN');
    expect(host.textContent).toBe('hi');
  });

  it('mounts an array of Nodes into the host', () => {
    const host = document.createElement('div');
    render(() => {
      const a = document.createElement('i');
      const b = document.createElement('b');
      return [a, b];
    }, host);
    expect(host.children.length).toBe(2);
    expect(host.firstElementChild!.tagName).toBe('I');
    expect(host.lastElementChild!.tagName).toBe('B');
  });

  it('wraps a primitive return value in a text node', () => {
    const host = document.createElement('div');
    render(() => 'plain text', host);
    expect(host.childNodes.length).toBe(1);
    expect(host.firstChild!.nodeType).toBe(Node.TEXT_NODE);
    expect(host.textContent).toBe('plain text');
  });

  it('renders nothing for null / undefined / boolean return', () => {
    const host = document.createElement('div');
    render(() => null, host);
    render(() => undefined, host);
    render(() => false, host);
    expect(host.childNodes.length).toBe(0);
  });

  it('filters null / boolean entries inside an array return', () => {
    const host = document.createElement('div');
    render(() => {
      const el = document.createElement('p');
      return [el, null, false, 'tail'];
    }, host);
    // Element + text node "tail"
    expect(host.childNodes.length).toBe(2);
    expect(host.firstElementChild!.tagName).toBe('P');
    expect(host.lastChild!.textContent).toBe('tail');
  });

  it('dispose() removes the mounted nodes from the host', () => {
    const host = document.createElement('div');
    const dispose = render(() => {
      const el = document.createElement('span');
      el.textContent = 'x';
      return el;
    }, host);
    expect(host.children.length).toBe(1);
    dispose();
    expect(host.children.length).toBe(0);
  });

  it('dispose() fires onCleanup handlers registered during render', () => {
    const host = document.createElement('div');
    const cleanup = vi.fn();
    const dispose = render(() => {
      onCleanup(cleanup);
      return document.createElement('span');
    }, host);
    expect(cleanup).not.toHaveBeenCalled();
    dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('dispose() is idempotent', () => {
    const host = document.createElement('div');
    const cleanup = vi.fn();
    const dispose = render(() => {
      onCleanup(cleanup);
      return document.createElement('span');
    }, host);
    dispose();
    dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('exposes providers to inject() inside the component', () => {
    const Greeting = new InjectionToken<string>('Greeting');
    const host = document.createElement('div');
    let seen: string | undefined;
    render(
      () => {
        seen = inject(Greeting);
        return document.createElement('span');
      },
      host,
      { providers: [{ provide: Greeting, useValue: 'hello' }] },
    );
    expect(seen).toBe('hello');
  });

  it('runs the component inside its own injector scope', () => {
    const host = document.createElement('div');
    let inside: ReturnType<typeof getCurrentInjector> = null;
    const before = getCurrentInjector();
    render(() => {
      inside = getCurrentInjector();
      return document.createElement('span');
    }, host);
    // Inside the component, we should see a non-null injector different
    // from the caller's surrounding scope.
    expect(inside).not.toBeNull();
    expect(inside).not.toBe(before);
    // After render returns, the caller's injector scope is restored.
    expect(getCurrentInjector()).toBe(before);
  });
});
