# Stage 5: Hierarchical DI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Заменить flat `inject()` на hierarchical injector tree с `@Component({ providers })`, `useClass`/`useValue`/`useFactory`/`useExisting`, `InjectionToken({factory, providedIn:'root'})`. Удалить `context()/provide()/useContext()` — единственный механизм DI.

**Architecture:** новый `Injector` класс с parent ref + cache + cycle-detect. Глобальный `currentInjector` стек устанавливается в `Component` constructor (так чтобы subclass field-init `inject()` calls видели свой injector), в `connectedCallback` (оборачивает `mount()`), в `Component.effect` (capture owner), в `parts.ts` `reactive()` (capture owner per-part). Удаляется `context.ts` целиком, плюс `_ctx*` поля и context-event broadcast в `component.ts`. Router заменяет `OutletDepthContext` на `OutletDepth` класс с factory + `skipSelf`. TodoMVC заменяет `ThemeContext` на `ThemeService` класс.

**Tech Stack:** TypeScript 5.4, ES2022, native Stage-3 decorators (vitest config с `esbuild.target: 'es2022'`), Vitest + happy-dom, Playwright, esbuild 0.25, size-limit.

**Sequencing strategy:** Снизу вверх. Injector class независим (T1). inject() обёртка над injector (T2). Component connect to injector via constructor (T3). parts.ts capture owner (T4). Decorator parses providers (T5). После того как новый механизм работает, удаляем старый context (T6) с миграцией тестов (T7). Затем мигрируем router (T8) и TodoMVC (T9). Финал — budget + roadmap + verification (T10–T11).

---

## File Structure

**Новые файлы в `@flint/core/src/`:**
- `injector.ts` — `Injector`, `ProviderEntry`, `parseProviders`, `currentInjector`, `rootInjector`.

**Удаляемые файлы:**
- `packages/core/src/context.ts`
- `packages/core/test/context.test.ts`

**Переписываемые в `@flint/core/src/`:**
- `inject.ts` — обёртка над `Injector`; `inject()` берёт `currentInjector`; `InjectionToken` расширяется опциями.
- `component.ts` — добавляется `_injector`, push/pop `currentInjector` в ctor + connectedCallback; убираются ВСЕ `_ctx*` поля, `useContext`, `provide`, broadcast handlers.
- `decorator.ts` — `ComponentConfig.providers` поле; парсинг providers в Map.
- `reflection.ts` — убрать `CTX_SIGNAL` skip (skip больше не нужен — context-сигналов нет).
- `types.ts` — удалить `CTX_SIGNAL` symbol.
- `index.ts` — удалить `context` и `ContextToken`; добавить (если ещё нет) `Injector`/`Provider`-типы для удобства.
- `parts.ts` — `reactive()` capture owner injector, restore в эффект-callback'е.

**Новые/переписываемые тесты:**
- `injector.test.ts` (новый) — unit-тесты Injector класса.
- `inject.test.ts` — расширяется hierarchical-сценариями, options, factory-context.
- `component.test.ts` — заменяются context-related тесты на providers-related.
- `index.test.ts` — обновляется список экспортов.
- `parts.test.ts` — добавляется тест что эффект внутри части видит владельца injector.

**Router (`packages/router/src/`):**
- `contexts.ts` — заменяется на `outlet-depth.ts` (новое имя; экспортирует `OutletDepth` класс).
- `router-outlet.ts` — `OutletDepthContext` → `OutletDepth` через `providers` + factory.
- `index.ts` — удалить `OutletDepthContext` экспорт; (при желании) экспортировать `OutletDepth`.

**TodoMVC (`examples/todomvc/src/`):**
- `contexts.ts` — удаляется.
- `services/theme.service.ts` — новый файл с `ThemeService` классом (или inline в `app.ts`).
- `app.ts` — `providers: [ThemeService]` в декораторе; `inject(ThemeService)` вместо `provide(ThemeContext, ...)`.
- `theme-toggle.ts` — `inject(ThemeService)` вместо `useContext(ThemeContext)`.

---

## Task 1: Implement `Injector` class

**Files:**
- Create: `packages/core/src/injector.ts`
- Create: `packages/core/test/injector.test.ts`

**Context:** Сердце Stage 5. Класс хранит `parent`, `providers: Map<token, ProviderEntry>`, `cache: Map<token, instance>`. `_resolve(token)` ищет в cache → providers → walks parent → root fallback. Cycle-detection через `resolving: Set`.

- [ ] **Step 1: Write failing tests**

