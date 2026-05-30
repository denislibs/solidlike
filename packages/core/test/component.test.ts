import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Component } from '../src/decorator.js';
import { Component as ComponentBase } from '../src/component.js';
import { input } from '../src/input.js';
import { output } from '../src/output.js';
import { inject } from '../src/inject.js';
import { setCurrentInjector, getRootInjector } from '../src/injector.js';
import { html } from '../src/template.js';
import { signal, effect } from '../src/signal.js';
import { ensureRegistered } from '../src/decorator.js';
import { css } from '../src/styles.js';
import type { OnMount, OnUnmount } from '../src/component.js';
import { setDevMode } from '../src/dev.js';

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

let counter = 0;
const uniqueSelector = () => `x-comp-${++counter}`;

const flushMicrotasks = () => new Promise<void>((r) => queueMicrotask(() => r()));

describe('Component', () => {
  it('mounts shadow DOM with rendered template on connect', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Hello extends ComponentBase {
      render() { return html`<p>hi</p>`; }
    }
    ensureRegistered(Hello);

    const el = document.createElement(sel) as Hello;
    document.body.appendChild(el);
    const sr = el.shadowRoot!;
    expect(sr.querySelector('p')!.textContent).toBe('hi');
    el.remove();
  });

  it('adopts styles from @Component config into shadow root', async () => {
    const sel = uniqueSelector();
    const sheet = css`:host { display: block; }`;
    @Component({ selector: sel, styles: sheet })
    class Styled extends ComponentBase {
      render() { return html`<p>x</p>`; }
    }
    ensureRegistered(Styled);

    const el = document.createElement(sel) as Styled;
    document.body.appendChild(el);
    expect(el.shadowRoot!.adoptedStyleSheets).toContain(sheet);
    el.remove();
  });
});

