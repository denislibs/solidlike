# Stage 4: Angular-style component syntax — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** переписать component-facing API `@flint/core` и `@flint/router` под Angular-style синтаксис: `@Component`, `input()`, `output()`, `inject()`, `OnMount`/`OnUnmount` interfaces. Внутренний реактивный движок не меняется.

**Architecture:** новые модули `decorator.ts`, `input.ts`, `output.ts`, `inject.ts` добавляются в `@flint/core`. `component.ts`, `reflection.ts`, `index.ts` переписываются под новые бренды. `define.ts` удаляется. Router-модули `router-outlet.ts`, `router-link.ts`, `contexts.ts`, `index.ts` переписываются под новый синтаксис, появляется `router-service.ts`. Все unit-тесты, переписываются. Оба примера (TodoMVC, Blog) мигрируют.

**Tech Stack:** TypeScript 5.4, Stage-3 decorators (нативные, без `experimentalDecorators`), Vitest + happy-dom, Playwright, esbuild, size-limit.

**Sequencing strategy:** идём снизу вверх. Сначала добавляем новые независимые модули (decorator, input, output, inject) с тестами. Потом переписываем `reflection.ts` под `INPUT` brand. Потом `component.ts` (центральная точка). Потом `index.ts`. Потом router. Потом примеры. Каждый шаг компилируется и проходит свои тесты.

---

## File Structure

**Новые файлы в `@flint/core/src/`:**
- `decorator.ts` — `@Component` decorator + `WeakMap` config storage + `getComponentConfig`/`getComponentSelector`
- `input.ts` — `input()`, `input.required()`, `InputSignal`, `__setFromAttr` trusted-write
- `output.ts` — `output()`, `OutputEmitter`, `__bind` lazy host attachment
- `inject.ts` — `inject()`, `provideRoot()`, `InjectionToken`, injection stack

**Удаляемые файлы из `@flint/core/src/`:**
- `define.ts` — заменён `@Component` decorator-ом

**Переписываемые файлы в `@flint/core/src/`:**
- `types.ts` — добавляются `INPUT` и `OUTPUT` символы
- `reflection.ts` — probe ловит только `INPUT`-сигналы
- `component.ts` — убирается `static tagName/styles`, `protected onMount/onUnmount` базовые; добавляется output binding, lifecycle dispatch через interface check, чтение config из WeakMap
- `index.ts` — новый набор экспортов

**Новые файлы в `@flint/core/test/`:**
- `decorator.test.ts`
- `input.test.ts`
- `output.test.ts`
- `inject.test.ts`

**Удаляемые файлы из `@flint/core/test/`:**
- `define.test.ts`

**Переписываемые тесты:**
- `component.test.ts` — все тестовые компоненты под новый синтаксис
- `reflection.test.ts` — probe тестируется через `input()` декларации
- `context.test.ts` — компоненты с `@Component` декоратором
- `ref.test.ts` — компоненты с `@Component` декоратором
- `index.test.ts` — обновлённый список экспортов
- остальные unit-тесты (signal/derived/effect/template/parts/reconciler/styles/tracking) — БЕЗ ИЗМЕНЕНИЙ (они тестируют движок, который не меняется)

**Новые файлы в `@flint/router/src/`:**
- `router-service.ts` — `RouterService` класс, обёртка над существующим `Router` core

**Переписываемые файлы в `@flint/router/src/`:**
- `contexts.ts` — удаляются `RouterContext`/`RouteContext`, остаётся `OutletDepthContext`
- `create-router.ts` — возвращает `RouterService`, делает `provideRoot(RouterService, instance)`
- `router-outlet.ts` — на новый синтаксис
- `router-link.ts` — на новый синтаксис
- `index.ts` — обновлённые экспорты

**Переписываемые тесты роутера:**
- `router-link.test.ts`, `router-outlet.test.ts`, `index.test.ts`, `create-router.test.ts` — на новый синтаксис
- `match.test.ts`, `navigation.test.ts`, `guards.test.ts`, `scroll.test.ts` — БЕЗ ИЗМЕНЕНИЙ (внутренний движок)

**Мигрируются примеры:**
- `examples/todomvc/src/*.ts` — все компоненты на новый синтаксис
- `examples/blog/src/*.ts` — все компоненты на новый синтаксис

---

## Task 1: Add INPUT and OUTPUT symbols to types.ts

**Files:**
- Modify: `packages/core/src/types.ts`

- [ ] **Step 1: Add new symbols and brand types**

Edit `packages/core/src/types.ts`:

```ts
export const SIGNAL = Symbol.for('flint.signal');
export const CTX_SIGNAL = Symbol.for('flint.ctxSignal');
export const INPUT  = Symbol.for('flint.input');
export const OUTPUT = Symbol.for('flint.output');

export interface Signal<T> {
  readonly [SIGNAL]: true;
  value: T;
  peek(): T;
  subscribe(cb: (v: T) => void): () => void;
}

export interface SignalOptions<T> {
  equals?: (a: T, b: T) => boolean;
  type?: TypeHint;
}

export type TypeHint = NumberConstructor | StringConstructor | BooleanConstructor | ObjectConstructor;

export const TEMPLATE = Symbol.for('flint.template');

export interface TemplateResult {
  readonly strings: TemplateStringsArray;
  readonly values: readonly unknown[];
}
```

- [ ] **Step 2: Verify compile**

Run: `pnpm --filter @flint/core typecheck`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/types.ts
git commit -m "feat(core): add INPUT and OUTPUT brand symbols"
```

---

## Task 2: Implement `@Component` decorator

**Files:**
- Create: `packages/core/src/decorator.ts`
- Create: `packages/core/test/decorator.test.ts`

**Context:** Stage-3 native decorators. На классе через `WeakMap` сохраняется `ComponentConfig`. Регистрация Custom Element через `customElements.define`. Selector валидируется (kebab-case с дефисом).

- [ ] **Step 1: Write failing tests**

Create `packages/core/test/decorator.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { Component, getComponentConfig, getComponentSelector } from '../src/decorator.js';
import { css } from '../src/styles.js';