Create `packages/core/test/injector.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { Injector, parseProviders, getRootInjector, getCurrentInjector, setCurrentInjector } from '../src/injector.js';
import { InjectionToken } from '../src/inject.js';

describe('Injector', () => {
  it('caches resolution within same injector', () => {
    class S { id = Math.random(); }
    const inj = new Injector(null, parseProviders([S]));
    expect(inj.get(S)).toBe(inj.get(S));
  });

  it('walks parent when token not found locally', () => {
    class S { tag = 'parent'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, new Map());
    expect(child.get(S).tag).toBe('parent');
  });

  it('child overrides parent', () => {
    class S { tag = 'default'; }
    class S2 extends S { override tag = 'child'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    expect(child.get(S).tag).toBe('child');
    expect(parent.get(S).tag).toBe('default');
  });

  it('useValue returns the literal', () => {
    const TOKEN = new InjectionToken<number>('NUM');
    const inj = new Injector(null, parseProviders([{ provide: TOKEN, useValue: 42 }]));
    expect(inj.get(TOKEN)).toBe(42);
  });

  it('useFactory invokes factory once and caches', () => {
    let count = 0;
    const TOKEN = new InjectionToken<number>('NUM');
    const inj = new Injector(null, parseProviders([{ provide: TOKEN, useFactory: () => ++count }]));
    expect(inj.get(TOKEN)).toBe(1);
    expect(inj.get(TOKEN)).toBe(1);
  });

  it('useExisting delegates to another token', () => {
    class A { tag = 'a'; }
    const ALIAS = new InjectionToken<A>('ALIAS');
    const inj = new Injector(null, parseProviders([A, { provide: ALIAS, useExisting: A }]));
    expect(inj.get(ALIAS)).toBe(inj.get(A));
  });

  it('detects cyclic dependency', () => {
    class A {}
    const inj = new Injector(null, parseProviders([
      { provide: A, useFactory: () => inj.get(A) },
    ]));
    expect(() => inj.get(A)).toThrow(/cyclic/i);
  });

  it('skipSelf walks past current injector', () => {
    class S { tag = 'parent'; }
    class S2 { tag = 'child'; }
    const parent = new Injector(null, parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    expect(child.get(S, { skipSelf: true }).tag).toBe('parent');
  });

  it('returns undefined for optional missing token', () => {
    const TOKEN = new InjectionToken<string>('MISSING');
    const inj = new Injector(null, new Map());
    expect(inj.get(TOKEN, { optional: true })).toBeUndefined();
  });

  it('throws for missing non-optional token', () => {
    const TOKEN = new InjectionToken<string>('MISSING');
    const inj = new Injector(null, new Map());
    expect(() => inj.get(TOKEN)).toThrow(/no provider/i);
  });

  it('factory runs in injector that owns it (cycle protection works per-injector)', () => {
    class P { tag = 'p'; }
    const TOKEN = new InjectionToken<string>('T');
    const parent = new Injector(null, parseProviders([
      P,
      { provide: TOKEN, useFactory: () => `wrap:${getCurrentInjector()!.get(P).tag}` },
    ]));
    expect(parent.get(TOKEN)).toBe('wrap:p');
  });
});

describe('currentInjector global', () => {
  it('initially is rootInjector', () => {
    expect(getCurrentInjector()).toBe(getRootInjector());
  });

  it('setCurrentInjector swaps and returns prev', () => {
    const root = getRootInjector();
    const fake = new Injector(null, new Map());
    const prev = setCurrentInjector(fake);
    expect(prev).toBe(root);
    expect(getCurrentInjector()).toBe(fake);
    setCurrentInjector(prev);
    expect(getCurrentInjector()).toBe(root);
  });
});

describe('parseProviders', () => {
  it('shorthand class becomes useClass', () => {
    class S {}
    const m = parseProviders([S]);
    expect(m.get(S)).toEqual({ kind: 'class', cls: S });
  });

  it('useValue', () => {
    const T = new InjectionToken<number>('N');
    const m = parseProviders([{ provide: T, useValue: 7 }]);
    expect(m.get(T)).toEqual({ kind: 'value', value: 7 });
  });

  it('useFactory', () => {
    const T = new InjectionToken<number>('N');
    const fn = () => 7;
    const m = parseProviders([{ provide: T, useFactory: fn }]);
    expect(m.get(T)).toEqual({ kind: 'factory', factory: fn });
  });

  it('useClass', () => {
    class A {} class B {}
    const m = parseProviders([{ provide: A, useClass: B }]);
    expect(m.get(A)).toEqual({ kind: 'class', cls: B });
  });

  it('useExisting', () => {
    class A {} class B {}
    const m = parseProviders([{ provide: A, useExisting: B }]);
    expect(m.get(A)).toEqual({ kind: 'existing', target: B });
  });

  it('later provider for same token wins', () => {
    const T = new InjectionToken<number>('N');
    const m = parseProviders([
      { provide: T, useValue: 1 },
      { provide: T, useValue: 2 },
    ]);
    expect((m.get(T) as { kind: string; value: number }).value).toBe(2);
  });
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `pnpm --filter @flint/core test injector`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement injector.ts**

Create `packages/core/src/injector.ts`:

```ts
import { InjectionToken, type ServiceToken } from './inject.js';

export type Provider<T = unknown> =
  | (new (...args: never[]) => T)
  | { provide: ServiceToken<T>; useClass: new (...args: never[]) => T }
  | { provide: ServiceToken<T>; useValue: T }
  | { provide: ServiceToken<T>; useFactory: () => T }
  | { provide: ServiceToken<T>; useExisting: ServiceToken<T> };

export type ProviderEntry =
  | { kind: 'class';    cls: new (...args: never[]) => unknown }
  | { kind: 'value';    value: unknown }
  | { kind: 'factory';  factory: () => unknown }
  | { kind: 'existing'; target: ServiceToken<unknown> };

export function parseProviders(providers: readonly Provider[]): Map<unknown, ProviderEntry> {
  const map = new Map<unknown, ProviderEntry>();
  for (const p of providers) {
    if (typeof p === 'function') {
      map.set(p, { kind: 'class', cls: p as new (...args: never[]) => unknown });
      continue;
    }
    if ('useClass' in p)    { map.set(p.provide, { kind: 'class',    cls: p.useClass as new (...args: never[]) => unknown }); continue; }
    if ('useValue' in p)    { map.set(p.provide, { kind: 'value',    value: p.useValue }); continue; }
    if ('useFactory' in p)  { map.set(p.provide, { kind: 'factory',  factory: p.useFactory as () => unknown }); continue; }
    if ('useExisting' in p) { map.set(p.provide, { kind: 'existing', target: p.useExisting }); continue; }
    throw new Error('Flint: invalid provider config');
  }
  return map;
}

let currentInjector: Injector | null = null;

export function getCurrentInjector(): Injector | null { return currentInjector; }
export function setCurrentInjector(next: Injector | null): Injector | null {
  const prev = currentInjector;
  currentInjector = next;
  return prev;
}

export class Injector {
  private cache = new Map<unknown, unknown>();
  private resolving = new Set<unknown>();

  constructor(
    public readonly parent: Injector | null,
    private readonly providers: Map<unknown, ProviderEntry>,
  ) {}

  get<T>(token: ServiceToken<T>, options: { optional: true; skipSelf?: boolean }): T | undefined;
  get<T>(token: ServiceToken<T>, options?: { optional?: false; skipSelf?: boolean }): T;
  get<T>(token: ServiceToken<T>, options?: { optional?: boolean; skipSelf?: boolean }): T | undefined {
    const start = options?.skipSelf ? this.parent : this;
    if (!start) return rootFallback<T>(token, options?.optional ?? false);
    return start._resolve(token, options?.optional ?? false) as T | undefined;
  }

  private _resolve<T>(token: ServiceToken<T>, optional: boolean): unknown {
    if (this.cache.has(token)) return this.cache.get(token);

    const entry = this.providers.get(token);
    if (entry) {
      if (this.resolving.has(token)) {
        throw new Error(`Flint: cyclic DI for ${nameOf(token)}`);
      }
      this.resolving.add(token);
      try {
        const instance = this._instantiate(entry);
        this.cache.set(token, instance);
        return instance;
      } finally {
        this.resolving.delete(token);
      }
    }

    if (this.parent) return this.parent._resolve(token, optional);

    return rootFallback<T>(token, optional);
  }