describe('Component lifecycle (Stage 4)', () => {
  it('calls onMount only when implements OnMount', async () => {
    const sel = uniqueSelector();
    const onMountSpy = vi.fn();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnMount {
      onMount() { onMountSpy(); }
      render() { return html`<div></div>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel);
    document.body.append(el);
    expect(onMountSpy).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('does not crash when class does not implement OnMount/OnUnmount', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      render() { return html`<div></div>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel);
    document.body.append(el);
    el.remove();
    // no errors expected
  });

  it('calls onUnmount when implements OnUnmount', async () => {
    const sel = uniqueSelector();
    const onUnmountSpy = vi.fn();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnUnmount {
      onUnmount() { onUnmountSpy(); }
      render() { return html`<div></div>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel);
    document.body.append(el);
    el.remove();
    expect(onUnmountSpy).toHaveBeenCalledTimes(1);
  });

  it('output() emits CustomEvent that bubbles', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      changed = output<number>();
      onClick = () => this.changed.emit(42);
      render() { return html`<button @click=${this.onClick}>x</button>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    const handler = vi.fn();
    el.addEventListener('changed', handler);
    el.shadowRoot!.querySelector('button')!.click();
    expect(handler).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('multi-word output() uses the field name verbatim — no kebab conversion', async () => {
    // Field name == event name. `itemAdded` dispatches `itemAdded`, NOT
    // `item-added`. Same string is used by @itemAdded in templates and
    // onItemAdded in JSX. Single rule, no special cases.
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      itemAdded = output<string>();
      fire = () => this.itemAdded.emit('hello');
      render() { return html`<button @click=${this.fire}>x</button>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    const camelHandler = vi.fn();
    const kebabHandler = vi.fn();
    el.addEventListener('itemAdded', camelHandler);
    el.addEventListener('item-added', kebabHandler);
    el.shadowRoot!.querySelector('button')!.click();
    expect(camelHandler).toHaveBeenCalledTimes(1);
    expect(kebabHandler).toHaveBeenCalledTimes(0);
    el.remove();
  });

  it('input is reflected to attribute', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      count = input(0);
      render() { return html`<span>${this.count}</span>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    el.setAttribute('count', '5');
    expect(el.count.value).toBe(5);
    el.remove();
  });

  it('inject() returns service instance in field initializer', async () => {
    class Logger { log = vi.fn(); }
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnMount {
      logger = inject(Logger);
      onMount() { this.logger.log('hi'); }
      render() { return html`<div></div>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    expect(el.logger).toBeInstanceOf(Logger);
    expect(el.logger.log).toHaveBeenCalledWith('hi');
    el.remove();
  });

  it('inject() resolves root singleton in subclass field initializer', async () => {
    class Service { tag = 'svc'; }
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      svc = inject(Service);
      render() { return html`<div></div>`; }
    }
    ensureRegistered(TestEl);
    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    expect(el.svc).toBeInstanceOf(Service);
    el.remove();
  });

  it('@Component({providers}) overrides root for subtree', async () => {
    class Service { tag = 'root'; }
    class ServiceB { tag = 'subtree'; }
    const childSel = uniqueSelector();
    const parentSel = uniqueSelector();

    @Component({ selector: childSel })
    class Child extends ComponentBase {
      svc = inject(Service);
      render() { return html`<span>${() => this.svc.tag}</span>`; }
    }
    ensureRegistered(Child);

    // Build the parent's render() by interpolating the dynamic child selector
    // through innerHTML on a template element to avoid html-parser ambiguity
    // with unknown tag names from `<${selector}>` interpolation.
    @Component({
      selector: parentSel,
      providers: [{ provide: Service, useClass: ServiceB }],
    })
    class Parent extends ComponentBase {
      svc = inject(Service);
      render() {
        const div = document.createElement('div');
        div.appendChild(document.createElement(childSel));
        return html`<div>${div}</div>`;
      }
    }
    ensureRegistered(Parent);

    const el = document.createElement(parentSel) as Parent;
    document.body.append(el);
    expect(el.svc.tag).toBe('subtree');
    const child = el.shadowRoot!.querySelector(childSel) as Child;
    expect(child).toBeTruthy();
    expect(child.svc.tag).toBe('subtree'); // child resolves through parent's injector
    el.remove();
  });

  it('inject() in nested @Component walks up the tree', async () => {
    class L { id = 0; }
    const ASel = uniqueSelector();
    const BSel = uniqueSelector();

    @Component({ selector: BSel })
    class B extends ComponentBase {
      l = inject(L);
      render() { return html`<i>${() => this.l.id}</i>`; }
    }
    ensureRegistered(B);

    @Component({ selector: ASel, providers: [{ provide: L, useFactory: () => ({ id: 42 } as L) }] })
    class A extends ComponentBase {
      render() {
        const wrap = document.createElement('div');
        wrap.appendChild(document.createElement(BSel));
        return html`<div>${wrap}</div>`;
      }
    }
    ensureRegistered(A);

    const el = document.createElement(ASel) as A;
    document.body.append(el);
    const b = el.shadowRoot!.querySelector(BSel) as B;
    expect(b).toBeTruthy();
    expect(b.l.id).toBe(42);
    el.remove();
  });

  it('shadow: "none" renders to light DOM', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class TestEl extends ComponentBase {
      render() { return html`<span class="light">x</span>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel);
    document.body.append(el);
    expect(el.shadowRoot).toBeNull();
    expect(el.querySelector('.light')).toBeTruthy();
    el.remove();
  });

  it('input.required() throws when value is undefined after mount', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      name = input.required<string>();
      render() { return html`<div></div>`; }
    }
    ensureRegistered(TestEl);

    const el = document.createElement(sel);
    expect(() => document.body.append(el)).toThrow(/required/i);
    if (el.isConnected) el.remove();
  });
});

describe('Component — lifecycle (legacy, migrated)', () => {
  it('calls onMount on connect, onUnmount on disconnect', async () => {
    const sel = uniqueSelector();
    let mounts = 0;
    let unmounts = 0;
    @Component({ selector: sel })
    class Lifed extends ComponentBase implements OnMount, OnUnmount {
      count = signal(0);
      onMount() { mounts++; }
      onUnmount() { unmounts++; }
      render() { return html`<span>${this.count}</span>`; }
    }
    ensureRegistered(Lifed);

    const el = document.createElement(sel) as Lifed;
    document.body.appendChild(el);
    expect(mounts).toBe(1);
    el.remove();
    expect(unmounts).toBe(1);
  });

  it('effect() inside onMount is disposed on unmount', async () => {
    const sel = uniqueSelector();
    let runs = 0;
    @Component({ selector: sel })
    class Watch extends ComponentBase implements OnMount {
      n = signal(0);
      onMount() {
        effect(() => { void this.n.value; runs++; });
      }
      render() { return html`<span></span>`; }
    }
    ensureRegistered(Watch);

    const el = document.createElement(sel) as Watch;
    document.body.appendChild(el);
    expect(runs).toBe(1);
    el.n.value = 5;
    await Promise.resolve();
    expect(runs).toBe(2);
    el.remove();
    el.n.value = 99;
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('mount-time reactive bindings are disposed on disconnect', async () => {
    const sel = uniqueSelector();
    let renders = 0;
    @Component({ selector: sel })
    class Counter extends ComponentBase {
      n = signal(0);
      render() {
        return html`<span>${() => { renders++; return this.n.value; }}</span>`;
      }
    }
    ensureRegistered(Counter);

    const el = document.createElement(sel) as Counter;
    document.body.appendChild(el);
    expect(renders).toBe(1);
    el.n.value = 1;
    await Promise.resolve();
    expect(renders).toBe(2);
    el.remove();
    el.n.value = 999;
    await Promise.resolve();
    expect(renders).toBe(2); // would be 3 if leak persists
  });

  it('disposes per-item effects in array bindings on disconnect', async () => {
    const sel = uniqueSelector();
    let renders = 0;
    @Component({ selector: sel })
    class TodoApp extends ComponentBase {
      items = signal([{ id: 1, txt: signal('a') }, { id: 2, txt: signal('b') }]);
      render() {
        return html`<ul>${() => this.items.value.map(it => html`<li key=${it.id}>${() => { renders++; return it.txt.value; }}</li>`)}</ul>`;
      }
    }
    ensureRegistered(TodoApp);

    const el = document.createElement(sel) as TodoApp;
    document.body.appendChild(el);
    // Initial: 2 items, each renders once. Plus the array-thunk runs once.
    // Don't assert exact count — just that it's > 0 and stable.
    const initialRenders = renders;
    expect(initialRenders).toBeGreaterThan(0);

    // Mutate inner signals — each item re-renders
    el.items.peek()[0]!.txt.value = 'a2';
    await Promise.resolve();
    const afterMutate = renders;
    expect(afterMutate).toBeGreaterThan(initialRenders);

    // Detach
    el.remove();
    // Mutate again — should NOT re-render (effects disposed)
    el.items.peek()[0]!.txt.value = 'a3';
    el.items.peek()[1]!.txt.value = 'b2';
    await Promise.resolve();
    expect(renders).toBe(afterMutate); // would increase if leak persists
  });
});

describe('light-DOM slot projection (shadow:none polyfill)', () => {
  it('projects default-slot children into <slot>', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class Card extends ComponentBase {
      render() { return html`<div class="card"><slot></slot></div>`; }
    }
    ensureRegistered(Card);

    const host = document.createElement(sel);
    const child = document.createElement('p');
    child.textContent = 'hello';
    host.appendChild(child);
    document.body.appendChild(host);

    const card = host.querySelector('.card')!;
    expect(card.children.length).toBe(1);
    expect(card.firstElementChild).toBe(child);
    expect(card.firstElementChild!.textContent).toBe('hello');
  });

  it('routes named-slot children to their <slot name="x">', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class Card extends ComponentBase {
      render() {
        return html`
          <header><slot name="title"></slot></header>
          <main><slot></slot></main>
          <footer><slot name="actions"></slot></footer>
        `;
      }
    }
    ensureRegistered(Card);

    const host = document.createElement(sel);
    const title = document.createElement('h2'); title.setAttribute('slot', 'title'); title.textContent = 'T';
    const body = document.createElement('p'); body.textContent = 'B';
    const action = document.createElement('button'); action.setAttribute('slot', 'actions'); action.textContent = 'A';
    host.append(title, body, action);
    document.body.appendChild(host);

    expect(host.querySelector('header')!.textContent).toBe('T');
    expect(host.querySelector('main')!.textContent!.trim()).toBe('B');
    expect(host.querySelector('footer')!.textContent).toBe('A');
  });

  it('uses <slot> fallback content when no matching children exist', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class Card extends ComponentBase {
      render() { return html`<div><slot><span>fallback</span></slot></div>`; }
    }
    ensureRegistered(Card);

    const host = document.createElement(sel);
    document.body.appendChild(host);

    expect(host.querySelector('div')!.textContent).toBe('fallback');
    expect(host.querySelector('slot')).toBeNull();
  });

  it('does not double-mount slotted custom elements', async () => {
    const childSel = uniqueSelector();
    let mounts = 0;
    @Component({ selector: childSel, shadow: 'none' })
    class Inner extends ComponentBase implements OnMount {
      onMount() { mounts++; }
      render() { return html`<span>inner</span>`; }
    }
    ensureRegistered(Inner);
    const cardSel = uniqueSelector();
    @Component({ selector: cardSel, shadow: 'none' })
    class Card extends ComponentBase {
      render() { return html`<div><slot></slot></div>`; }
    }
    ensureRegistered(Card);

    const host = document.createElement(cardSel);
    const inner = document.createElement(childSel);
    host.appendChild(inner);
    document.body.appendChild(host);

    expect(mounts).toBe(1); // single connect, no flicker
  });

  it('drops light children that do not match any slot', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class Onlyheader extends ComponentBase {
      render() { return html`<div><slot name="header"></slot></div>`; }
    }
    ensureRegistered(Onlyheader);

    const host = document.createElement(sel);
    const headerChild = document.createElement('h1'); headerChild.setAttribute('slot', 'header'); headerChild.textContent = 'H';
    const orphan = document.createElement('p'); orphan.textContent = 'orphan';
    host.append(headerChild, orphan);
    document.body.appendChild(host);

    expect(host.textContent!.trim()).toBe('H');
    expect(host.querySelector('p')).toBeNull();
  });

  it('shadow:open continues to use native slot — polyfill stays out', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })   // shadow:'open' default
    class ShadowCard extends ComponentBase {
      render() { return html`<div class="card"><slot></slot></div>`; }
    }
    ensureRegistered(ShadowCard);

    const host = document.createElement(sel);
    const child = document.createElement('p');
    child.textContent = 'hi';
    host.appendChild(child);
    document.body.appendChild(host);

    // With real shadow, the <slot> element stays in shadowRoot;
    // light-DOM children are NOT moved into shadow.
    expect(host.shadowRoot).not.toBeNull();
    expect(host.firstElementChild).toBe(child);   // child still in light DOM
    expect(host.shadowRoot!.querySelector('slot')).not.toBeNull(); // slot still there
  });
});

