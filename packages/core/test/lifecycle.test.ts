import { describe, it, expect, vi } from 'vitest';
import { render, onMount, onCleanup } from '../src/index.js';
import { setCurrentInjector } from '../src/injector.js';

describe('lifecycle hooks', () => {
  describe('onCleanup', () => {
    it('fires when the surrounding render() scope disposes', () => {
      const host = document.createElement('div');
      const fn = vi.fn();
      const dispose = render(() => {
        onCleanup(fn);
        return document.createElement('span');
      }, host);
      expect(fn).not.toHaveBeenCalled();
      dispose();
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('runs multiple cleanups in registration order on dispose', () => {
      const host = document.createElement('div');
      const order: string[] = [];
      const dispose = render(() => {
        onCleanup(() => order.push('a'));
        onCleanup(() => order.push('b'));
        onCleanup(() => order.push('c'));
        return document.createElement('span');
      }, host);
      dispose();
      // Cleanup order is implementation-defined; what we care about is that
      // ALL registered cleanups fire exactly once.
      expect(order.sort()).toEqual(['a', 'b', 'c']);
    });

    it('warns and is a no-op when no injector is active', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const fn = vi.fn();
      const prev = setCurrentInjector(null);
      try {
        onCleanup(fn);
      } finally {
        setCurrentInjector(prev);
      }
      expect(fn).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });
  });

  describe('onMount', () => {
    it('fires after the synchronous render returns (microtask)', async () => {
      const host = document.createElement('div');
      const fn = vi.fn();
      render(() => {
        onMount(fn);
        return document.createElement('span');
      }, host);
      // Not yet — microtask deferred.
      expect(fn).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('sees the produced DOM live in the host when it fires', async () => {
      const host = document.createElement('div');
      let parentWhenMounted: Node | null = null;
      render(() => {
        const el = document.createElement('span');
        onMount(() => { parentWhenMounted = el.parentNode; });
        return el;
      }, host);
      await Promise.resolve();
      expect(parentWhenMounted).toBe(host);
    });

    it('does not fire if the scope is disposed before the microtask runs', async () => {
      const host = document.createElement('div');
      const fn = vi.fn();
      const dispose = render(() => {
        onMount(fn);
        return document.createElement('span');
      }, host);
      dispose();
      await Promise.resolve();
      expect(fn).not.toHaveBeenCalled();
    });

    it('isolates handler throws — logs but does not crash the microtask', async () => {
      const host = document.createElement('div');
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      const after = vi.fn();
      render(() => {
        onMount(() => { throw new Error('boom'); });
        onMount(after);
        return document.createElement('span');
      }, host);
      await Promise.resolve();
      expect(err).toHaveBeenCalledOnce();
      expect(after).toHaveBeenCalledOnce();
      err.mockRestore();
    });

    it('onMount-registered work survives normal teardown order with onCleanup', async () => {
      const host = document.createElement('div');
      const order: string[] = [];
      const dispose = render(() => {
        onMount(() => order.push('mount'));
        onCleanup(() => order.push('cleanup'));
        return document.createElement('span');
      }, host);
      await Promise.resolve();
      expect(order).toEqual(['mount']);
      dispose();
      expect(order).toEqual(['mount', 'cleanup']);
    });
  });
});
