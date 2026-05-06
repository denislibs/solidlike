import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';
import { commitPart } from '../src/parts.js';
import { Injector, parseProviders, setCurrentInjector, getRootInjector, getCurrentInjector } from '../src/injector.js';

describe('child binding — reactive', () => {
  it('updates DOM when signal changes', async () => {
    const count = signal(0);
    const host = document.createElement('div');
    mount(host, html`<span>${count}</span>`);
    expect(host.textContent).toBe('0');
    count.value = 5;
    await Promise.resolve();
    expect(host.textContent).toBe('5');
  });

  it('updates when a function-thunk reactive expression changes', async () => {
    const a = signal(2);
    const host = document.createElement('div');
    mount(host, html`<span>${() => a.value * 3}</span>`);
    expect(host.textContent).toBe('6');
    a.value = 4;
    await Promise.resolve();
    expect(host.textContent).toBe('12');
  });

  it('re-binding from one signal to another disposes the prior effect', async () => {
    const a = signal('A');
    const b = signal('B');
    const host = document.createElement('div');
    const m = mount(host, html`<span>${a}</span>`);
    expect(host.textContent).toBe('A');
    // simulate re-render with b in place of a
    commitPart(m.parts[0]!, b);
    expect(host.textContent).toBe('B');
    a.value = 'A2';
    await Promise.resolve();
    expect(host.textContent).toBe('B'); // a no longer drives the part
    b.value = 'B2';
    await Promise.resolve();
    expect(host.textContent).toBe('B2');
  });

  it('switching from signal to primitive disposes effect', async () => {
    const a = signal(1);
    const host = document.createElement('div');
    const m = mount(host, html`<span>${a}</span>`);
    expect(host.textContent).toBe('1');
    commitPart(m.parts[0]!, 'static');
    expect(host.textContent).toBe('static');
    a.value = 999;
    await Promise.resolve();
    expect(host.textContent).toBe('static'); // signal disposal worked
  });

  it('switching from primitive to signal installs effect', async () => {
    const a = signal('reactive');
    const host = document.createElement('div');
    const m = mount(host, html`<span>${'static'}</span>`);
    expect(host.textContent).toBe('static');
    commitPart(m.parts[0]!, a);
    expect(host.textContent).toBe('reactive');
    a.value = 'updated';
    await Promise.resolve();
    expect(host.textContent).toBe('updated');
  });
});