describe('imports + dev warning (registration)', () => {
  // Selectors are static per-test (html literals can't substitute tag names).
  // We use unique-enough names with a clear prefix.

  it('imports field force-registers child components synchronously before mount', () => {
    @Component({ selector: 'imp-child-a', shadow: 'none' })
    class Child extends ComponentBase {
      render() { return html`<span class="child-a">child</span>`; }
    }
    @Component({ selector: 'imp-parent-a', shadow: 'none', imports: [Child] })
    class Parent extends ComponentBase {
      render() { return html`<imp-child-a></imp-child-a>`; }
    }

    // Force-register only the parent (so we can mount it) without flushing
    // microtasks. The child's queueMicrotask define hasn't run yet —
    // but imports should force registration synchronously when parent mounts.
    ensureRegistered(Parent);
    expect(customElements.get('imp-child-a')).toBeUndefined();

    const el = document.createElement('imp-parent-a');
    document.body.appendChild(el);

    // Child was registered as a side effect of mounting parent (via imports).
    expect(customElements.get('imp-child-a')).toBeDefined();
    expect(el.querySelector('.child-a')?.textContent).toBe('child');
  });

  it('recursive imports — imports of imported components also register', () => {
    @Component({ selector: 'imp-grand-b', shadow: 'none' })
    class Grand extends ComponentBase {
      render() { return html`<span class="grand-b">grand</span>`; }
    }
    @Component({ selector: 'imp-child-b', shadow: 'none', imports: [Grand] })
    class Child extends ComponentBase {
      render() { return html`<imp-grand-b></imp-grand-b>`; }
    }
    @Component({ selector: 'imp-parent-b', shadow: 'none', imports: [Child] })
    class Parent extends ComponentBase {
      render() { return html`<imp-child-b></imp-child-b>`; }
    }

    ensureRegistered(Parent);
    expect(customElements.get('imp-child-b')).toBeUndefined();
    expect(customElements.get('imp-grand-b')).toBeUndefined();

    const el = document.createElement('imp-parent-b');
    document.body.appendChild(el);

    expect(customElements.get('imp-child-b')).toBeDefined();
    expect(customElements.get('imp-grand-b')).toBeDefined();
    expect(el.querySelector('.grand-b')?.textContent).toBe('grand');
  });

  it('warns once when an unknown custom-element tag appears in template', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const parentSel = uniqueSelector();
    @Component({ selector: parentSel, shadow: 'none' })
    class Parent extends ComponentBase {
      render() { return html`<missing-component></missing-component>`; }
    }
    ensureRegistered(Parent);

    const el = document.createElement(parentSel);
    document.body.appendChild(el);

    expect(warnSpy).toHaveBeenCalled();
    const msg = String(warnSpy.mock.calls[0]?.[0] ?? '');
    expect(msg).toContain('missing-component');
    expect(msg).toContain('imports');
    warnSpy.mockRestore();
  });

  it('does not warn when component is properly imported', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    @Component({ selector: 'imp-child-c', shadow: 'none' })
    class Child extends ComponentBase {
      render() { return html`<span>ok</span>`; }
    }
    @Component({ selector: 'imp-parent-c', shadow: 'none', imports: [Child] })
    class Parent extends ComponentBase {
      render() { return html`<imp-child-c></imp-child-c>`; }
    }
    ensureRegistered(Parent);

    const el = document.createElement('imp-parent-c');
    document.body.appendChild(el);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('tag rendered inside a slot still belongs to the parent — must be in imports', async () => {
    // The page wrote <unknown-passthrough> in its template — even though
    // it ends up inside the wrapper's slot, the page is the one rendering
    // it. Page must declare it. This is the strict semantic: imports
    // describes WHAT YOU RENDER, not where it ends up after composition.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    @Component({ selector: 'wrap-slot-1', shadow: 'none' })
    class Wrapper extends ComponentBase {
      render() { return html`<div class="wrap"><slot></slot></div>`; }
    }
    @Component({ selector: 'page-slot-1', shadow: 'none', imports: [Wrapper] })
    class Page extends ComponentBase {
      render() {
        return html`
          <wrap-slot-1>
            <unknown-passthrough></unknown-passthrough>
          </wrap-slot-1>
        `;
      }
    }
    ensureRegistered(Page);

    const el = document.createElement('page-slot-1');
    document.body.appendChild(el);

    // Page rendered <unknown-passthrough> in its own template — even
    // though it goes into a slot, the page is responsible.
    const calls = warnSpy.mock.calls.filter((c) =>
      String(c[0] ?? '').includes('unknown-passthrough'),
    );
    expect(calls.length).toBeGreaterThan(0);
    warnSpy.mockRestore();
  });

  it('does not warn for tags inside an imported child component', async () => {
    // The wrapper's rendered template uses <inner-detail-1> (which is in
    // the wrapper's own imports). The page's validator should NOT descend
    // into the wrapper to check its internals.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    @Component({ selector: 'inner-detail-1', shadow: 'none' })
    class Inner extends ComponentBase {
      render() { return html`<span>inner</span>`; }
    }
    @Component({ selector: 'wrap-detail-1', shadow: 'none', imports: [Inner] })
    class Wrapper extends ComponentBase {
      render() { return html`<inner-detail-1></inner-detail-1>`; }
    }
    @Component({ selector: 'page-detail-1', shadow: 'none', imports: [Wrapper] })
    class Page extends ComponentBase {
      render() { return html`<wrap-detail-1></wrap-detail-1>`; }
    }
    ensureRegistered(Page);

    const el = document.createElement('page-detail-1');
    document.body.appendChild(el);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('still warns when a top-level tag in this component is missing', async () => {
    // Sanity: the relaxation only affects descent. Direct children of
    // this component's rendered template are still validated.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    @Component({ selector: 'page-direct-1', shadow: 'none' })
    class Page extends ComponentBase {
      render() { return html`<missing-direct></missing-direct>`; }
    }
    ensureRegistered(Page);

    const el = document.createElement('page-direct-1');
    document.body.appendChild(el);

    const calls = warnSpy.mock.calls.filter((c) =>
      String(c[0] ?? '').includes('missing-direct'),
    );
    expect(calls.length).toBeGreaterThan(0);
    warnSpy.mockRestore();
  });

  it('setDevMode(false) silences the warning', async () => {
    const { setDevMode } = await import('../src/dev.js');
    const { _resetWarnings } = await import('../src/dev.js');
    _resetWarnings();
    setDevMode(false);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const parentSel = uniqueSelector();
    @Component({ selector: parentSel, shadow: 'none' })
    class Parent extends ComponentBase {
      render() { return html`<also-missing></also-missing>`; }
    }
    ensureRegistered(Parent);

    const el = document.createElement(parentSel);
    document.body.appendChild(el);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
    setDevMode(true);   // restore for other tests
  });
});

describe('error boundary', () => {
  it('renders fallback when render() throws and logs the error', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Boom extends ComponentBase {
      render() {
        throw new Error('intentional');
      }
    }
    ensureRegistered(Boom);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = document.createElement(sel) as Boom;
    document.body.appendChild(el);
    expect(el.shadowRoot!.textContent).toContain('intentional');
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
    el.remove();
  });

  it('uses onRenderError() override when present', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class CustomFallback extends ComponentBase {
      render(): ReturnType<typeof html> {
        throw new Error('boom');
      }
      onRenderError(_err: unknown) {
        return html`<p>custom fallback</p>`;
      }
    }
    ensureRegistered(CustomFallback);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = document.createElement(sel) as CustomFallback;
    document.body.appendChild(el);
    expect(el.shadowRoot!.querySelector('p')!.textContent).toBe('custom fallback');
    errSpy.mockRestore();
    el.remove();
  });

  it('reactive thunk throw in production stays out of the DOM (logs only)', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Silent extends ComponentBase {
      bad = () => { throw new Error('thunk failed'); };
      render() {
        return html`<span class="b">${() => this.bad()}</span>`;
      }
    }
    ensureRegistered(Silent);

    setDevMode(false);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const el = document.createElement(sel) as Silent;
      document.body.appendChild(el);
      const sr = el.shadowRoot!;
      // No inline error placeholder, no leftover content.
      expect(sr.querySelector('span.b')!.textContent).toBe('');
      // But the error is still logged so prod monitoring sees it.
      expect(errSpy).toHaveBeenCalled();
      el.remove();
    } finally {
      setDevMode(true);
      errSpy.mockRestore();
    }
  });

  it('reactive thunk throw renders inline placeholder, does not break sibling parts', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class Mixed extends ComponentBase {
      ok = signal('alive');
      bad = () => { throw new Error('thunk failed'); };
      render() {
        return html`
          <div>
            <span class="a">${() => this.ok.value}</span>
            <span class="b">${() => this.bad()}</span>
          </div>
        `;
      }
    }
    ensureRegistered(Mixed);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = document.createElement(sel) as Mixed;
    document.body.appendChild(el);
    const sr = el.shadowRoot!;
    expect(sr.querySelector('span.a')!.textContent).toBe('alive');
    expect(sr.querySelector('span.b')!.textContent).toContain('render error');
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
    el.remove();
  });
});