  private _instantiate(entry: ProviderEntry): unknown {
    if (entry.kind === 'value') return entry.value;
    if (entry.kind === 'existing') return this._resolve(entry.target, false);

    // useClass / useFactory: run in this injector's context.
    const prev = setCurrentInjector(this);
    try {
      if (entry.kind === 'factory') return entry.factory();
      return new entry.cls();
    } finally {
      setCurrentInjector(prev);
    }
  }

  dispose(): void {
    this.cache.clear();
    this.resolving.clear();
  }
}

function nameOf(token: unknown): string {
  if (token instanceof InjectionToken) return token.name;
  if (typeof token === 'function') return token.name || '<anonymous class>';
  return '<unknown>';
}

const rootInjector = new Injector(null, new Map());
currentInjector = rootInjector;

export function getRootInjector(): Injector { return rootInjector; }

function rootFallback<T>(token: ServiceToken<T>, optional: boolean): T | undefined {
  // Auto-instantiate class with no providers.
  if (typeof token === 'function' && (token as Function).prototype) {
    if (rootInjector['cache'].has(token)) return rootInjector['cache'].get(token) as T;
    const prev = setCurrentInjector(rootInjector);
    try {
      const instance = new (token as new () => T)();
      rootInjector['cache'].set(token, instance);
      return instance;
    } finally {
      setCurrentInjector(prev);
    }
  }
  // InjectionToken with providedIn:'root' + factory.
  if (token instanceof InjectionToken && token._factory && token._providedIn === 'root') {
    if (rootInjector['cache'].has(token)) return rootInjector['cache'].get(token) as T;
    const prev = setCurrentInjector(rootInjector);
    try {
      const instance = token._factory() as T;
      rootInjector['cache'].set(token, instance);
      return instance;
    } finally {
      setCurrentInjector(prev);
    }
  }
  if (optional) return undefined;
  throw new Error(`Flint: no provider for ${nameOf(token)}`);
}
```

- [ ] **Step 4: Run tests, verify they pass**

Run: `pnpm --filter @flint/core test injector`
Expected: PASS.

- [ ] **Step 5: Run full test suite**

`pnpm --filter @flint/core test`
Expected: ALL pass (existing tests unaffected — Injector is a new file).

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/injector.ts packages/core/test/injector.test.ts
git commit -m "feat(core): add Injector class with hierarchical resolution"
```

---

## Task 2: Update `inject()` to use `currentInjector` + `InjectionToken` factory

**Files:**
- Modify: `packages/core/src/inject.ts`
- Modify: `packages/core/test/inject.test.ts`

**Context:** `inject()` теперь обёртка над `currentInjector.get(token, options)`. `InjectionToken` расширяется опциями `providedIn: 'root'` + `factory`. Совместимость с Stage 4 `provideRoot` сохраняется.

- [ ] **Step 1: Update tests**

Replace `packages/core/test/inject.test.ts` with hierarchical-aware tests:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { inject, provideRoot, InjectionToken } from '../src/inject.js';
import { Injector, parseProviders, setCurrentInjector, getRootInjector } from '../src/injector.js';