describe('reactive attribute bindings', () => {
  it('updates plain attribute from signal', async () => {
    const cls = signal('a');
    const host = document.createElement('div');
    mount(host, html`<p class=${cls}>x</p>`);
    expect(host.querySelector('p')!.getAttribute('class')).toBe('a');
    cls.value = 'b';
    await Promise.resolve();
    expect(host.querySelector('p')!.getAttribute('class')).toBe('b');
  });

  it('toggles boolean attribute from signal', async () => {
    const flag = signal(false);
    const host = document.createElement('div');
    mount(host, html`<button ?disabled=${flag}>x</button>`);
    expect(host.querySelector('button')!.hasAttribute('disabled')).toBe(false);
    flag.value = true;
    await Promise.resolve();
    expect(host.querySelector('button')!.hasAttribute('disabled')).toBe(true);
  });

  it('writes a property from signal', async () => {
    const v = signal('hello');
    const host = document.createElement('div');
    mount(host, html`<input .value=${v}>`);
    expect((host.querySelector('input')! as HTMLInputElement).value).toBe('hello');
    v.value = 'bye';
    await Promise.resolve();
    expect((host.querySelector('input')! as HTMLInputElement).value).toBe('bye');
  });

  it('attaches event listener', () => {
    const host = document.createElement('div');
    let count = 0;
    mount(host, html`<button @click=${() => count++}>x</button>`);
    host.querySelector('button')!.click();
    expect(count).toBe(1);
  });

  it('@event throws on non-function values', () => {
    const host = document.createElement('div');
    const sig = signal(() => {}); // signal whose value is a function — but the signal itself is not a function
    expect(() => mount(host, html`<button @click=${sig}>x</button>`)).toThrow(/expects a function/i);
  });

  it('@event accepts null/undefined as no-op', () => {
    const host = document.createElement('div');
    expect(() => mount(host, html`<button @click=${null}>x</button>`)).not.toThrow();
  });

  it('writes into target.field.value when the target field is itself a signal', async () => {
    // Simulate a child component that exposes a public Signal field.
    const childSignal = signal('initial');
    const childEl = document.createElement('div') as HTMLDivElement & { value: typeof childSignal };
    childEl.value = childSignal;

    // Use the part directly. We need to construct a property part that targets `value`.
    // The simplest: mount a template with a placeholder, then re-target via direct part.
    // For coverage we use commitPart directly.
    const parentSignal = signal('hello');
    const part = { kind: 'property' as const, node: childEl, name: 'value', current: undefined };
    commitPart(part, parentSignal);
    expect(childSignal.peek()).toBe('hello');

    // Mutating the parent signal must propagate (after microtask).
    parentSignal.value = 'updated';
    await Promise.resolve();
    expect(childSignal.peek()).toBe('updated');

    // The child's signal field is preserved (not replaced).
    expect((childEl as { value: unknown }).value).toBe(childSignal);
  });

  it('writes into input() field via __setFromAttr (read-only setter is bypassed)', async () => {
    const { input } = await import('../src/input.js');
    const inp = input('initial');
    const childEl = document.createElement('div') as HTMLDivElement & { value: typeof inp };
    childEl.value = inp;

    const parentSig = signal('hello');
    const part = { kind: 'property' as const, node: childEl, name: 'value', current: undefined };
    commitPart(part, parentSig);
    expect(inp.peek()).toBe('hello');

    parentSig.value = 'updated';
    await Promise.resolve();
    expect(inp.peek()).toBe('updated');

    // Direct .value write must still throw (only commitProperty's trusted path bypasses).
    expect(() => { (inp as unknown as { value: unknown }).value = 'forbidden'; }).toThrow(/read-only/i);
  });
});

describe('child part — TemplateResult and Node', () => {
  it('renders a nested TemplateResult', () => {
    const host = document.createElement('div');
    mount(host, html`<div>${html`<p>nested</p>`}</div>`);
    expect(host.querySelector('div p')!.textContent).toBe('nested');
  });

  it('renders a raw Node', () => {
    const host = document.createElement('div');
    const span = document.createElement('span');
    span.textContent = 'raw';
    mount(host, html`<div>${span}</div>`);
    expect(host.querySelector('div span')!.textContent).toBe('raw');
  });

  it('replaces previous content on update', async () => {
    const which = signal<unknown>('first');
    const host = document.createElement('div');
    mount(host, html`<div>${which}</div>`);
    expect(host.querySelector('div')!.textContent).toBe('first');
    which.value = html`<em>second</em>`;
    await Promise.resolve();
    expect(host.querySelector('div em')!.textContent).toBe('second');
    which.value = 'third';
    await Promise.resolve();
    expect(host.querySelector('div')!.textContent).toBe('third');
  });

  it('disposes child effects when parent template is removed', async () => {
    const inner = signal('a');
    let runs = 0;
    // wrap the inner value in a thunk so we count effect re-runs
    const counted = () => { runs++; return inner.value; };
    const parent = signal<unknown>(html`<span>${counted}</span>`);
    const host = document.createElement('div');
    mount(host, html`<div>${parent}</div>`);
    expect(runs).toBe(1);

    // detach the nested template by switching parent to a primitive
    parent.value = 'gone';
    await Promise.resolve();
    expect(host.querySelector('div')!.textContent).toBe('gone');

    // the inner thunk should NO LONGER fire on signal changes
    inner.value = 'b';
    await Promise.resolve();
    expect(runs).toBe(1); // would be 2 if the leak persists
  });
});

