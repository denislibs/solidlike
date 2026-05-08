---
title: '@flint/testing'
description: mount, flushEffects, mockSignal, provideMock — testing primitives for Flint components.
---

`@flint/testing` is the recommended way to unit-test Flint components. It works with Vitest + happy-dom (also jsdom). Five small functions cover the typical needs.

```bash
pnpm add -D @flint/testing vitest happy-dom
```

`vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
  },
});
```

| Export | Purpose |
|---|---|
| [`mount()`](#mount) | Insert a component into the DOM, return a handle |
| [`flushEffects()`](#flusheffects) | Drain microtasks so effects/derived/resource settle |
| [`mockSignal()`](#mocksignal) | Wrap a signal with spy counters |
| [`provideMock()`](#providemock) | Bind a mock instance to a DI token at root |
| [`resetMocks()`](#resetmocks) | Undo all `provideMock` calls |

---

## `mount()`

Mount a Flint component for testing. Registers the custom element if needed, applies initial props, and inserts it into the DOM so `connectedCallback` fires and the component renders.

### Signature

```ts
function mount<E extends HTMLElement = HTMLElement>(
  ComponentClass: typeof FlintElement,
  options?: MountOptions,
): MountHandle<E>;

interface MountOptions<P = Record<string, unknown>> {
  /** Initial props/inputs to set on the component before its first render. */
  props?: Partial<P>;
  /** Optional container; defaults to a fresh <div> appended to document.body. */
  container?: HTMLElement;
}

interface MountHandle<E extends HTMLElement = HTMLElement> {
  readonly el: E;                                 // the mounted element
  update(props: Record<string, unknown>): void;   // set new props reactively
  unmount(): void;                                // remove from DOM
}
```

### Basic usage

```ts
import { describe, it, expect } from 'vitest';
import { mount, flushEffects } from '@flint/testing';
import { Counter } from './counter.js';

describe('<my-counter>', () => {
  it('starts at the provided initial value', () => {
    const handle = mount(Counter, { props: { initial: 5 } });
    expect(handle.el.textContent).toContain('5');
    handle.unmount();
  });

  it('increments on click', async () => {
    const handle = mount(Counter);

    const btn = handle.el.querySelector('button.inc')!;
    btn.dispatchEvent(new MouseEvent('click'));
    await flushEffects();

    expect(handle.el.textContent).toContain('1');
    handle.unmount();
  });
});
```

### What `mount` does

1. Reads the `@Component` selector from the class via `getComponentSelector()`.
2. If not registered yet, calls `customElements.define()` once.
3. Creates a container `<div>` and appends it to `document.body` (so layout/CSS works).
4. Creates the element. **Sets initial props BEFORE attaching** (so first render sees them).
5. Appends the element — `connectedCallback` fires, the component mounts.
6. Returns a handle.

The "set props before attach" detail matters: if you `el.setAttribute('foo', 'bar')` after `connectedCallback`, the component's first render saw the missing prop. `mount({ props })` avoids this.

### Updating props

```ts
const handle = mount(ProductCard, { props: { product: initialProduct } });
expect(handle.el.querySelector('.price')!.textContent).toBe('$10');

handle.update({ product: { ...initialProduct, price: 20 } });
await flushEffects();
expect(handle.el.querySelector('.price')!.textContent).toBe('$20');
```

`update()` writes through to `InputSignal`s via the trusted attribute path — exactly what the parent template's `.product=${...}` would do.

### DOM querying

The handle gives you `el` — use standard DOM APIs from there:

```ts
const handle = mount(MyComponent);

handle.el.querySelector('button.save')          // the save button
handle.el.querySelectorAll('li')                // list items
handle.el.shadowRoot?.textContent               // if shadow:'open'

// Dispatch events:
handle.el.querySelector('input')!.value = 'hi';
handle.el.querySelector('input')!.dispatchEvent(new Event('input'));
```

There is intentionally **no `query`/`queryByText`/`fire` helper** on the handle. Standard DOM APIs are well-known, well-typed, and don't add a vocabulary to learn.

If you want richer querying, [@testing-library/dom](https://testing-library.com/docs/dom-testing-library/intro/) works fine on top of `handle.el` — it operates on any element.

---

## `flushEffects()`

Drain pending microtasks so effects, derived re-runs, and `resource()` promise chains all settle before assertions.

```ts
async function flushEffects(): Promise<void>;
```

```ts
import { mount, flushEffects } from '@flint/testing';

const handle = mount(Search);
const input = handle.el.querySelector('input')!;
input.value = 'hello';
input.dispatchEvent(new Event('input'));

await flushEffects();         // ← lets debounce, derived, resource settle
expect(handle.el.querySelector('.results')!.children.length).toBe(3);
```

Internally it does 16 cycles of `await Promise.resolve()`. Effects batch in one microtask; deeper promise chains (resource → fetcher → write) typically land within 3-4. 16 is generous.

If you've got real timers in play (`setTimeout`, `setInterval`), use Vitest's [`vi.useFakeTimers()`](https://vitest.dev/api/vi.html#vi-usefaketimers) and `vi.advanceTimersByTime()` alongside `flushEffects`.

---

## `mockSignal()`

Wrap a real signal with spy counters for `.value` writes and `.subscribe()` calls. The signal stays fully reactive — derived/effect still react — but tests can assert how many times something read or wrote it.

```ts
function mockSignal<T>(initial: T): MockSignal<T>;

interface MockSignal<T> extends Signal<T> {
  readonly writeCount: number;
  readonly subscribeCount: number;
  resetCounts(): void;
}
```

### Example

```ts
import { mockSignal, mount, provideMock } from '@flint/testing';
import { CounterService } from './counter.service.js';

it('reads the count signal exactly once', () => {
  const count = mockSignal(0);
  provideMock(CounterService, { count });

  const handle = mount(MyButton);
  expect(count.subscribeCount).toBe(1);

  count.value = 5;
  expect(count.writeCount).toBe(1);
});
```

### When to use

- Asserting a service was actually called (vs. mocked away)
- Detecting unintentional double-subscriptions (perf bug)
- Proving a derived doesn't re-read a signal it shouldn't depend on

For ordinary "did the UI render this number?" assertions, just inspect the DOM — that's clearer.

---

## `provideMock()`

Bind a mock instance to a DI token at the root injector. Use in `beforeEach`, undo with `resetMocks()`.

```ts
function provideMock<T>(token: ServiceToken<T>, instance: T): void;
function resetMocks(): void;
```

### Example

```ts
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { mount, flushEffects, provideMock, resetMocks } from '@flint/testing';
import { AuthService } from './auth.service.js';
import { UserMenu } from './user-menu.js';
import { signal } from '@flint/core';

afterEach(() => resetMocks());

describe('<user-menu>', () => {
  it('shows logout when authed', () => {
    provideMock(AuthService, {
      isLoggedIn: signal(true),
      user: signal({ name: 'Ada' }),
      logout: vi.fn(),
    } as unknown as AuthService);

    const handle = mount(UserMenu);
    expect(handle.el.textContent).toContain('Logout');
    handle.unmount();
  });
});
```

`provideMock` writes to the **root** injector. Components looking up the service via `inject(AuthService)` will find the mock.

Subtree-scoped providers in `@Component({ providers: [...] })` are NOT replaced by `provideMock` — those win. (Usually that's what you want, but be aware.)

### `resetMocks()`

Removes every token registered via `provideMock` since the last reset. Call it in `afterEach`:

```ts
afterEach(() => resetMocks());
```

If you forget, mocks leak between tests — a test passing because of an earlier test's mock is the worst kind of false positive.

---

## Patterns

### Test a counter

```ts
import { mount, flushEffects } from '@flint/testing';
import { Counter } from './counter.js';

it('counts up', async () => {
  const handle = mount(Counter);

  const inc = handle.el.querySelectorAll('button')[1] as HTMLButtonElement;
  inc.click();
  await flushEffects();

  expect(handle.el.textContent).toContain('1');
  handle.unmount();
});
```

### Test a guard

```ts
import { describe, it, expect } from 'vitest';
import { signal } from '@flint/core';
import { provideMock, resetMocks } from '@flint/testing';
import { afterEach } from 'vitest';
import { requireAuth } from './guards.js';
import { AuthService } from './auth.service.js';
import type { Route } from '@flint/router';

afterEach(() => resetMocks());

it('redirects unauthed users', () => {
  provideMock(AuthService, { isLoggedIn: signal(false) } as AuthService);

  const to: Route = {
    path: '/admin', fullPath: '/admin',
    params: {}, query: {}, hash: '', matched: [],
  };
  const result = requireAuth(to, to as Route);

  expect(result).toMatch(/^\/login\?next=/);
});
```

### Test a form

```ts
import { mount, flushEffects } from '@flint/testing';
import { SignupForm } from './signup-form.js';

it('shows error when email is invalid', async () => {
  const handle = mount(SignupForm);

  const input = handle.el.querySelector('input[name=email]') as HTMLInputElement;
  input.value = 'bad';
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  await flushEffects();

  expect(handle.el.textContent).toContain('Invalid email');
});
```

### Test a resource

```ts
import { mount, flushEffects } from '@flint/testing';
import { vi } from 'vitest';
import { ProductPage } from './product-page.js';

it('shows loading then product', async () => {
  vi.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ id: 1, name: 'Widget' }))
  );

  const handle = mount(ProductPage, { props: { id: '1' } });
  expect(handle.el.querySelector('spinner')).toBeTruthy();

  await flushEffects();
  expect(handle.el.textContent).toContain('Widget');
});
```

---

## Common mistakes

- **Forgetting `await flushEffects()` before assertions.** Effects run in microtasks; without a flush, the assertion checks the pre-update DOM.
- **Forgetting `afterEach(() => resetMocks())`.** Mocks leak — a passing test may be passing for the wrong reason.
- **Using `vi.mock('./auth.service')` to substitute services.** That breaks DI's lookup. Use `provideMock(AuthService, ...)` instead.
- **Asserting on shadow DOM internals when `shadow: 'open'`.** Reach for `handle.el.shadowRoot?.querySelector(...)`. For `shadow: 'none'`, query directly on `handle.el`.
- **Calling `mount` without `unmount` in long test suites.** Each mount adds a `<div>` to `document.body`; never unmounting leaks DOM and can trip subsequent assertions on selectors like `'button'`.