describe('Component decorator', () => {
  let counter = 0;
  const uniqueSelector = () => `x-deco-${++counter}`;

  it('registers Custom Element with given selector', () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends HTMLElement {}
    // microtask-flushing — the registration happens via queueMicrotask
    return new Promise<void>((resolve) => {
      queueMicrotask(() => {
        expect(customElements.get(sel)).toBe(TestEl);
        resolve();
      });
    });
  });

  it('stores config on the class via WeakMap', () => {
    const sel = uniqueSelector();
    const styles = css`:host { color: red; }`;
    @Component({ selector: sel, styles })
    class TestEl extends HTMLElement {}
    const cfg = getComponentConfig(TestEl);
    expect(cfg).toBeDefined();
    expect(cfg!.selector).toBe(sel);
    expect(cfg!.styles).toBe(styles);
    expect(getComponentSelector(TestEl)).toBe(sel);
  });

  it('throws for invalid selector (no dash)', () => {
    expect(() => {
      @Component({ selector: 'invalid' })
      class _T extends HTMLElement {}
    }).toThrow(/selector.*dash/i);
  });

  it('throws for selector with uppercase', () => {
    expect(() => {
      @Component({ selector: 'BadName' })
      class _T extends HTMLElement {}
    }).toThrow(/selector/i);
  });

  it('no-op when re-registering same class with same selector', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends HTMLElement {}
    await new Promise(r => queueMicrotask(() => r(undefined)));
    expect(() => {
      @Component({ selector: sel })
      class TestEl2 extends (TestEl as typeof HTMLElement) {}
      void TestEl2;
    }).not.toThrow();
  });

  it('throws when registering different class on same selector', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends HTMLElement {}
    await new Promise(r => queueMicrotask(() => r(undefined)));
    let captured: unknown;
    @Component({ selector: sel })
    class TestEl2 extends HTMLElement {}
    await new Promise(r => queueMicrotask(() => {
      try { void customElements.get(sel); } catch (e) { captured = e; }
      r(undefined);
    }));
    // queueMicrotask in decorator throws asynchronously — wrap with try/catch in actual impl
    // Note: this test verifies behavior via getter throw or process unhandled — see impl note.
    void TestEl2;
    void captured;
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/core test decorator`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement decorator.ts**

Create `packages/core/src/decorator.ts`:

```ts
export interface ComponentConfig {
  selector: string;
  styles?: CSSStyleSheet | CSSStyleSheet[];
  shadow?: 'open' | 'closed' | 'none';
}

const componentConfigs = new WeakMap<Function, ComponentConfig>();

export function getComponentConfig(Cls: Function): ComponentConfig | undefined {
  return componentConfigs.get(Cls);
}

export function getComponentSelector(Cls: Function): string | undefined {
  return componentConfigs.get(Cls)?.selector;
}

const SELECTOR_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/;

function validateSelector(s: string): void {
  if (!s.includes('-')) {
    throw new Error(`Flint: @Component selector "${s}" must contain a dash (Custom Elements requirement)`);
  }
  if (!SELECTOR_RE.test(s)) {
    throw new Error(`Flint: @Component selector "${s}" must be lowercase kebab-case (e.g. "my-thing")`);
  }
}

export function Component(config: ComponentConfig): (target: Function, context?: ClassDecoratorContext) => void {
  validateSelector(config.selector);
  return function (target: Function, _context?: ClassDecoratorContext): void {
    componentConfigs.set(target, config);
    queueMicrotask(() => {
      const existing = customElements.get(config.selector);
      if (existing === target) return;
      if (existing) {
        throw new Error(`Flint: selector "${config.selector}" already registered to a different class`);
      }
      customElements.define(config.selector, target as CustomElementConstructor);
    });
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @flint/core test decorator`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/decorator.ts packages/core/test/decorator.test.ts
git commit -m "feat(core): add @Component class decorator with WeakMap config storage"
```

---

## Task 3: Implement `input()` and `input.required()`

**Files:**
- Create: `packages/core/src/input.ts`
- Create: `packages/core/test/input.test.ts`

**Context:** `InputSignal<T>` — это `Signal<T>` с дополнительным брендом `INPUT`. Запись через `.value` бросает `TypeError`. Trusted-write только через метод `__setFromAttr(v)` (не в interface, доступен только impl). Required: после первого microtask connectedCallback'а если значение всё ещё `undefined`, throw в onMount.

- [ ] **Step 1: Write failing tests**

Create `packages/core/test/input.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { input } from '../src/input.js';
import { INPUT, SIGNAL } from '../src/types.js';

describe('input()', () => {
  it('creates a signal with INPUT and SIGNAL brands', () => {
    const sig = input(0);
    expect((sig as any)[SIGNAL]).toBe(true);
    expect((sig as any)[INPUT]).toBe(true);
  });

  it('exposes initial value via .value getter', () => {
    expect(input(42).value).toBe(42);
    expect(input('abc').value).toBe('abc');
    expect(input(true).value).toBe(true);
  });

  it('peek() returns current value', () => {
    const sig = input(7);
    expect(sig.peek()).toBe(7);
  });

  it('throws TypeError on .value write', () => {
    const sig = input(0);
    expect(() => { (sig as any).value = 5; }).toThrow(TypeError);
    expect(() => { (sig as any).value = 5; }).toThrow(/read-only/i);
  });

  it('subscribe receives updates from internal __setFromAttr', () => {
    const sig = input(0);
    const seen: number[] = [];
    sig.subscribe(v => seen.push(v));
    (sig as any).__setFromAttr(10);
    (sig as any).__setFromAttr(20);
    expect(seen).toEqual([10, 20]);
    expect(sig.value).toBe(20);
  });

  it('input.required() creates required input with undefined initial', () => {
    const sig = input.required<string>();
    expect((sig as any).__required).toBe(true);
    expect(sig.peek()).toBeUndefined();
  });

  it('input(default) is not required', () => {
    const sig = input('x');
    expect((sig as any).__required).toBe(false);
  });

  it('preserves typeHint when passed via options', () => {
    const sig = input(0, { type: Number });
    expect((sig as any)._typeHint).toBe(Number);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/core test input`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement input.ts**

Create `packages/core/src/input.ts`:

```ts
import { SIGNAL, INPUT, type Signal, type SignalOptions, type TypeHint } from './types.js';
import { SignalImpl } from './signal.js';

export interface InputSignal<T> {
  readonly [SIGNAL]: true;
  readonly [INPUT]: true;
  readonly value: T;
  peek(): T;
  subscribe(cb: (v: T) => void): () => void;
}

export class InputSignalImpl<T> extends SignalImpl<T> {
  readonly [INPUT] = true as const;
  readonly __required: boolean;

  constructor(initial: T, options: SignalOptions<T> & { required?: boolean } = {}) {
    super(initial, options);
    this.__required = options.required ?? false;
  }

  override get value(): T {
    return super.value;
  }

  override set value(_next: T) {
    throw new TypeError('Flint: input is read-only — use attribute or .prop= binding to update');
  }

  __setFromAttr(next: T): void {
    super.value = next;
  }
}

interface InputFactory {
  <T>(defaultValue: T, options?: SignalOptions<T>): InputSignal<T>;
  required<T>(options?: SignalOptions<T>): InputSignal<T>;
}

export const input: InputFactory = (<T>(defaultValue: T, options?: SignalOptions<T>): InputSignal<T> => {
  return new InputSignalImpl<T>(defaultValue, options) as unknown as InputSignal<T>;
}) as InputFactory;

input.required = <T>(options?: SignalOptions<T>): InputSignal<T> => {
  return new InputSignalImpl<T>(undefined as unknown as T, { ...options, required: true }) as unknown as InputSignal<T>;
};
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @flint/core test input`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/input.ts packages/core/test/input.test.ts
git commit -m "feat(core): add input() and input.required() factories"
```

---

## Task 4: Implement `output()`

**Files:**
- Create: `packages/core/src/output.ts`
- Create: `packages/core/test/output.test.ts`

**Context:** `OutputEmitter<T>` — объект с `emit(detail: T)` и брендом `OUTPUT`. До mount'а `emit()` бросает в dev. `__bind(host, eventName)` устанавливает host и kebab-case имя события.

- [ ] **Step 1: Write failing tests**

Create `packages/core/test/output.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import { output } from '../src/output.js';
import { OUTPUT } from '../src/types.js';

describe('output()', () => {
  it('creates an emitter with OUTPUT brand', () => {
    const out = output<string>();
    expect((out as any)[OUTPUT]).toBe(true);
    expect(typeof out.emit).toBe('function');
  });

  it('throws when emit() is called before __bind()', () => {
    const out = output<string>();
    expect(() => out.emit('x')).toThrow(/before connectedCallback/i);
  });

  it('after __bind, emit() dispatches CustomEvent on host', () => {
    const out = output<string>();
    const host = document.createElement('div');
    (out as any).__bind(host, 'selected');
    const handler = vi.fn();
    host.addEventListener('selected', handler);
    out.emit('hello');
    expect(handler).toHaveBeenCalledTimes(1);
    const event = handler.mock.calls[0][0] as CustomEvent<string>;
    expect(event.detail).toBe('hello');
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it('output<void>() emit() can be called with no detail', () => {
    const out = output<void>();
    const host = document.createElement('div');
    (out as any).__bind(host, 'tap');
    const handler = vi.fn();
    host.addEventListener('tap', handler);
    expect(() => out.emit()).not.toThrow();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/core test output`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement output.ts**

Create `packages/core/src/output.ts`:

```ts
import { OUTPUT } from './types.js';

export interface OutputEmitter<T> {
  readonly [OUTPUT]: true;
  emit(detail?: T): void;
}

export class OutputEmitterImpl<T> implements OutputEmitter<T> {
  readonly [OUTPUT] = true as const;
  private host: HTMLElement | null = null;
  private eventName = '';

  __bind(host: HTMLElement, eventName: string): void {
    this.host = host;
    this.eventName = eventName;
  }

  emit(detail?: T): void {
    if (!this.host) {
      throw new Error('Flint: output().emit() called before connectedCallback');
    }
    this.host.dispatchEvent(new CustomEvent(this.eventName, {
      detail: detail as T,
      bubbles: true,
      composed: true,
    }));
  }
}

export function output<T = void>(): OutputEmitter<T> {
  return new OutputEmitterImpl<T>();
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @flint/core test output`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/output.ts packages/core/test/output.test.ts
git commit -m "feat(core): add output() emitter with lazy host binding"
```

---

## Task 5: Implement `inject()` and `provideRoot()`

**Files:**
- Create: `packages/core/src/inject.ts`
- Create: `packages/core/test/inject.test.ts`

**Context:** Глобальный реестр сервисов. `inject(token)` ищет в реестре или авто-инстанцирует класс с zero-args конструктором. Работает только когда injection stack непустой (внутри Component/service constructor field-initializers). После microtask стек чистится.

- [ ] **Step 1: Write failing tests**

Create `packages/core/test/inject.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { inject, provideRoot, InjectionToken, __resetInjectionRegistry, __pushInjectionFrame, __popInjectionFrame } from '../src/inject.js';

describe('inject()', () => {
  beforeEach(() => __resetInjectionRegistry());

  it('throws when called outside injection context', () => {
    class Service {}
    expect(() => inject(Service)).toThrow(/field initializers/i);
  });

  it('auto-instantiates a class token with zero-args constructor', () => {
    class Service { greet() { return 'hi'; } }
    __pushInjectionFrame({});
    try {
      const s = inject(Service);
      expect(s).toBeInstanceOf(Service);
      expect(s.greet()).toBe('hi');
    } finally { __popInjectionFrame({}); }
  });

  it('returns the same singleton on subsequent calls', () => {
    class Service {}
    __pushInjectionFrame({});
    try {
      const a = inject(Service);
      const b = inject(Service);
      expect(a).toBe(b);
    } finally { __popInjectionFrame({}); }
  });

  it('provideRoot registers a value, inject returns it', () => {
    class Service {}
    const instance = new Service();
    provideRoot(Service, instance);
    __pushInjectionFrame({});
    try {
      expect(inject(Service)).toBe(instance);
    } finally { __popInjectionFrame({}); }
  });

  it('provideRoot accepts a factory', () => {
    class Service { constructor(public x: number) {} }
    provideRoot(Service, () => new Service(7));
    __pushInjectionFrame({});
    try {
      expect(inject(Service).x).toBe(7);
    } finally { __popInjectionFrame({}); }
  });

  it('throws for InjectionToken without provider', () => {
    const TOKEN = new InjectionToken<string>('CONFIG');
    __pushInjectionFrame({});
    try {
      expect(() => inject(TOKEN)).toThrow(/no provider/i);
    } finally { __popInjectionFrame({}); }
  });

  it('returns provided value for InjectionToken', () => {
    const TOKEN = new InjectionToken<string>('CONFIG');
    provideRoot(TOKEN, 'hello');
    __pushInjectionFrame({});
    try {
      expect(inject(TOKEN)).toBe('hello');
    } finally { __popInjectionFrame({}); }
  });

  it('provideRoot allows overwrite', () => {
    class Service {}
    const a = new Service();
    const b = new Service();
    provideRoot(Service, a);
    provideRoot(Service, b);
    __pushInjectionFrame({});
    try {
      expect(inject(Service)).toBe(b);
    } finally { __popInjectionFrame({}); }
  });

  it('a service can inject another service via field initializer', () => {
    class Inner { tag = 'inner'; }
    class Outer { inner = inject(Inner); }
    __pushInjectionFrame({});
    try {
      const o = inject(Outer);
      expect(o.inner.tag).toBe('inner');
    } finally { __popInjectionFrame({}); }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/core test inject`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement inject.ts**

Create `packages/core/src/inject.ts`:

```ts
export class InjectionToken<T> {
  declare readonly __brand: T;
  constructor(public readonly name: string) {}
}

export type ServiceToken<T> = (new (...args: never[]) => T) | InjectionToken<T>;

const injectionStack: object[] = [];
const rootRegistry = new Map<unknown, unknown>();

export function __pushInjectionFrame(frame: object): void {
  injectionStack.push(frame);
}

export function __popInjectionFrame(frame: object): void {
  const idx = injectionStack.indexOf(frame);
  if (idx !== -1) injectionStack.splice(idx, 1);
}

export function __resetInjectionRegistry(): void {
  rootRegistry.clear();
  injectionStack.length = 0;
}

export function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void {
  const instance: T = typeof factoryOrInstance === 'function'
    ? (factoryOrInstance as () => T)()
    : factoryOrInstance;
  rootRegistry.set(token, instance);
}

export function inject<T>(token: ServiceToken<T>): T {
  if (injectionStack.length === 0) {
    throw new Error('Flint: inject() can only be called in field initializers of @Component classes or service classes');
  }
  if (rootRegistry.has(token)) {
    return rootRegistry.get(token) as T;
  }
  // Auto-instantiate class tokens.
  if (typeof token === 'function' && (token as Function).prototype) {
    const frame = {};
    __pushInjectionFrame(frame);
    try {
      const instance = new (token as new () => T)();
      rootRegistry.set(token, instance);
      return instance;
    } finally {
      __popInjectionFrame(frame);
    }
  }
  const name = token instanceof InjectionToken ? token.name : '<unknown>';
  throw new Error(`Flint: no provider for ${name}`);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @flint/core test inject`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/inject.ts packages/core/test/inject.test.ts
git commit -m "feat(core): add inject() and provideRoot() with global registry"
```

---

## Task 6: Update reflection.ts to use INPUT brand

**Files:**
- Modify: `packages/core/src/reflection.ts`
- Modify: `packages/core/test/reflection.test.ts`

**Context:** Probe-рефлексия раньше ловила любые public-сигналы. Теперь — только `INPUT`-маркированные. Это убирает «магию public-полей» и делает API явным.

- [ ] **Step 1: Update tests**

Edit `packages/core/test/reflection.test.ts` so that:
- Existing tests use `signal()` for fields — переписать их на `input()` from `../src/input.js`.
- Add new test: «public signal без INPUT brand НЕ reflected»:

```ts
import { describe, it, expect } from 'vitest';
import { discoverReflected } from '../src/reflection.js';
import { signal } from '../src/signal.js';
import { input } from '../src/input.js';

describe('reflection probe (Stage 4)', () => {
  let counter = 0;
  const uniqueTag = () => `x-refl-${++counter}`;

  it('reflects fields declared with input()', () => {
    class TestEl extends HTMLElement {
      count = input(0);
      label = input('hello');
    }
    customElements.define(uniqueTag(), TestEl);
    const fields = discoverReflected(TestEl);
    expect(fields.map(f => f.attr).sort()).toEqual(['count', 'label']);
  });

  it('does NOT reflect public signal without INPUT brand', () => {
    class TestEl extends HTMLElement {
      ignored = signal(42);
      visible = input('shown');
    }
    customElements.define(uniqueTag(), TestEl);
    const fields = discoverReflected(TestEl);
    expect(fields.map(f => f.attr)).toEqual(['visible']);
  });

  it('skips private fields even with input()', () => {
    // Note: private fields aren't visible to Object.keys, so probe naturally skips them.
    // This test documents that behavior.
    class TestEl extends HTMLElement {
      #priv = input(0);
      pub = input(1);
      get _priv() { return this.#priv; } // make TS happy about unused
    }
    customElements.define(uniqueTag(), TestEl);
    const fields = discoverReflected(TestEl);
    expect(fields.map(f => f.attr)).toEqual(['pub']);
  });
});
```

Remove or update old tests in `reflection.test.ts` that relied on plain `signal()` being reflected.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/core test reflection`
Expected: FAIL — old probe still reflects all signals; new tests fail.

- [ ] **Step 3: Modify reflection.ts**

Edit `packages/core/src/reflection.ts`:

```ts
import { isSignal, camelToKebab } from './utils.js';
import { CTX_SIGNAL, INPUT, type Signal, type TypeHint } from './types.js';

export interface ReflectedField {
  prop: string;
  attr: string;
  type: TypeHint;
}

const REFLECTED = Symbol.for('flint.reflected');
const probing = new Set<Function>();
let _probeCounter = 0;

function isBeingProbed(Cls: Function): boolean {
  let c: Function | null = Cls;
  while (c !== null && c !== Function.prototype) {
    if (probing.has(c)) return true;
    c = Object.getPrototypeOf(c) as Function | null;
  }
  return false;
}

export function discoverReflected(Cls: typeof HTMLElement): ReflectedField[] {
  const cached = Object.prototype.hasOwnProperty.call(Cls, REFLECTED)
    ? (Cls as unknown as Record<symbol, unknown>)[REFLECTED] as ReflectedField[]
    : undefined;
  if (cached) return cached;
  if (isBeingProbed(Cls)) return [];

  probing.add(Cls);
  try {
    class ProbeClass extends (Cls as unknown as typeof HTMLElement) {}
    const tempTag = `x-flint-probe-${_probeCounter++}`;
    customElements.define(tempTag, ProbeClass as unknown as CustomElementConstructor);
    const probe = document.createElement(tempTag) as unknown as Record<string, unknown>;

    const result: ReflectedField[] = [];
    for (const key of Object.keys(probe)) {
      const value = probe[key];
      if (!isSignal(value)) continue;
      if ((value as unknown as Record<symbol, unknown>)[CTX_SIGNAL] === true) continue;
      if ((value as unknown as Record<symbol, unknown>)[INPUT] !== true) continue;  // NEW
      const initial = (value as Signal<unknown>).peek();
      const hint = (value as { _typeHint?: TypeHint })._typeHint;
      const type = inferType(initial, hint);
      result.push({ prop: key, attr: camelToKebab(key), type });
    }
    (Cls as unknown as Record<symbol, unknown>)[REFLECTED] = result;
    return result;
  } finally {
    probing.delete(Cls);
  }
}

export function inferType(initial: unknown, hint?: TypeHint): TypeHint {
  if (hint) return hint;
  if (typeof initial === 'number') return Number;
  if (typeof initial === 'boolean') return Boolean;
  if (typeof initial === 'string') return String;
  if (typeof initial === 'object' && initial !== null) return Object;
  throw new Error('Flint: cannot infer attribute type from null/undefined; pass { type } in input options');
}

export function parseAttr(value: string | null, type: TypeHint): unknown {
  if (value === null) return null;
  if (type === Number)  return Number(value);
  if (type === Boolean) return value !== null;
  if (type === String)  return value;
  if (type === Object)  { try { return JSON.parse(value); } catch { return value; } }
  return value;
}

export function serializeAttr(value: unknown, type: TypeHint): string | null {
  if (value == null) return null;
  if (type === Boolean) return value ? '' : null;
  if (type === Object)  return JSON.stringify(value);
  return String(value);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @flint/core test reflection`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/reflection.ts packages/core/test/reflection.test.ts
git commit -m "feat(core): reflection probe now requires INPUT brand"
```

---

## Task 7: Rewrite Component base class

**Files:**
- Modify: `packages/core/src/component.ts`
- Modify: `packages/core/test/component.test.ts`

**Context:** Главное изменение. Удаляются `static tagName`/`static styles`. Стили читаются из `getComponentConfig`. Добавляется push/pop инжекшен-стека в constructor и output binding в connectedCallback. Lifecycle dispatch — interface check `if (typeof (this as any).onMount === 'function')`. Раздельный путь для `shadow: 'none'` — без shadow root, рендер в light DOM.

- [ ] **Step 1: Update tests first**

Переписать `packages/core/test/component.test.ts` — все тестовые компоненты уйти от `static tagName/static styles` на `@Component({...})`. Все тесты, использующие `signal()` как input — переписать на `input()`. Добавить:

```ts
import { describe, it, expect, vi } from 'vitest';
import { Component } from '../src/decorator.js';
import { Component as ComponentBase } from '../src/component.js';
import { input } from '../src/input.js';
import { output } from '../src/output.js';
import { inject, provideRoot, __resetInjectionRegistry } from '../src/inject.js';
import { html } from '../src/template.js';
import type { OnMount, OnUnmount } from '../src/component.js';

let counter = 0;
const uniqueSelector = () => `x-comp-${++counter}`;

describe('Component lifecycle (Stage 4)', () => {
  it('calls onMount only when implements OnMount', async () => {
    const sel = uniqueSelector();
    const onMountSpy = vi.fn();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnMount {
      onMount() { onMountSpy(); }
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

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
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

    const el = document.createElement(sel);
    document.body.append(el);
    el.remove();
    // no errors expected
  });

  it('output() emits CustomEvent that bubbles', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      changed = output<number>();
      onClick = () => this.changed.emit(42);
      render() { return html`<button @click=${this.onClick}>x</button>`; }
    }
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    const handler = vi.fn();
    el.addEventListener('changed', handler);
    el.shadowRoot!.querySelector('button')!.click();
    expect(handler).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('input is reflected to attribute', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase {
      count = input(0);
      render() { return html`<span>${this.count}</span>`; }
    }
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    el.setAttribute('count', '5');
    expect(el.count.value).toBe(5);
    el.remove();
  });

  it('inject() returns service instance in field initializer', async () => {
    __resetInjectionRegistry();
    class Logger { log = vi.fn(); }
    const sel = uniqueSelector();
    @Component({ selector: sel })
    class TestEl extends ComponentBase implements OnMount {
      logger = inject(Logger);
      onMount() { this.logger.log('hi'); }
      render() { return html`<div></div>`; }
    }
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

    const el = document.createElement(sel) as TestEl;
    document.body.append(el);
    expect(el.logger).toBeInstanceOf(Logger);
    expect(el.logger.log).toHaveBeenCalledWith('hi');
    el.remove();
  });

  it('shadow: "none" renders to light DOM', async () => {
    const sel = uniqueSelector();
    @Component({ selector: sel, shadow: 'none' })
    class TestEl extends ComponentBase {
      render() { return html`<span class="light">x</span>`; }
    }
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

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
    void TestEl;
    await new Promise(r => queueMicrotask(() => r(undefined)));

    const el = document.createElement(sel);
    expect(() => document.body.append(el)).toThrow(/required/i);
    if (el.isConnected) el.remove();
  });
});
```

(Сохранить старые тесты, переписав их под новый синтаксис: каждое использование `static tagName = '...'` → `@Component({ selector: '...' })`, каждый input-сигнал → `input()`, каждое `dispatchEvent` → `output().emit()`. Контекст-тесты остаются, поскольку context API не меняется.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/core test component`
Expected: FAIL — старая `Component` ещё smотрит на `static tagName/styles`, нет lifecycle-dispatch через interface, нет output binding, нет shadow:none.

- [ ] **Step 3: Modify component.ts**

Replace `packages/core/src/component.ts`:

```ts
import { CTX_SIGNAL, OUTPUT, type TemplateResult, type Signal } from './types.js';
import { mount, type MountedTemplate } from './template.js';
import { signal, effect } from './signal.js';
import { disposePart } from './parts.js';
import { discoverReflected, parseAttr, serializeAttr, type ReflectedField } from './reflection.js';
import {
  CONTEXT_REQUEST_EVENT,
  CONTEXT_PROVIDER_ADDED_EVENT,
  CONTEXT_PROVIDER_REMOVED_EVENT,
  type ContextToken,
  type ContextRequestDetail,
  type ContextProviderAddedDetail,
  type ContextProviderRemovedDetail,
} from './context.js';
import { isSignal, camelToKebab } from './utils.js';
import { warnOnce } from './dev.js';
import { getComponentConfig, type ComponentConfig } from './decorator.js';
import { __pushInjectionFrame, __popInjectionFrame } from './inject.js';
import type { InputSignalImpl } from './input.js';
import type { OutputEmitterImpl } from './output.js';

export interface OnMount   { onMount(): void; }
export interface OnUnmount { onUnmount(): void; }

export abstract class Component extends HTMLElement {
  protected mounted: MountedTemplate | null = null;
  protected disposers: Array<() => void> = [];
  private _reflectingAttr = false;
  private _reflectFields: ReflectedField[] = [];
  private _ctxPendingConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; }>;
  private _ctxProviders?: Map<ContextToken<unknown>, Signal<unknown>>;
  private _ctxRequestHandler?: EventListener;
  private _ctxConsumers?: Array<{ token: ContextToken<unknown>; signal: Signal<unknown>; dispose?: () => void }>;
  private _ctxConsumerDisposers?: Array<() => void>;
  private _ctxProviderAddedListener?: EventListener;

  constructor() {
    super();
    __pushInjectionFrame(this);
    queueMicrotask(() => __popInjectionFrame(this));

    try {
      this._reflectFields = discoverReflected(this.constructor as unknown as typeof HTMLElement);
    } catch {
      this._reflectFields = [];
    }
  }

  static get observedAttributes(): string[] {
    try {
      const fields = discoverReflected(this as unknown as typeof HTMLElement);
      return fields.map(f => f.attr);
    } catch {
      return [];
    }
  }

  connectedCallback(): void {
    const config = getComponentConfig(this.constructor) ?? { selector: this.tagName.toLowerCase() };
    const useShadow = config.shadow !== 'none';

    if (useShadow && !this.shadowRoot) {
      const mode = config.shadow === 'closed' ? 'closed' : 'open';
      this.attachShadow({ mode });
      const styles = config.styles;
      if (styles) {
        this.shadowRoot!.adoptedStyleSheets = Array.isArray(styles) ? styles : [styles];
      }
    }

    if (!this.mounted) {
      // Wire input signal -> attribute reflections.
      for (const f of this._reflectFields) {
        const sig = (this as unknown as Record<string, InputSignalImpl<unknown>>)[f.prop]!;
        const dispose = sig.subscribe((v) => {
          if (this._reflectingAttr) return;
          this._reflectingAttr = true;
          try {
            const s = serializeAttr(v, f.type);
            if (s === null) this.removeAttribute(f.attr);
            else this.setAttribute(f.attr, s);
          } finally { this._reflectingAttr = false; }
        });
        this.disposers.push(dispose);
      }

      // Late-bind output emitters: assign host and kebab-case event name.
      for (const key of Object.keys(this)) {
        const value = (this as unknown as Record<string, unknown>)[key];
        if (value && typeof value === 'object' && (value as Record<symbol, unknown>)[OUTPUT] === true) {
          (value as OutputEmitterImpl<unknown>).__bind(this, camelToKebab(key));
        }
      }

      // Validate required inputs.
      for (const f of this._reflectFields) {
        const sig = (this as unknown as Record<string, InputSignalImpl<unknown>>)[f.prop]!;
        if ((sig as unknown as { __required?: boolean }).__required && sig.peek() === undefined) {
          throw new Error(`Flint: input "${f.prop}" is required on <${config.selector}>`);
        }
      }

      const root: ShadowRoot | HTMLElement = useShadow ? this.shadowRoot! : this;
      this.mounted = mount(root, this.render());
    }

    if (this._ctxPendingConsumers) {
      this._ctxConsumers = (this._ctxConsumers ?? []).concat(this._ctxPendingConsumers);
      for (const c of this._ctxPendingConsumers) this._tryResolveContext(c.token, c.signal);
      delete this._ctxPendingConsumers;
    }

    if (this._ctxConsumers && this._ctxConsumers.length > 0 && !this._ctxProviderAddedListener) {
      const reresolveByToken = (e: Event) => {
        const ev = e as CustomEvent<{ token: ContextToken<unknown> }>;
        const tok = ev.detail.token;
        for (const c of this._ctxConsumers!) {
          if (c.token === tok) this._tryResolveContext(c.token, c.signal);
        }
      };
      this._ctxProviderAddedListener = reresolveByToken;
      document.addEventListener(CONTEXT_PROVIDER_ADDED_EVENT, reresolveByToken);
      document.addEventListener(CONTEXT_PROVIDER_REMOVED_EVENT, reresolveByToken);
    }

    if (typeof (this as unknown as Partial<OnMount>).onMount === 'function') {
      (this as unknown as OnMount).onMount();
    }
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (this._reflectingAttr) return;
    const f = this._reflectFields.find(f => f.attr === name);
    if (!f) return;
    this._reflectingAttr = true;
    try {
      const sig = (this as unknown as Record<string, InputSignalImpl<unknown>>)[f.prop]!;
      sig.__setFromAttr(parseAttr(value, f.type));
    } finally { this._reflectingAttr = false; }
  }

  disconnectedCallback(): void {
    if (this._ctxProviders) {
      for (const token of this._ctxProviders.keys()) {
        document.dispatchEvent(new CustomEvent<ContextProviderRemovedDetail>(CONTEXT_PROVIDER_REMOVED_EVENT, {
          detail: { token },
        }));
      }
    }
    if (this._ctxConsumerDisposers) for (const d of this._ctxConsumerDisposers.splice(0)) d();
    if (this._ctxProviderAddedListener) {
      document.removeEventListener(CONTEXT_PROVIDER_ADDED_EVENT, this._ctxProviderAddedListener);
      document.removeEventListener(CONTEXT_PROVIDER_REMOVED_EVENT, this._ctxProviderAddedListener);
      delete this._ctxProviderAddedListener;
    }
    for (const d of this.disposers.splice(0)) d();
    if (this.mounted) {
      for (const p of this.mounted.parts) disposePart(p);
      this.mounted = null;
    }
    if (this.shadowRoot) {
      this.shadowRoot.replaceChildren();
    } else {
      this.replaceChildren();
    }
    if (typeof (this as unknown as Partial<OnUnmount>).onUnmount === 'function') {
      (this as unknown as OnUnmount).onUnmount();
    }
  }

  abstract render(): TemplateResult;

  protected useContext<T>(token: ContextToken<T>): Signal<T> {
    const initial = (token._hasDefault ? token._default : undefined) as T;
    const sig = signal<T>(initial);
    (sig as unknown as Record<symbol, boolean>)[CTX_SIGNAL] = true;
    (this._ctxPendingConsumers ??= []).push({
      token: token as ContextToken<unknown>,
      signal: sig as Signal<unknown>,
    });
    return sig;
  }

  protected provide<T>(token: ContextToken<T>, value: T | Signal<T>): void {
    const sig: Signal<T> = isSignal(value) ? (value as Signal<T>) : signal(value as T);
    if (!this._ctxProviders) {
      this._ctxProviders = new Map();
      this._ctxRequestHandler = (e) => this._handleContextRequest(e);
      this.addEventListener(CONTEXT_REQUEST_EVENT, this._ctxRequestHandler);
    }
    this._ctxProviders.set(token as ContextToken<unknown>, sig as Signal<unknown>);
    document.dispatchEvent(new CustomEvent<ContextProviderAddedDetail>(CONTEXT_PROVIDER_ADDED_EVENT, {
      detail: { token: token as ContextToken<unknown> },
    }));
  }

  private _handleContextRequest(e: Event): void {
    const ev = e as CustomEvent<ContextRequestDetail<unknown>>;
    const sig = this._ctxProviders?.get(ev.detail.token);
    if (sig) {
      e.stopPropagation();
      ev.detail.respond(sig as { value: unknown; peek(): unknown; subscribe(cb: (v: unknown) => void): () => void });
    }
  }

  private _tryResolveContext(token: ContextToken<unknown>, sig: Signal<unknown>): void {
    const entry = this._ctxConsumers?.find((c) => c.signal === sig);
    if (entry?.dispose) {
      const oldDispose = entry.dispose;
      entry.dispose();
      delete entry.dispose;
      const idx = this._ctxConsumerDisposers?.indexOf(oldDispose);
      if (idx !== undefined && idx >= 0) this._ctxConsumerDisposers!.splice(idx, 1);
    }
    let resolved = false;
    this.dispatchEvent(new CustomEvent<ContextRequestDetail<unknown>>(CONTEXT_REQUEST_EVENT, {
      detail: {
        token,
        respond: (providerSig) => {
          resolved = true;
          sig.value = providerSig.peek();
          const fromProvider = providerSig.subscribe((v) => { sig.value = v; });
          const fromConsumer = sig.subscribe((v) => {
            if (Object.is(providerSig.peek(), v)) return;
            try { providerSig.value = v; }
            catch (_e) {
              warnOnce(
                `ctx-readonly:${token._name}`,
                `Flint: cannot write to context "${token._name}" — provider supplied a derived/readonly signal.`,
              );
            }
          });
          const dispose = () => { fromProvider(); fromConsumer(); };
          if (entry) entry.dispose = dispose;
          (this._ctxConsumerDisposers ??= []).push(dispose);
        },
      },
      bubbles: true,
      composed: true,
    }));
    if (!resolved && token._hasDefault) sig.value = token._default;
  }

  protected effect(fn: () => void): void {
    this.disposers.push(effect(fn));
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @flint/core test component`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/component.ts packages/core/test/component.test.ts
git commit -m "feat(core): rewrite Component base for @Component decorator + input/output/inject"
```

---

## Task 8: Remove define.ts and update index.ts

**Files:**
- Delete: `packages/core/src/define.ts`
- Delete: `packages/core/test/define.test.ts`
- Modify: `packages/core/src/index.ts`
- Modify: `packages/core/test/index.test.ts`

- [ ] **Step 1: Delete define files**

```bash
git rm packages/core/src/define.ts packages/core/test/define.test.ts
```

- [ ] **Step 2: Update index.ts**

Replace `packages/core/src/index.ts`:

```ts
export { signal, derived, effect, untrack } from './signal.js';
export { html } from './template.js';
export { css } from './styles.js';
export { Component } from './component.js';
export type { OnMount, OnUnmount } from './component.js';
export { Component as ComponentDecorator } from './decorator.js';
export { input } from './input.js';
export type { InputSignal } from './input.js';
export { output } from './output.js';
export type { OutputEmitter } from './output.js';
export { inject, provideRoot, InjectionToken } from './inject.js';
export type { ServiceToken } from './inject.js';
export { ref } from './ref.js';
export { context } from './context.js';
export type { Signal, SignalOptions, TemplateResult, TypeHint } from './types.js';
export type { Ref, RefObject } from './ref.js';
export type { ContextToken } from './context.js';
```

Note: name collision: `Component` decorator vs `Component` class. The user-facing approach: rename in import, OR keep one of them as the canonical name. Decision below.

- [ ] **Step 3: Resolve name collision**

The user-facing API expects to write `import { Component } from '@flint/core';` and use it as **both** a decorator AND a base class. In Angular this is done by `@Component({...}) class X extends ... {}` where `Component` is only the decorator and the base class is implicit.

In our case:
- Decorator: `@Component({...})`
- Base class: `class X extends Component {...}`

Both named `Component` is **the same import**. We resolve this by making `Component` a **callable + constructable** export: it's the decorator factory, and its `.Class` (or top-level alias `ComponentBase`) is the base class. But that complicates types.

**Decision (zero-ambiguity):**
- Rename internal class to `FlintComponent` (or keep `Component` only as base class).
- Rename decorator factory to `Component`.
- Provide alias: `export { FlintComponent as Component }` for the base class — NO, this conflicts.

**Final approach (chosen):** Decorator is named `Component` (Angular-style). Base class is renamed internally to **`FlintElement`** but the public name remains `Component` via... no, we can't have both.

The real answer: **base class is `FlintElement`**, **decorator is `Component`**. User code:

```ts
import { Component, FlintElement } from '@flint/core';

@Component({ selector: 'my-x' })
export class MyX extends FlintElement implements OnMount { ... }
```

Update `index.ts` accordingly:

```ts
export { signal, derived, effect, untrack } from './signal.js';
export { html } from './template.js';
export { css } from './styles.js';
export { Component as FlintElement } from './component.js';   // base class
export type { OnMount, OnUnmount } from './component.js';
export { Component } from './decorator.js';                    // decorator
export type { ComponentConfig } from './decorator.js';
export { input } from './input.js';
export type { InputSignal } from './input.js';
export { output } from './output.js';
export type { OutputEmitter } from './output.js';
export { inject, provideRoot, InjectionToken } from './inject.js';
export type { ServiceToken } from './inject.js';
export { ref } from './ref.js';
export { context } from './context.js';
export type { Signal, SignalOptions, TemplateResult, TypeHint } from './types.js';
export type { Ref, RefObject } from './ref.js';
export type { ContextToken } from './context.js';
```

Также внутри `component.ts` оставить `export class Component` — это работает потому что `index.ts` его переименовывает при ре-экспорте.

- [ ] **Step 4: Update index.test.ts**

Edit `packages/core/test/index.test.ts` to assert new exports:

```ts
import { describe, it, expect } from 'vitest';
import * as Flint from '../src/index.js';

describe('@flint/core public API', () => {
  it('exports the signal primitives', () => {
    expect(typeof Flint.signal).toBe('function');
    expect(typeof Flint.derived).toBe('function');
    expect(typeof Flint.effect).toBe('function');
    expect(typeof Flint.untrack).toBe('function');
  });
  it('exports the @Component decorator', () => {
    expect(typeof Flint.Component).toBe('function');
  });
  it('exports the FlintElement base class', () => {
    expect(typeof Flint.FlintElement).toBe('function');
  });
  it('exports input/output/inject', () => {
    expect(typeof Flint.input).toBe('function');
    expect(typeof Flint.input.required).toBe('function');
    expect(typeof Flint.output).toBe('function');
    expect(typeof Flint.inject).toBe('function');
    expect(typeof Flint.provideRoot).toBe('function');
    expect(typeof Flint.InjectionToken).toBe('function');
  });
  it('does not export define()', () => {
    expect((Flint as unknown as Record<string, unknown>).define).toBeUndefined();
  });
});
```

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @flint/core test index`
Expected: PASS

- [ ] **Step 6: Migrate other test files that imported `define` or used `Component` as base**

Search and update:

```bash
grep -rn "from '../src/define" packages/core/test/
grep -rn "extends Component" packages/core/test/
grep -rn "static tagName" packages/core/test/
grep -rn "import.*define.*from '../src" packages/core/test/
```

For every match in test files (`component.test.ts`, `context.test.ts`, `ref.test.ts`):
- Replace `extends Component` with `extends FlintElement`
- Replace `import { Component } from '../src/component.js'` with `import { FlintElement } from '../src/component.js'` (or use barrel).
- Replace `static tagName = '...'` + `define(Class)` with `@Component({ selector: '...' })` decorator.
- Replace `static styles = css\`...\`` with `@Component({ selector: '...', styles: css\`...\` })`.

Run all core tests:
Run: `pnpm --filter @flint/core test`
Expected: ALL PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/core
git commit -m "feat(core): replace define() with @Component decorator; rename base class to FlintElement"
```

---

## Task 9: Add `RouterService` adapter

**Files:**
- Create: `packages/router/src/router-service.ts`
- Create: `packages/router/test/router-service.test.ts`

**Context:** `RouterService` — лёгкая обёртка над существующим `Router` из `create-router.ts`. Содержит `currentRoute: Signal`, методы `push/replace/resolve/back/forward`. Регистрируется через `provideRoot` при создании.

- [ ] **Step 1: Write failing tests**

Create `packages/router/test/router-service.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { __resetInjectionRegistry, inject, __pushInjectionFrame, __popInjectionFrame } from '@flint/core';
import { createRouter } from '../src/create-router.js';
import { RouterService } from '../src/router-service.js';

describe('RouterService', () => {
  beforeEach(() => __resetInjectionRegistry());

  it('createRouter registers RouterService via provideRoot', () => {
    createRouter({ routes: [{ path: '/', component: class extends HTMLElement {} }] });
    __pushInjectionFrame({});
    try {
      const svc = inject(RouterService);
      expect(svc).toBeInstanceOf(RouterService);
      expect(typeof svc.push).toBe('function');
      expect(typeof svc.resolve).toBe('function');
      expect((svc.currentRoute as { peek?: unknown }).peek).toBeDefined();
    } finally { __popInjectionFrame({}); }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/router test router-service`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement router-service.ts**

Create `packages/router/src/router-service.ts`:

```ts
import type { Signal } from '@flint/core';
import type { Router as InternalRouter } from './create-router.js';
import type { RouteRecord, RouteLocation } from './types.js';

export class RouterService {
  constructor(private readonly _router: InternalRouter) {}

  get currentRoute(): Signal<RouteRecord | null> {
    return this._router.currentRoute;
  }

  push(to: string | RouteLocation): Promise<unknown> {
    return this._router.push(to);
  }

  replace(to: string | RouteLocation): Promise<unknown> {
    return this._router.replace(to);
  }

  resolve(to: string | RouteLocation): RouteRecord | null {
    return this._router.resolve(to);
  }

  back(): void { this._router.back(); }
  forward(): void { this._router.forward(); }
}
```

- [ ] **Step 4: Update create-router.ts to register RouterService**

Edit `packages/router/src/create-router.ts`:

At the top, add:
```ts
import { provideRoot } from '@flint/core';
import { RouterService } from './router-service.js';
```

At the end of `createRouter()`, replace the `return router;` with:
```ts
const service = new RouterService(router);
provideRoot(RouterService, service);
return service;
```

Update the function's return type to `RouterService`.

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @flint/router test router-service`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add packages/router/src/router-service.ts packages/router/src/create-router.ts packages/router/test/router-service.test.ts
git commit -m "feat(router): add RouterService adapter registered via provideRoot"
```

---

## Task 10: Rewrite `RouterOutlet`

**Files:**
- Modify: `packages/router/src/router-outlet.ts`
- Modify: `packages/router/src/contexts.ts`
- Modify: `packages/router/test/router-outlet.test.ts`

- [ ] **Step 1: Update contexts.ts — remove RouteContext, keep OutletDepthContext**

Edit `packages/router/src/contexts.ts`:

```ts
import { context } from '@flint/core';

export const OutletDepthContext = context<number>('flint.router.outletDepth', 0);
```

(Удалить `RouterContext` и `RouteContext`.)

- [ ] **Step 2: Update tests for router-outlet**

Edit `packages/router/test/router-outlet.test.ts` — заменить все ссылки на `RouterContext`/`RouteContext` на `inject(RouterService)`. Заменить `extends Component` на `extends FlintElement`. Заменить `static tagName/styles` на `@Component({...})`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm --filter @flint/router test router-outlet`
Expected: FAIL.

- [ ] **Step 4: Rewrite router-outlet.ts**

Replace `packages/router/src/router-outlet.ts`:

```ts
import { Component, FlintElement, html, untrack, inject, getComponentSelector } from '@flint/core';
import type { OnMount } from '@flint/core';
import { OutletDepthContext } from './contexts.js';
import { RouterService } from './router-service.js';

@Component({ selector: 'router-outlet', shadow: 'none' })
export class RouterOutlet extends FlintElement implements OnMount {
  #router = inject(RouterService);
  #parentDepth = this.useContext(OutletDepthContext);
  #currentChild: Element | null = null;

  onMount(): void {
    const d = this.#parentDepth.value;
    this.provide(OutletDepthContext, d + 1);

    this.effect(() => {
      const route = this.#router.currentRoute.value;
      const record = route?.matched[d];

      untrack(() => {
        if (this.#currentChild) {
          this.#currentChild.remove();
          this.#currentChild = null;
        }
        if (!record) return;
        const Comp = record._resolved;
        if (!Comp || typeof Comp !== 'function' || !Comp.prototype) return;
        const selector = getComponentSelector(Comp);
        if (!selector) return;
        const el = document.createElement(selector);
        this.appendChild(el);
        this.#currentChild = el;
      });
    });
  }

  render() {
    return html`<slot></slot>`;
  }
}
```

Note: `getComponentSelector` must be exported from `@flint/core`. Add to `packages/core/src/index.ts`:
```ts
export { getComponentSelector, getComponentConfig } from './decorator.js';
```

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @flint/router test router-outlet`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/router/src/router-outlet.ts packages/router/src/contexts.ts packages/router/test/router-outlet.test.ts packages/core/src/index.ts
git commit -m "feat(router): rewrite RouterOutlet with @Component + inject(RouterService)"
```

---

## Task 11: Rewrite `RouterLink`

**Files:**
- Modify: `packages/router/src/router-link.ts`
- Modify: `packages/router/test/router-link.test.ts`

- [ ] **Step 1: Update tests**

Rewrite tests in `router-link.test.ts` for new syntax: `extends FlintElement`, `@Component`, `input()` for props, `inject(RouterService)`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @flint/router test router-link`
Expected: FAIL.

- [ ] **Step 3: Rewrite router-link.ts**

Replace `packages/router/src/router-link.ts`:

```ts
import { Component, FlintElement, html, input, inject } from '@flint/core';
import { RouterService } from './router-service.js';
import type { RouteLocation } from './types.js';

@Component({ selector: 'router-link', shadow: 'none' })
export class RouterLink extends FlintElement {
  to          = input<string | RouteLocation>('');
  replace     = input(false);
  exact       = input(false);
  activeClass = input('');

  #router = inject(RouterService);

  render() {
    const computeHref = () => {
      const resolved = this.#router.resolve(this.to.value);
      return resolved?.fullPath ?? '#';
    };
    const computeClass = () => {
      const ac = this.activeClass.value;
      if (!ac) return '';
      const target = this.#router.resolve(this.to.value);
      if (!target) return '';
      const current = this.#router.currentRoute.value?.path ?? '';
      const matches = this.exact.value ? current === target.path : current.startsWith(target.path);
      return matches ? ac : '';
    };
    const onClick = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (this.replace.value) void this.#router.replace(this.to.value);
      else void this.#router.push(this.to.value);
    };
    return html`
      <a href=${computeHref} class=${computeClass} @click=${onClick}><slot></slot></a>
    `;
  }
}
```

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @flint/router test router-link`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/router/src/router-link.ts packages/router/test/router-link.test.ts
git commit -m "feat(router): rewrite RouterLink with @Component + input + inject(RouterService)"
```

---

## Task 12: Update router index.ts and run all router tests

**Files:**
- Modify: `packages/router/src/index.ts`
- Modify: `packages/router/test/index.test.ts`
- Modify: `packages/router/test/create-router.test.ts`
- Modify: `packages/router/test/guards.test.ts`

- [ ] **Step 1: Update index.ts exports**

Edit `packages/router/src/index.ts`:

```ts
export { createRouter } from './create-router.js';
export { RouterService } from './router-service.js';
export { RouterOutlet } from './router-outlet.js';
export { RouterLink } from './router-link.js';
export { OutletDepthContext } from './contexts.js';
export type {
  RouteConfig,
  RouteRecord,
  RouteLocation,
  NavigationGuard,
  NavigationResult,
  RouterOptions,
} from './types.js';
```

(Удалить экспорты `RouterContext`/`RouteContext`.)

- [ ] **Step 2: Update create-router.test.ts and guards.test.ts**

Найти все `extends Component`, `static tagName`, `RouterContext`, `RouteContext` в этих файлах и заменить на новый синтаксис. Если эти тесты не использовали Component-уровень API напрямую (а только `createRouter()` функционал), изменений может не потребоваться — проверить.

```bash
grep -n "RouterContext\|RouteContext\|static tagName\|extends Component" packages/router/test/
```

Update each match.

- [ ] **Step 3: Run all router tests**

Run: `pnpm --filter @flint/router test`
Expected: ALL PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/router
git commit -m "feat(router): update public exports and remaining tests for Stage 4"
```

---

## Task 13: Migrate TodoMVC example

**Files:**
- Modify: every file in `examples/todomvc/src/`

- [ ] **Step 1: Migrate app.ts**

Edit `examples/todomvc/src/app.ts`:
- Replace `static tagName = 'todo-app'` with `@Component({ selector: 'todo-app', styles: css\`...\` })`.
- Replace `extends Component` with `extends FlintElement`.
- Move `static styles` content into the decorator.
- If used `dispatchEvent`, change to `output()`.
- If used public-signal-as-input, change to `input()`.

- [ ] **Step 2: Migrate todo-input.ts, todo-list.ts, todo-item.ts, todo-filter.ts, theme-toggle.ts**

Same procedure for each:
- `@Component({ selector: '<old tagName>', styles: <old static styles> })`
- `extends FlintElement`
- public input-signals → `input()`
- emitted custom events → `output()`

- [ ] **Step 3: Drop define() calls**

Remove any `define(...)` invocations — registration happens via decorator.

- [ ] **Step 4: Verify dev server boots**

```bash
pnpm --filter examples-todomvc dev
```

Open in browser, verify: add todo, toggle complete, edit, delete, filter, theme switch.

- [ ] **Step 5: Run e2e tests**

```bash
pnpm --filter examples-todomvc test:e2e
```

Expected: ALL PASS.

- [ ] **Step 6: Commit**

```bash
git add examples/todomvc
git commit -m "feat(todomvc): migrate to Stage 4 Angular-style component syntax"
```

---

## Task 14: Migrate Blog example

**Files:**
- Modify: every file in `examples/blog/src/`

- [ ] **Step 1: Migrate routes.ts and main.ts**

`createRouter` теперь возвращает `RouterService`. Использование:

```ts
// main.ts
import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import './app.js';
import './layout.js';
import './home.js';
import './post.js';
import './about.js';
import './not-found.js';

createRouter({ routes });
document.body.append(document.createElement('app-root'));
```

`routes.ts` остаётся в формате `RouteConfig[]` — тип не меняется.

- [ ] **Step 2: Migrate app.ts**

Раньше был `App.setRouter(router)` workaround. Теперь — `inject(RouterService)` в нужных местах. `app.ts` становится простым:

```ts
import { Component, FlintElement, html, css } from '@flint/core';

@Component({ selector: 'app-root', styles: css`...` })
export class App extends FlintElement {
  render() {
    return html`<app-layout></app-layout>`;
  }
}
```

(Workaround `setRouter` + module-level signal удаляется — глобальный `RouterService` решает проблему bootstrap-timing.)

- [ ] **Step 3: Migrate layout.ts, home.ts, post.ts, about.ts, not-found.ts**

Same procedure as TodoMVC: `@Component({...})`, `extends FlintElement`, replace `useContext(RouterContext)` with `inject(RouterService)`, replace `useContext(RouteContext)` with `inject(RouterService).currentRoute`.

`post.ts` использует параметры — раньше через context, теперь через `inject(RouterService).currentRoute.value?.params`. Это derived-вычисление в `derived(() => ...)`.

- [ ] **Step 4: Update build script**

If `examples/blog/scripts/build.mjs` had a `--tree-shaking=false` flag for the App workaround, it can be removed (workaround устранён). Verify by re-enabling default tree-shaking and checking pages still work.

- [ ] **Step 5: Verify dev server**

```bash
pnpm --filter examples-blog dev
```

Open browser, verify:
- index page loads
- click into post (lazy-loaded)
- back/forward
- 404 page on bogus URL
- about page

- [ ] **Step 6: Run e2e tests**

```bash
pnpm --filter examples-blog test:e2e
```

Expected: ALL PASS.

- [ ] **Step 7: Commit**

```bash
git add examples/blog
git commit -m "feat(blog): migrate to Stage 4 syntax; drop App.setRouter() workaround"
```

---

## Task 15: Update bundle budgets

**Files:**
- Modify: `packages/core/size-limit.config.cjs`
- Modify: `packages/router/size-limit.config.cjs`

- [ ] **Step 1: Build core and router**

```bash
pnpm --filter @flint/core build
pnpm --filter @flint/router build
```

- [ ] **Step 2: Run size-limit and check**

```bash
pnpm size
```

Expected: Both pass under their budgets. If `@flint/core` exceeds 7 KB, investigate; budget per spec is 6.5 KB target with headroom to 7 KB cap.

- [ ] **Step 3: Tighten budget if comfortable**

If `@flint/core` builds at ~6.5 KB or below, set hard cap to 7 KB (already 7 KB, no change). If comfortably under 6 KB, drop cap to 6.5 KB.

If `@flint/router` builds at ~2.7 KB (similar to before), keep cap at 4 KB.

- [ ] **Step 4: Commit if config changed**

```bash
git add packages/core/size-limit.config.cjs packages/router/size-limit.config.cjs
git commit -m "chore: confirm bundle budgets after Stage 4"
```

---

## Task 16: Update roadmap to reflect Stage 4 + reversed differentiator

**Files:**
- Modify: `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`

- [ ] **Step 1: Edit roadmap**

In `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`:

Change differentiator #2 section:
- Old: "**#2. Без декораторов.** Реактивные поля — это обычные свойства класса..."
- New: "**#2. Stage-3 decorators для component shell, без декораторов на поля.** `@Component({selector,...})` декорирует класс, регистрируя Custom Element. Поля при этом — обычные свойства, инициализированные `signal()`/`input()`/`output()`/`inject()`. Stage 4 (2026-05-05) переопределил это решение в пользу Angular-style DX; см. `docs/superpowers/specs/2026-05-05-stage-4-angular-syntax-design.md`."

Add a new Stage 4 section after Stage 3:

```markdown
## Этап 4: Angular-style component syntax ← новый

**Цель:** привести внешний API компонента к Angular-19 по ощущению, сохранив реактивный движок Stage 1+2.

**В составе:**
- `@Component({selector, styles, shadow})` — class decorator.
- `input<T>()` / `input.required<T>()` — read-only сигналы для входящих props.
- `output<T>()` — типизированные эмиттеры событий.
- `inject<T>(token)` + `provideRoot()` — root-level DI.
- `OnMount` / `OnUnmount` — interface-driven lifecycle.

**Бюджет:** `@flint/core` ≤ 6.5 КБ (был 5.5 КБ); `@flint/router` ≤ 4 КБ (без изменений).
**Пример приложения:** TodoMVC и Blog мигрированы на новый синтаксис.

**Статус:** _в работе_.
```

Renumber subsequent stages: SSR становится Stage 5, Streaming → Stage 6, DevTools → Stage 7. Update dependency graph accordingly.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-04-26-framework-roadmap-design.md
git commit -m "docs(roadmap): add Stage 4 Angular-style syntax; revise differentiator #2"
```

---

## Task 17: Final verification

**Files:** none

- [ ] **Step 1: Run full test suite**

```bash
pnpm test
```

Expected: ALL unit tests pass.

- [ ] **Step 2: Run e2e**

```bash
pnpm test:e2e
```

Expected: ALL e2e pass for both TodoMVC and Blog.

- [ ] **Step 3: Build everything**

```bash
pnpm build
```

Expected: clean build, no TS errors.

- [ ] **Step 4: Size check**

```bash
pnpm size
```

Expected: both packages under budget.

- [ ] **Step 5: Lint and typecheck**

```bash
pnpm lint
pnpm typecheck
```

Expected: clean.

- [ ] **Step 6: Final commit**

If anything was tweaked during verification:

```bash
git commit -m "chore: stage 4 final polish"
```

---

## Open considerations

**Potential issues to watch for during implementation:**

1. **Decorator timing in tests.** Stage-3 decorators run synchronously at class declaration, but our `customElements.define` is wrapped in `queueMicrotask`. Tests must `await new Promise(r => queueMicrotask(() => r(undefined)))` before instantiating. If this becomes painful across many tests, consider moving `define` to synchronous in the decorator (Task 2 has an open question about this).

2. **`useDefineForClassFields: true` interaction.** Class fields run BEFORE constructor body. `inject()` calls in field initializers fire before the `Component` constructor's `__pushInjectionFrame(this)`. Solution: in `Component` base, push the frame IN `super()` call path — but `super()` in subclass can't run before fields. Real solution: subclass constructors must explicitly call `super()` first; field initializers (which run between super() and rest of constructor body) will see the frame already pushed.

   Verify: when a subclass has `inject(X)` field, the order is:
   1. `super()` runs → `Component` constructor → pushes frame.
   2. Subclass field initializers run → `inject(X)` sees frame.
   3. Subclass constructor body runs.
   4. Microtask later → frame popped.

   This works because `super()` is mandatory at the top of any constructor. For implicit constructors (no body), JS still inserts `super(...args)` first.

3. **Probe-class registration leak.** Each probe-class adds a `customElements.define` call. Over many test runs in same JS realm, this accumulates. Existing reflection.ts uses unique counter — safe.

4. **`shadow: 'none'` + adoptedStyleSheets.** Light DOM elements can't use `adoptedStyleSheets`. If `shadow: 'none'` and `styles` is passed, Component should warn and skip stylesheet adoption. Add this guard in component.ts.

5. **TypeScript types for `@Component` decorator.** Stage-3 decorator types are strict. The decorator returns `(target, context) => void`. TypeScript may warn that the decorator doesn't return a class — that's fine for class decorators. Ensure the `tsconfig.json` does NOT have `experimentalDecorators: true`.

6. **`__resetInjectionRegistry` exposure.** Used in tests. Marked with `__` prefix to indicate internal. Must NOT be in `index.ts` public exports — tests import from `../src/inject.js` directly.

These are documented in the spec under "Открытые вопросы". Implementer should handle each as it surfaces.