describe('child part — arrays (index)', () => {
  it('renders an array of TemplateResults in order', () => {
    const items = signal([1, 2, 3]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(i => html`<li>${i}</li>`)}</ul>`);
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1', '2', '3']);
  });

  it('updates by index when length grows', async () => {
    const items = signal([1, 2]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(i => html`<li>${i}</li>`)}</ul>`);
    items.value = [1, 2, 3];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1', '2', '3']);
  });

  it('updates by index when length shrinks', async () => {
    const items = signal([1, 2, 3]);
    const host = document.createElement('div');
    mount(host, html`<ul>${() => items.value.map(i => html`<li>${i}</li>`)}</ul>`);
    items.value = [1];
    await Promise.resolve();
    expect([...host.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1']);
  });
});

describe('reactive attribute bindings — rebinding', () => {
  it('attribute: re-binding from one signal to another disposes prior effect', async () => {
    const a = signal('a-val');
    const b = signal('b-val');
    const host = document.createElement('div');
    const m = mount(host, html`<p class=${a}></p>`);
    const p = host.querySelector('p')!;
    expect(p.getAttribute('class')).toBe('a-val');
    commitPart(m.parts[0]!, b);
    expect(p.getAttribute('class')).toBe('b-val');
    a.value = 'a-changed';
    await Promise.resolve();
    expect(p.getAttribute('class')).toBe('b-val');
    b.value = 'b-changed';
    await Promise.resolve();
    expect(p.getAttribute('class')).toBe('b-changed');
  });

  it('boolean: re-binding from one signal to another disposes prior effect', async () => {
    const a = signal(false);
    const b = signal(true);
    const host = document.createElement('div');
    const m = mount(host, html`<button ?disabled=${a}></button>`);
    const btn = host.querySelector('button')!;
    expect(btn.hasAttribute('disabled')).toBe(false);
    commitPart(m.parts[0]!, b);
    expect(btn.hasAttribute('disabled')).toBe(true);
    a.value = true;
    await Promise.resolve();
    expect(btn.hasAttribute('disabled')).toBe(true); // still from b
    b.value = false;
    await Promise.resolve();
    expect(btn.hasAttribute('disabled')).toBe(false);
  });

  it('property: re-binding from one signal to another disposes prior effect', async () => {
    const a = signal('a');
    const b = signal('b');
    const host = document.createElement('div');
    const m = mount(host, html`<input .value=${a}>`);
    const input = host.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('a');
    commitPart(m.parts[0]!, b);
    expect(input.value).toBe('b');
    a.value = 'a-changed';
    await Promise.resolve();
    expect(input.value).toBe('b');
    b.value = 'b-changed';
    await Promise.resolve();
    expect(input.value).toBe('b-changed');
  });

  it('event: re-binding swaps the listener', () => {
    const host = document.createElement('div');
    let aCount = 0;
    let bCount = 0;
    const a = () => aCount++;
    const b = () => bCount++;
    const m = mount(host, html`<button @click=${a}>x</button>`);
    const btn = host.querySelector('button')!;
    btn.click();
    expect(aCount).toBe(1);
    expect(bCount).toBe(0);
    commitPart(m.parts[0]!, b);
    btn.click();
    expect(aCount).toBe(1); // unchanged
    expect(bCount).toBe(1);
  });
});

describe('parts: currentInjector capture in reactive()', () => {
  it('function-thunk part runs in owner injector even after re-run', async () => {
    const ownerInjector = new Injector(getRootInjector(), parseProviders([]));
    const triggerSig = signal(0);

    const seen: (Injector | null)[] = [];

    // Set owner as current, then commit a property part with a function-thunk value.
    // The thunk reads triggerSig (so re-runs on change) and records currentInjector.
    const prev = setCurrentInjector(ownerInjector);
    try {
      const childEl = document.createElement('div') as HTMLDivElement & { value: unknown };
      const part = { kind: 'property' as const, node: childEl, name: 'value', current: undefined };
      // The thunk reads triggerSig.value to subscribe
      commitPart(part, () => {
        seen.push(getCurrentInjector());
        return triggerSig.value;
      });
    } finally { setCurrentInjector(prev); }

    // First commit should have run synchronously, capturing owner.
    expect(seen.length).toBe(1);
    expect(seen[0]).toBe(ownerInjector);

    // Now switch currentInjector to root, then mutate the signal — re-run should still see owner.
    setCurrentInjector(getRootInjector());
    triggerSig.value = 1;
    await Promise.resolve();
    await Promise.resolve(); // microtask drain for batched effect

    expect(seen.length).toBe(2);
    expect(seen[1]).toBe(ownerInjector);
  });
});
