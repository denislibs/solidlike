import { describe, it, expect, beforeEach } from 'vitest';
import { mount, flushEffects } from '@flint/testing';
import { FlintTransition } from '../src/flint-transition.js';

beforeEach(() => { document.body.replaceChildren(); });

describe('<flint-transition>', () => {
  it('mounts with display:none when show=false initially', () => {
    const handle = mount<FlintTransition>(FlintTransition, {
      props: { show: false, enter: { opacity: [0, 1] }, leave: { opacity: [1, 0] } },
    });
    expect((handle.el as HTMLElement).style.display).toBe('none');
    handle.unmount();
  });

  it('plays leave animation and hides after show=true → false', async () => {
    const handle = mount<FlintTransition>(FlintTransition, {
      props: {
        show: true,
        enter: { opacity: [0, 1] },
        leave: { opacity: [1, 0] },
        duration: 1,
      },
    });
    const host = handle.el as HTMLElement;
    let animateCalls = 0;
    host.animate = (() => { animateCalls++; return { finished: Promise.resolve(), cancel() {} } as unknown as Animation; }) as HTMLElement['animate'];

    handle.update({ show: false });
    await flushEffects();
    expect(animateCalls).toBe(1); // leave animation kicked off
    // The .finished microtask hides the host.
    await flushEffects();
    expect(host.style.display).toBe('none');
    handle.unmount();
  });

  it('removes display:none and plays enter animation on show=false → true', async () => {
    const handle = mount<FlintTransition>(FlintTransition, {
      props: {
        show: false,
        enter: { opacity: [0, 1] },
        leave: { opacity: [1, 0] },
        duration: 1,
      },
    });
    const host = handle.el as HTMLElement;
    expect(host.style.display).toBe('none');
    let animateCalls = 0;
    host.animate = (() => { animateCalls++; return { finished: Promise.resolve(), cancel() {} } as unknown as Animation; }) as HTMLElement['animate'];

    handle.update({ show: true });
    await flushEffects();
    expect(host.style.display).not.toBe('none');
    expect(animateCalls).toBe(1); // enter animation played
    handle.unmount();
  });

  it('skips animation on initial mount even when enter is set', async () => {
    let calls = 0;
    // Override the prototype-level polyfill on this specific element AFTER mount,
    // so onMount's first effect run can be observed.
    const handle = mount<FlintTransition>(FlintTransition, {
      props: { show: true, enter: { opacity: [0, 1] } },
    });
    const host = handle.el as HTMLElement;
    host.animate = (() => { calls++; return { finished: Promise.resolve(), cancel() {} } as unknown as Animation; }) as HTMLElement['animate'];
    await flushEffects();
    expect(calls).toBe(0); // first run is intentionally skipped
    handle.unmount();
  });
});