beforeEach(() => {
  // reset root injector cache and currentInjector to root
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

describe('inject()', () => {
  it('throws when called outside an injection context', () => {
    setCurrentInjector(null);
    class S {}
    expect(() => inject(S)).toThrow(/injection context/i);
  });

  it('auto-instantiates class with no providers from root', () => {
    class S { tag = 'auto'; }
    expect(inject(S).tag).toBe('auto');
  });

  it('returns same root singleton', () => {
    class S {}
    expect(inject(S)).toBe(inject(S));
  });

  it('provideRoot registers a value', () => {
    class S {}
    const i = new S();
    provideRoot(S, i);
    expect(inject(S)).toBe(i);
  });

  it('provideRoot accepts a factory', () => {
    class S { constructor(public x: number) {} }
    provideRoot(S, () => new S(7));
    expect(inject(S).x).toBe(7);
  });

  it('hierarchical: child injector overrides root', () => {
    class S { tag = 'root'; }
    provideRoot(S, { tag: 'root' } as S);
    class S2 { tag = 'child'; }
    const child = new Injector(getRootInjector(), parseProviders([{ provide: S, useClass: S2 }]));
    setCurrentInjector(child);
    expect(inject(S).tag).toBe('child');
  });

  it('optional returns undefined for missing token', () => {
    const TOKEN = new InjectionToken<string>('OPT');
    expect(inject(TOKEN, { optional: true })).toBeUndefined();
  });

  it('optional throws when token not optional', () => {
    const TOKEN = new InjectionToken<string>('REQ');
    expect(() => inject(TOKEN)).toThrow(/no provider/i);
  });

  it('skipSelf walks past current injector', () => {
    class S { tag = 'parent'; }
    class S2 { tag = 'child'; }
    const parent = new Injector(getRootInjector(), parseProviders([S]));
    const child = new Injector(parent, parseProviders([{ provide: S, useClass: S2 }]));
    setCurrentInjector(child);
    expect(inject(S, { skipSelf: true }).tag).toBe('parent');
  });

  it('InjectionToken with providedIn:root + factory auto-resolves', () => {
    const TOKEN = new InjectionToken<string>('T', { providedIn: 'root', factory: () => 'hello' });
    expect(inject(TOKEN)).toBe('hello');
    expect(inject(TOKEN)).toBe('hello'); // cached
  });

  it('InjectionToken without provider+factory throws', () => {
    const TOKEN = new InjectionToken<string>('NOFACT');
    expect(() => inject(TOKEN)).toThrow(/no provider/i);
  });
});
```

(Удалить старые тесты использующие `__pushInjectionFrame`/`__popInjectionFrame` — заменены на `setCurrentInjector`.)

- [ ] **Step 2: Run tests, verify failures**

Run: `pnpm --filter @flint/core test inject`
Expected: FAIL.

- [ ] **Step 3: Rewrite `packages/core/src/inject.ts`**

```ts
import { Injector, getCurrentInjector, getRootInjector } from './injector.js';

export interface InjectionTokenOptions<T> {
  providedIn?: 'root';
  factory?: () => T;
}

export class InjectionToken<T> {
  declare readonly __brand: T;
  readonly _providedIn?: 'root';
  readonly _factory?: () => T;
  constructor(public readonly name: string, options?: InjectionTokenOptions<T>) {
    if (options?.providedIn) (this as { _providedIn: 'root' })._providedIn = options.providedIn;
    if (options?.factory)    (this as { _factory: () => T })._factory = options.factory;
  }
}

export type ServiceToken<T> = (new (...args: never[]) => T) | InjectionToken<T>;

export interface InjectOptions {
  optional?: boolean;
  skipSelf?: boolean;
}

export function inject<T>(token: ServiceToken<T>): T;
export function inject<T>(token: ServiceToken<T>, options: { optional: true; skipSelf?: boolean }): T | undefined;
export function inject<T>(token: ServiceToken<T>, options?: InjectOptions): T | undefined {
  const injector = getCurrentInjector();
  if (!injector) {
    throw new Error('Flint: inject() can only be called in injection context (Component constructor / field initializer / factory)');
  }
  return injector.get(token, options as { optional: true; skipSelf?: boolean });
}

export function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void {
  const root = getRootInjector() as unknown as {
    providers: Map<unknown, { kind: 'value'; value: unknown }>;
    cache: Map<unknown, unknown>;
  };
  const instance: T = typeof factoryOrInstance === 'function'
    ? (factoryOrInstance as () => T)()
    : factoryOrInstance;
  // Bypass parseProviders — write directly as 'value' entry, AND seed cache to keep semantics of "already-resolved".
  root.providers.set(token, { kind: 'value', value: instance });
  root.cache.set(token, instance);
}
```

Удалить из inject.ts старые helpers `__pushInjectionFrame`, `__popInjectionFrame`, `__resetInjectionRegistry` — заменены `setCurrentInjector`.

Если они импортируются откуда-то (из tests или router-service), либо мигрировать тоже либо предоставить compat-shim. Рекомендую убрать целиком и обновить вызывающие файлы.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @flint/core test inject`
Expected: PASS.

- [ ] **Step 5: Run full test suite to identify breakages**

Run: `pnpm --filter @flint/core test`

Expected breakages: tests using `__pushInjectionFrame`/`__popInjectionFrame`/`__resetInjectionRegistry`. Update them to use `setCurrentInjector`/explicit cleanup. Identifiable matches:

```bash
grep -rn "__pushInjectionFrame\|__popInjectionFrame\|__resetInjectionRegistry" packages/core/test/ packages/router/test/ packages/router/src/
```

For each, replace with `setCurrentInjector(injector)` / `setCurrentInjector(prev)` patterns.

- [ ] **Step 6: Typecheck**

Run: `pnpm --filter @flint/core typecheck`
Expected: clean. (Router may still fail until later tasks.)

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/inject.ts packages/core/test/inject.test.ts
git commit -m "feat(core): inject() resolves through currentInjector; InjectionToken factory support"
```

---

## Task 3: Component base class integration with Injector

**Files:**
- Modify: `packages/core/src/component.ts`
- Modify: `packages/core/test/component.test.ts`

**Context:** Каждый Component инстанс получает свой `Injector` в constructor. Parent = `currentInjector` на момент создания. После создания, `currentInjector = this._injector` синхронно — subclass field-init увидит это. Restore делает CALLER (mount/connectedCallback).

- [ ] **Step 1: Update component tests with hierarchical scenarios**

Update `packages/core/test/component.test.ts` — REPLACE the inject() test:

```ts
it('inject() returns service instance in field initializer', async () => {
  // remove the old test that imported __resetInjectionRegistry
});
```

Add new tests:

```ts
import { provideRoot } from '../src/inject.js';
import { setCurrentInjector, getRootInjector } from '../src/injector.js';

beforeEach(() => {
  (getRootInjector() as unknown as { cache: Map<unknown, unknown> }).cache.clear();
  (getRootInjector() as unknown as { providers: Map<unknown, unknown> }).providers.clear();
  setCurrentInjector(getRootInjector());
});

it('inject() resolves root singleton in subclass field initializer', async () => {
  class Service { tag = 'svc'; }
  const sel = uniqueSelector();
  @Component({ selector: sel })
  class TestEl extends ComponentBase {
    svc = inject(Service);
    render() { return html`<div></div>`; }
  }
  void TestEl;
  await new Promise(r => queueMicrotask(() => r(undefined)));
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
    render() { return html`<span>${this.svc.tag}</span>`; }
  }

  @Component({
    selector: parentSel,
    providers: [{ provide: Service, useClass: ServiceB }],
  })
  class Parent extends ComponentBase {
    svc = inject(Service);
    render() { return html`<${childSel}></${childSel}>`; }
  }
  void Child; void Parent;
  await new Promise(r => queueMicrotask(() => r(undefined)));

  const el = document.createElement(parentSel) as Parent;
  document.body.append(el);
  expect(el.svc.tag).toBe('subtree');
  const child = el.shadowRoot!.querySelector(childSel) as Child;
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

  @Component({ selector: ASel, providers: [{ provide: L, useFactory: () => ({ id: 42 } as L) }] })
  class A extends ComponentBase {
    render() { return html`<${BSel}></${BSel}>`; }
  }
  void A; void B;
  await new Promise(r => queueMicrotask(() => r(undefined)));

  const el = document.createElement(ASel) as A;
  document.body.append(el);
  const b = el.shadowRoot!.querySelector(BSel) as B;
  expect(b.l.id).toBe(42);
  el.remove();
});
```

Remove tests that referenced old `__resetInjectionRegistry` / `__pushInjectionFrame`.

Remove ALL `useContext` / `provide` / `ThemeContext` style tests — their migration happens in T6/T7. Mark/comment them temporarily if needed (will be DELETED in T6).

- [ ] **Step 2: Run tests, verify they fail**

Run: `pnpm --filter @flint/core test component`
Expected: FAIL.

- [ ] **Step 3: Modify `packages/core/src/component.ts`**

Replace `Component` constructor + connectedCallback + disconnectedCallback (keep input/output binding logic untouched but surrounded by injector-set/reset):

Imports — replace context imports with injector imports:

```ts
// REMOVE these:
import { CONTEXT_REQUEST_EVENT, CONTEXT_PROVIDER_ADDED_EVENT, CONTEXT_PROVIDER_REMOVED_EVENT, type ContextToken, type ContextRequestDetail, type ContextProviderAddedDetail, type ContextProviderRemovedDetail } from './context.js';

// ADD this:
import { Injector, parseProviders, setCurrentInjector, getCurrentInjector, getRootInjector } from './injector.js';
import type { Provider } from './injector.js';
```

Constructor body — replace existing context-frame management with injector creation:

```ts
constructor() {
  super();
  // Create my own injector. Parent = whatever was current at construction time.
  const parent = getCurrentInjector() ?? getRootInjector();
  const cfg = getComponentConfig(this.constructor);
  const providers = cfg?.providers ? parseProviders(cfg.providers) : new Map();
  this._injector = new Injector(parent, providers);

  // Set as current so subclass field initializers see it.
  // Restoration is the responsibility of whoever invoked us (mount() / connectedCallback / new()).
  setCurrentInjector(this._injector);

  try {
    this._reflectFields = discoverReflected(this.constructor as unknown as typeof HTMLElement);
  } catch {
    this._reflectFields = [];
  }
}
```

Add `_injector` field declaration:

```ts
public readonly _injector!: Injector;  // initialised in constructor
```

(Mark `!` because TS doesn't see strict-init through `setCurrentInjector` side-effect. Or use a declare.)

`connectedCallback` — wrap mount with currentInjector context, dispatch `onMount`:

```ts
connectedCallback(): void {
  const config = getComponentConfig(this.constructor) ?? { selector: this.tagName.toLowerCase() };
  const useShadow = config.shadow !== 'none';

  if (useShadow && !this.shadowRoot) {
    const mode = config.shadow === 'closed' ? 'closed' : 'open';
    this.attachShadow({ mode });
    if (config.styles) {
      this.shadowRoot!.adoptedStyleSheets = Array.isArray(config.styles) ? config.styles : [config.styles];
    }
  }

  if (!this.mounted) {
    // [reflection setup + output binding + required check loops — keep existing code from Stage 4]
    // ...
    
    const root: ShadowRoot | HTMLElement = useShadow ? this.shadowRoot! : this;

    const prev = setCurrentInjector(this._injector);
    try {
      this.mounted = mount(root, this.render());
    } finally {
      setCurrentInjector(prev);
    }
  }

  if (typeof (this as unknown as Partial<OnMount>).onMount === 'function') {
    (this as unknown as OnMount).onMount();
  }
}
```

`disconnectedCallback` — keep cleanup logic, REMOVE all `_ctx*` handling:

```ts
disconnectedCallback(): void {
  for (const d of this.disposers.splice(0)) d();
  if (this.mounted) {
    for (const p of this.mounted.parts) disposePart(p);
    this.mounted = null;
  }
  if (this.shadowRoot) this.shadowRoot.replaceChildren();
  else this.replaceChildren();
  if (typeof (this as unknown as Partial<OnUnmount>).onUnmount === 'function') {
    (this as unknown as OnUnmount).onUnmount();
  }
  this._injector.dispose();
}
```

`Component.effect(fn)`:

```ts
protected effect(fn: () => void): void {
  const owner = this._injector;
  this.disposers.push(effect(() => {
    const prev = setCurrentInjector(owner);
    try { fn(); } finally { setCurrentInjector(prev); }
  }));
}
```

REMOVE methods entirely (CTX cleanup):
- `useContext<T>(token)` ← gone
- `provide<T>(token, value)` ← gone
- `_handleContextRequest`, `_tryResolveContext` ← gone

REMOVE fields:
- `_ctxPendingConsumers`, `_ctxProviders`, `_ctxRequestHandler`, `_ctxConsumers`, `_ctxConsumerDisposers`, `_ctxProviderAddedListener`.

(These will be cleaned in T6 fully — but T3's component rewrite naturally drops them because they're not in the new file.)

Update `decorator.ts` to add `providers?: Provider[]` to `ComponentConfig` — this is part of T5 but the type declaration is needed here. Add `providers?: Provider[]` interim if T5 is strictly later. **Recommend doing T5 step's type declaration as part of T3 to enable typecheck to pass.**

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @flint/core test component`
Expected: PASS for new tests; OLD context tests will likely fail. Skip those (they'll be deleted in T6).

If there are too many failures from leftover useContext/provide test imports, comment them out with `it.skip(...)` and a `// removed in T6` note. Do NOT spend time fixing them — T6 deletes the file anyway.

- [ ] **Step 5: Typecheck**

Run: `pnpm --filter @flint/core typecheck`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/component.ts packages/core/test/component.test.ts
git commit -m "feat(core): Component creates Injector in ctor; mount/effect run in injector context"
```

---

## Task 4: parts.ts `reactive()` capture owner injector

**Files:**
- Modify: `packages/core/src/parts.ts`
- Modify: `packages/core/test/parts.test.ts`

**Context:** Когда reactive-эффект внутри части re-runs (например `${() => cond ? html\`<x-y/>\` : null}`), новые child-элементы создаются и их constructors читают `currentInjector`. Эффект-callback должен установить владельца корректно.

- [ ] **Step 1: Add test**

Append to `packages/core/test/parts.test.ts`:

```ts
import { Injector, parseProviders, setCurrentInjector, getRootInjector, getCurrentInjector } from '../src/injector.js';

describe('parts: currentInjector capture', () => {
  it('reactive child creation runs in owner injector', async () => {
    const ownerInjector = new Injector(getRootInjector(), parseProviders([]));
    const cond = signal(false);

    let seenInjector: Injector | null = null;
    const captureWriter = (raw: unknown) => {
      seenInjector = getCurrentInjector();
      void raw;
    };

    // Set owner as current, then mount. Reset after.
    const prev = setCurrentInjector(ownerInjector);
    try {
      const part = { kind: 'child' as const, node: document.createComment(''), mounted: [] as Node[], current: undefined };
      // commitChild via commitPart — see existing tests for the pattern.
      // Use a function-thunk so reactive() wraps it:
      commitPart(part as any, () => { captureWriter('first'); return null; });
    } finally { setCurrentInjector(prev); }

    // Trigger re-run via signal change OUTSIDE the owner context — should still see owner.
    setCurrentInjector(getRootInjector());
    cond.value = true;
    await Promise.resolve();
    expect(seenInjector).toBe(ownerInjector);
  });
});
```

(Adapt API to match actual commitPart signature; the goal is to verify the wrap.)

- [ ] **Step 2: Run, verify fail**

Run: `pnpm --filter @flint/core test parts`
Expected: NEW test fails.

- [ ] **Step 3: Modify `packages/core/src/parts.ts`**

Find the `reactive()` helper (currently around line 151):

```ts
function reactive(part: { current: unknown; cleanup?: () => void }, value: unknown, write: (raw: unknown) => void): void {
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  if (isSignal(value)) {
    part.cleanup = effect(() => write((value as { value: unknown }).value));
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => write((value as () => unknown)()));
    return;
  }
  write(value);
}
```

Replace with owner-capturing version:

```ts
import { setCurrentInjector, getCurrentInjector } from './injector.js';

function reactive(part: { current: unknown; cleanup?: () => void }, value: unknown, write: (raw: unknown) => void): void {
  if (part.cleanup) { part.cleanup(); delete part.cleanup; }
  const owner = getCurrentInjector();  // captured at time of part creation/commit
  if (isSignal(value)) {
    part.cleanup = effect(() => {
      const prev = setCurrentInjector(owner);
      try { write((value as { value: unknown }).value); } finally { setCurrentInjector(prev); }
    });
    return;
  }
  if (typeof value === 'function') {
    part.cleanup = effect(() => {
      const prev = setCurrentInjector(owner);
      try { write((value as () => unknown)()); } finally { setCurrentInjector(prev); }
    });
    return;
  }
  write(value);
}
```

- [ ] **Step 4: Run all parts tests + full test suite**

```bash
pnpm --filter @flint/core test parts
pnpm --filter @flint/core test
```

Expected: ALL pass.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/parts.ts packages/core/test/parts.test.ts
git commit -m "feat(core): parts.ts reactive() captures owner injector for re-runs"
```

---

## Task 5: `@Component({ providers })` parsing in decorator

**Files:**
- Modify: `packages/core/src/decorator.ts`
- Modify: `packages/core/test/decorator.test.ts`

**Context:** Декоратор принимает массив Provider, валидирует на duplicate-токены (warnOnce), сохраняет в WeakMap вместе с config'ом. Сам парсинг в Map делегируется `parseProviders` из `injector.ts` (происходит в Component constructor — не в декораторе, чтобы избежать early-instantiation issues).

- [ ] **Step 1: Update decorator type**

Modify `packages/core/src/decorator.ts`:

```ts
import type { Provider } from './injector.js';

export interface ComponentConfig {
  selector: string;
  styles?: CSSStyleSheet | CSSStyleSheet[];
  shadow?: 'open' | 'closed' | 'none';
  providers?: Provider[];
}
```

(Если `Provider` определён в `injector.ts` после T1, нужен только импорт.)

- [ ] **Step 2: Add test**

Add to `packages/core/test/decorator.test.ts`:

```ts
import { Provider } from '../src/injector.js';

it('stores providers in config', () => {
  class S {}
  const sel = uniqueSelector();
  @Component({ selector: sel, providers: [S] })
  class T extends HTMLElement {}
  const cfg = getComponentConfig(T);
  expect(cfg!.providers).toHaveLength(1);
  expect(cfg!.providers![0]).toBe(S);
});
```

- [ ] **Step 3: Run tests**

`pnpm --filter @flint/core test decorator`
Expected: PASS.

- [ ] **Step 4: Typecheck**

`pnpm --filter @flint/core typecheck`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/decorator.ts packages/core/test/decorator.test.ts
git commit -m "feat(core): @Component({providers}) accepts Provider array"
```

---

## Task 6: Remove context infrastructure

**Files:**
- Delete: `packages/core/src/context.ts`
- Delete: `packages/core/test/context.test.ts`
- Modify: `packages/core/src/types.ts` — remove `CTX_SIGNAL` symbol
- Modify: `packages/core/src/reflection.ts` — remove `CTX_SIGNAL` skip in probe loop
- Modify: `packages/core/src/index.ts` — remove `context` and `ContextToken` exports
- Modify: `packages/core/test/index.test.ts` — drop `context` assertion

**Context:** После T3 `Component.useContext`/`provide` уже удалены. T6 убирает оставшуюся инфраструктуру: файл `context.ts`, `CTX_SIGNAL` symbol, exports в index.

- [ ] **Step 1: Delete files**

```bash
git rm packages/core/src/context.ts packages/core/test/context.test.ts
```

- [ ] **Step 2: Edit `packages/core/src/types.ts`**

Remove `CTX_SIGNAL`:

```ts
export const SIGNAL = Symbol.for('flint.signal');
// REMOVE: export const CTX_SIGNAL = Symbol.for('flint.ctxSignal');
export const INPUT  = Symbol.for('flint.input');
export const OUTPUT = Symbol.for('flint.output');

// ... rest unchanged
```

- [ ] **Step 3: Edit `packages/core/src/reflection.ts`**

Remove the `CTX_SIGNAL` skip line in `discoverReflected`:

```ts
import { CTX_SIGNAL, INPUT, ... } from './types.js';
//        ^^^^^^^^^^ remove

// ... in probe loop:
if ((value as unknown as Record<symbol, unknown>)[CTX_SIGNAL] === true) continue;
//  ^^^ DELETE this entire line.

if ((value as unknown as Record<symbol, unknown>)[INPUT] !== true) continue;
```

- [ ] **Step 4: Edit `packages/core/src/index.ts`**

Remove these exports:
```ts
export { context } from './context.js';
export type { ContextToken } from './context.js';
```

- [ ] **Step 5: Edit `packages/core/test/index.test.ts`**

Remove `it('exports context')` block (or whatever test asserts the context export). Add assertion:
```ts
it('does not export context()', () => {
  expect((Flint as unknown as Record<string, unknown>).context).toBeUndefined();
});
```

- [ ] **Step 6: Run all tests**

```bash
pnpm --filter @flint/core test
```

Some tests may still reference removed exports — clean them up. Specifically search for any leftover use:

```bash
grep -rn "context\|useContext\|CTX_SIGNAL\|ContextToken\|provide(" packages/core/src/ packages/core/test/ | grep -v "// removed"
```

- [ ] **Step 7: Typecheck**

`pnpm --filter @flint/core typecheck`
Expected: clean.

- [ ] **Step 8: Commit**

```bash
git add packages/core
git commit -m "feat(core): remove context() / useContext() / provide() in favor of unified inject() DI"
```

---

## Task 7: Migrate Router OutletDepth

**Files:**
- Delete: `packages/router/src/contexts.ts` (or rename)
- Create: `packages/router/src/outlet-depth.ts`
- Modify: `packages/router/src/router-outlet.ts`
- Modify: `packages/router/src/index.ts`
- Modify: `packages/router/test/router-outlet.test.ts`

**Context:** `OutletDepthContext` (Stage 2 context-token) → `OutletDepth` (Stage 5 service class) с factory + `skipSelf`.

- [ ] **Step 1: Create `packages/router/src/outlet-depth.ts`**

```ts
export class OutletDepth {
  constructor(public readonly value: number) {}
}
```

- [ ] **Step 2: Delete `packages/router/src/contexts.ts`**

```bash
git rm packages/router/src/contexts.ts
```

- [ ] **Step 3: Update `packages/router/src/router-outlet.ts`**

```ts
import { Component, FlintElement, html, untrack, inject, getComponentSelector } from '@flint/core';
import type { OnMount } from '@flint/core';
import { OutletDepth } from './outlet-depth.js';
import { RouterService } from './router-service.js';

@Component({
  selector: 'router-outlet',
  shadow: 'none',
  providers: [
    {
      provide: OutletDepth,
      useFactory: () => {
        const parent = inject(OutletDepth, { optional: true, skipSelf: true });
        return new OutletDepth((parent?.value ?? -1) + 1);
      },
    },
  ],
})
export class RouterOutlet extends FlintElement implements OnMount {
  #router = inject(RouterService);
  #depth = inject(OutletDepth);
  #currentChild: Element | null = null;

  onMount(): void {
    const d = this.#depth.value;
    this.effect(() => {
      const route = this.#router.route.value;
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

  render() { return html`<slot></slot>`; }
}
```

(Notice: removed `this.useContext(OutletDepthContext)` and `this.provide(OutletDepthContext, ...)`. The injector tree handles depth automatically.)

- [ ] **Step 4: Update `packages/router/src/index.ts`**

Remove `OutletDepthContext` export. Optionally export `OutletDepth`:

```ts
export { OutletDepth } from './outlet-depth.js';
// remove: export { OutletDepthContext } from './contexts.js';
```

- [ ] **Step 5: Update `packages/router/test/router-outlet.test.ts`**

Find any reference to `OutletDepthContext` or `useContext(...)` and replace with `inject(OutletDepth)` style. The structure of tests stays: create router, mount outlet, verify child component renders for matched route.

```bash
grep -n "OutletDepthContext\|useContext" packages/router/test/router-outlet.test.ts
```

For each match, rewrite. Most likely the test creates a parent Component with `provide(OutletDepthContext, X)` — replace with `@Component({ providers: [{ provide: OutletDepth, useValue: new OutletDepth(X) }] })`.

- [ ] **Step 6: Verify**

```bash
pnpm --filter @flint/router test
pnpm --filter @flint/router typecheck
```

All pass.

- [ ] **Step 7: Commit**

```bash
git add packages/router
git commit -m "feat(router): replace OutletDepthContext with OutletDepth + injector factory"
```

---

## Task 8: Migrate TodoMVC ThemeService

**Files:**
- Delete: `examples/todomvc/src/contexts.ts`
- Modify: `examples/todomvc/src/app.ts`
- Modify: `examples/todomvc/src/theme-toggle.ts`

(Если хочется отдельный файл для сервиса — `examples/todomvc/src/services/theme.service.ts`. Но в TodoMVC просто можно inline в `theme-toggle.ts` или `app.ts`. Решаю: создаём `services/theme.service.ts` для модельности.)

- [ ] **Step 1: Create `examples/todomvc/src/services/theme.service.ts`**

```ts
import { signal } from '@flint/core';

export class ThemeService {
  theme = signal<'light' | 'dark'>('light');

  toggle(): void {
    this.theme.value = this.theme.value === 'light' ? 'dark' : 'light';
  }
}
```

- [ ] **Step 2: Delete `examples/todomvc/src/contexts.ts`**

```bash
git rm examples/todomvc/src/contexts.ts
```

- [ ] **Step 3: Update `examples/todomvc/src/app.ts`**

Replace ThemeContext + signal + provide() pattern with `providers: [ThemeService]` + `inject(ThemeService)`:

```ts
import { Component, FlintElement, signal, html, css, inject } from '@flint/core';
import type { Todo, Filter } from './types.js';
import './todo-input.js';
import './todo-list.js';
import './todo-filter.js';
import './theme-toggle.js';
import { ThemeService } from './services/theme.service.js';

@Component({
  selector: 'todo-app',
  styles: css`...`,
  providers: [ThemeService],
})
export class TodoApp extends FlintElement {
  todos  = signal<Todo[]>([]);
  filter = signal<Filter>('all');
  #theme = inject(ThemeService);
  #nextId = 1;

  // remove: themeCtx field, onMount() provide call

  // ... rest of existing methods unchanged ...

  protected override render() {
    return html`
      <div data-theme=${() => this.#theme.theme.value}>
        ...
      </div>
    `;
  }
}
```

- [ ] **Step 4: Update `examples/todomvc/src/theme-toggle.ts`**

```ts
import { Component, FlintElement, html, css, inject } from '@flint/core';
import { ThemeService } from './services/theme.service.js';

@Component({
  selector: 'theme-toggle',
  styles: css`...`,
})
export class ThemeToggle extends FlintElement {
  #theme = inject(ThemeService);

  render() {
    return html`<button @click=${() => this.#theme.toggle()}>${() => `theme: ${this.#theme.theme.value}`}</button>`;
  }
}
```

- [ ] **Step 5: Build TodoMVC**

```bash
pnpm --filter @flint/core build
pnpm --filter @flint/example-todomvc build
```

Both succeed.

- [ ] **Step 6: Run e2e**

```bash
cd packages/core && npx playwright test e2e/todomvc.spec.ts --reporter=list
```

Expected: 9/9 pass (3 specs × 3 browsers).

- [ ] **Step 7: Commit**

```bash
git add examples/todomvc
git commit -m "feat(todomvc): migrate ThemeContext to ThemeService class via DI"
```

---

## Task 9: Update bundle budget to 8 KB

**Files:**
- Modify: `packages/core/size-limit.config.cjs`

- [ ] **Step 1: Build and check size**

```bash
pnpm --filter @flint/core build
pnpm --filter @flint/router build
npx size-limit --config packages/core/size-limit.config.cjs
npx size-limit --config packages/router/size-limit.config.cjs
```

Note actual sizes.

- [ ] **Step 2: Update budget**

Edit `packages/core/size-limit.config.cjs`:

```js
module.exports = [
  {
    name: '@flint/core (full)',
    path: 'dist/index.js',
    limit: '8 KB',
    gzip: true
  }
];
```

- [ ] **Step 3: Verify size-limit passes**

```bash
npx size-limit --config packages/core/size-limit.config.cjs
```

Should pass.

- [ ] **Step 4: Commit**

```bash
git add packages/core/size-limit.config.cjs
git commit -m "chore(core): bump core bundle budget from 6.5 KB to 8 KB for Stage 5 hierarchical DI"
```

---

## Task 10: Update roadmap

**Files:**
- Modify: `docs/superpowers/specs/2026-04-26-framework-roadmap-design.md`

- [ ] **Step 1: Add Stage 5 section after Stage 4**

```markdown
## Этап 5: Hierarchical DI (Angular 17+ style) ← новый

**Цель:** заменить flat `inject()` на иерархический injector tree; убрать `context()/provide()/useContext()` в пользу единого механизма DI.

**В составе:**
- `@Component({ providers: [...] })` — provider override на уровне компонента/субдерева.
- `inject<T>(token, options?)` — резолвит вверх по injector chain; поддерживает `optional`, `skipSelf`.
- `InjectionToken<T>(name, { providedIn:'root', factory })` — root-default-factory токен.
- Provider configs: shorthand `Class`, `useClass`, `useValue`, `useFactory`, `useExisting`.
- `Injector` класс (parent ref + cache + cycle detection); глобальный `currentInjector` стек.

**Удаляется:**
- `context()`, `useContext()`, `provide()` — единый механизм.
- `CTX_SIGNAL` symbol, `ContextToken` тип, файл `context.ts`.

**Бюджет:** `@flint/core` ≤ 8 КБ.
**Пример приложения:** TodoMVC (`ThemeContext` → `ThemeService`); Blog (router `OutletDepthContext` → `OutletDepth` через factory + skipSelf).

**Не входит в v1:** multi-providers (`multi: true`), viewProviders, `forwardRef`, `@Inject` decorator, route-level providers. Все механически возможны позже при необходимости.

**Статус:** _в работе_.
```

- [ ] **Step 2: Renumber subsequent stages**

(SSR Stage 5 → Stage 6, Streaming Stage 6 → Stage 7, DevTools Stage 7 → Stage 8 in the OLD numbering. Wait — the previous renumber from Stage 4 PR already changed SSR to Stage 5. Verify current state.)

Actually since Stage 4 PR renumbered:
- Stage 5 = SSR (renumber to 6)
- Stage 6 = Streaming (renumber to 7)
- Stage 7 = DevTools (renumber to 8)

Update the dependency graph:

```
1 (Core) ──► 2 (stdlib) ──► 3 (Router) ──► 4 (Angular-syntax) ──► 5 (Hierarchical DI)
              │
              └──► 6 (SSR) ──► 7 (Streaming)
                       │
                       └──► 8 (DevTools)
```

- [ ] **Step 3: Update differentiator #2 mention if any**

The "no decorators" differentiator was already revised in Stage 4. No change needed for Stage 5.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-04-26-framework-roadmap-design.md
git commit -m "docs(roadmap): add Stage 5 hierarchical DI; renumber subsequent stages"
```

---

## Task 11: Final verification

- [ ] **Step 1: Build all**

```bash
pnpm build
```
All packages clean.

- [ ] **Step 2: Run all unit tests**

```bash
pnpm test
```
All pass.

- [ ] **Step 3: Run e2e for both examples**

```bash
pnpm --filter @flint/example-todomvc build
pnpm --filter @flint/example-blog build
cd packages/core && npx playwright test e2e/todomvc.spec.ts --reporter=line
cd packages/router && npx playwright test --reporter=line
```
All e2e pass.

- [ ] **Step 4: Size check**

```bash
pnpm size 2>&1 || (npx size-limit --config packages/core/size-limit.config.cjs && npx size-limit --config packages/router/size-limit.config.cjs)
```
Both within budget.

- [ ] **Step 5: Lint and typecheck**

```bash
pnpm lint
pnpm typecheck
```
Clean.

- [ ] **Step 6: Final commit if anything tweaked**

```bash
git commit -m "chore: stage 5 final polish" --allow-empty
```

(Skip if no tweaks needed.)

---

## Open considerations during implementation

1. **`useDefineForClassFields: true` field-init order with `super()`.** Critical: Component's constructor sets `currentInjector = self` BEFORE returning so subclass field initializers see it. The `setCurrentInjector` doesn't restore — caller restores via try/finally. See T3 implementation notes.

2. **Effect re-runs and dynamic children.** Capturing `currentInjector` at part creation time is essential. T4 covers this.

3. **`provideRoot` interaction with new architecture.** It writes directly into `rootInjector.providers` AND seeds `cache`. This keeps Stage 4 `provideRoot(RouterService, instance)` behaviour intact for the router.

4. **Tests using `__pushInjectionFrame`/`__popInjectionFrame`/`__resetInjectionRegistry`.** All migrated to `setCurrentInjector` patterns in T2/T3.

5. **Cycle detection per-injector.** Each injector tracks its own `resolving: Set`. A factory at level A calls `inject(X)` at level A's injector context — if X is also being resolved, throw. Different levels don't interfere.

6. **`router-link` `to` input attribute issue.** Discovered in Stage 4: pre-upgrade attributes don't always sync to input signals. The fix from Stage 4 (re-read attrs in connectedCallback) remains in place; no changes needed in Stage 5.

7. **`InjectionToken` with `providedIn:'root'` and a factory that itself calls `inject()`.** When the root-fallback-factory runs, `currentInjector` is set to rootInjector. So `inject(OtherService)` inside the factory resolves through root. Sane behavior.

8. **Self-resolving cyclic factory protection.** If `useFactory: () => inject(SameToken)`, the resolving set catches it. If chain is A→B→A, also caught.
