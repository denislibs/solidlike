---
title: Stage 5 — Hierarchical DI (Angular 17+ style)
date: 2026-05-06
status: design (awaiting review)
parent: 2026-04-26-framework-roadmap-design.md
supersedes: context() / useContext() / provide() from Stage 2; flat inject() from Stage 4
---

# Stage 5: Hierarchical DI — детальный спек

Расширение DI до полноценного Angular-style инжектора: `@Component({ providers: [...] })`, `inject()` ходит по дереву, `InjectionToken` с `factory` + `providedIn: 'root'`, поддержка `useClass` / `useValue` / `useFactory` / `useExisting`. Удаляется `context()/provide()/useContext()` — единый механизм DI.

## Цель и не-цель

**Цель.** Любой компонент может объявить локальные провайдеры в `@Component({ providers })` — потомки получают эти инстансы через `inject(token)`. Если провайдера нет в субдереве, поиск идёт вверх до корня. Tree-scoped реактивные значения (тема, локаль) теперь — обычные сервисы с сигналами.

**Не входит:**
- `@Injectable({ providedIn })` decorator на классе. Используем `InjectionToken` или auto-instantiation для классов.
- Route-level providers (`providers` в RouteConfig). Отложено — можно сверху до пере-релиза.
- Multi-provider (`multi: true`), `host`, `optional` без skipSelf, deps-array. Из них — только `optional` нужен (для опциональных зависимостей).
- DI middleware, interceptors, Reflect.metadata — не наша история.

## Решения, зафиксированные в brainstorm

| | Выбор |
|---|---|
| Lookup-механизм | **Глобальный стек `currentInjector`**, set/restore в `connectedCallback`+`mount`+`Component.effect`+`reactive()` парт. |
| `useContext`/`provide`/`context()` | **Удалить.** Единый механизм через инжектор. |
| Bundle-бюджет core | **8 КБ** (с 6.5). |
| `@Injectable` decorator | Не вводим. |
| Provider-config форматы | `useClass`, `useValue`, `useFactory`, `useExisting`, shorthand `Class`. |
| `inject()` опции | `{ optional?: boolean, skipSelf?: boolean }`. |
| Factory injection-context | Factory выполняется в **своём** injector'е (как Angular). `skipSelf: true` для родительского lookup. |

## Целевой API: пример

```ts
import { Component, FlintElement, inject, InjectionToken, signal, html } from '@flint/core';
import type { OnMount } from '@flint/core';

// 1. Класс-сервис: автоматически root-singleton если не нашёлся в дереве.
class ThemeService {
  theme = signal<'light' | 'dark'>('light');
  toggle() { this.theme.value = this.theme.value === 'light' ? 'dark' : 'light'; }
}

// 2. InjectionToken для значений или интерфейсов.
const APP_TITLE = new InjectionToken<string>('APP_TITLE', {
  providedIn: 'root',
  factory: () => 'Default title',
});

// 3. Subtree-override через providers в @Component.
@Component({
  selector: 'app-dark-section',
  providers: [
    ThemeService,                                 // own instance for this subtree
    { provide: APP_TITLE, useValue: 'Dark zone' },
  ],
})
class DarkSection extends FlintElement implements OnMount {
  #theme = inject(ThemeService);
  #title = inject(APP_TITLE);

  onMount() { this.#theme.theme.value = 'dark'; }

  render() {
    return html`<h2>${this.#title}</h2><slot></slot>`;
  }
}

// 4. Consumer не знает где провайдер — просто инжектит.
@Component({ selector: 'theme-toggle' })
class ThemeToggle extends FlintElement {
  #theme = inject(ThemeService);

  render() {
    return html`<button @click=${() => this.#theme.toggle()}>
      ${() => this.#theme.theme.value}
    </button>`;
  }
}
```

## API surface (полный)

### `inject<T>(token, options?)`

```ts
declare function inject<T>(token: ServiceToken<T>): T;
declare function inject<T>(token: ServiceToken<T>, options: { optional: true; skipSelf?: boolean }): T | undefined;
declare function inject<T>(token: ServiceToken<T>, options: { optional?: false; skipSelf?: boolean }): T;
```

**Семантика:**
- Резолвит `token` через текущий `currentInjector`. Если нет — родительский. До корня.
- `skipSelf: true` — начать с родителя, пропустить свой инжектор.
- `optional: true` — вернуть `undefined` вместо throw если не найден.
- Для `class` токена без провайдера и без default-factory: auto-instantiate как root-singleton (Stage 4 поведение).
- Для `InjectionToken` с `providedIn: 'root'` + `factory`: использовать factory один раз, кэшировать в root.
- Для `InjectionToken` без factory без провайдера: throw "no provider for X" (или return undefined если optional).
- Вызов вне инджекшен-контекста (т.е. `currentInjector === null`) → throw "inject() can only be called in injection context".

### `InjectionToken<T>`

```ts
interface InjectionTokenOptions<T> {
  providedIn?: 'root';
  factory?: () => T;
}

class InjectionToken<T> {
  constructor(public readonly name: string, options?: InjectionTokenOptions<T>);
}
```

**Семантика:**
- `providedIn: 'root'` + `factory` → токен auto-резолвится через factory если не найден. factory вызывается лениво один раз, результат кэшируется в root.
- Без `providedIn`: всегда требует явного провайдера (или `optional`).
- Тип `T` — фантомный (через `declare readonly __brand: T`).

### `provideRoot()` (расширяется)

Уже есть в Stage 4 — поведение совместимо. Принимает `(token, instanceOrFactory)`.

```ts
declare function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void;
```

### `@Component({ providers })`

```ts
type Provider =
  | (new (...args: never[]) => unknown)                                    // shorthand Class
  | { provide: ServiceToken<unknown>; useClass: new (...args: never[]) => unknown }
  | { provide: ServiceToken<unknown>; useValue: unknown }
  | { provide: ServiceToken<unknown>; useFactory: () => unknown }
  | { provide: ServiceToken<unknown>; useExisting: ServiceToken<unknown> };

interface ComponentConfig {
  selector: string;
  styles?: CSSStyleSheet | CSSStyleSheet[];
  shadow?: 'open' | 'closed' | 'none';
  providers?: Provider[];      // ← новое
}
```

**Семантика провайдеров:**
- `Class` (shorthand) → `{ provide: Class, useClass: Class }`. Класс автоматически инстанцируется при первом `inject(Class)` в субдереве.
- `useClass: ConcreteClass` → инстанцировать ConcreteClass когда инжектят `provide`. Полезно для абстрактных классов / интерфейсных токенов.
- `useValue: V` → возвращает V как-есть.
- `useFactory: () => V` → вызывает factory лениво, кэширует результат в этом инжекторе. Factory выполняется в этом же инжекторе (вызовы `inject()` внутри неё резолвятся через своих провайдеров; для родителя — `skipSelf: true`).
- `useExisting: OtherToken` → алиас, делегирует резолв на `OtherToken` через тот же injector chain.

**Дубликат токена в `providers`:** последний выигрывает (Angular поведение). В dev — warnOnce.

### Удаляется

- `context<T>(name, default?)` — функция-фабрика токена.
- `Component.useContext<T>(token): Signal<T>`.
- `Component.provide<T>(token, valueOrSignal): void`.
- Symbol `CTX_SIGNAL` (использовался для skip в reflection probe).
- `ContextToken<T>` тип.
- Все file-internal context-events (`flint:context-request`, `flint:context-provider-added`, `-removed`).

Файл `packages/core/src/context.ts` удаляется.

## Внутренняя архитектура

### `Injector` класс

```ts
class Injector {
  private cache = new Map<unknown, unknown>();
  private resolving = new Set<unknown>();   // cycle detection

  constructor(
    public readonly parent: Injector | null,
    private readonly providers: Map<unknown, ProviderEntry>,
  ) {}

  get<T>(token: ServiceToken<T>, options?: { optional?: boolean; skipSelf?: boolean }): T | undefined {
    const startInjector = options?.skipSelf ? this.parent : this;
    return startInjector?._resolve(token, options?.optional ?? false) as T | undefined;
  }

  private _resolve(token: unknown, optional: boolean): unknown {
    if (this.cache.has(token)) return this.cache.get(token);

    const entry = this.providers.get(token);
    if (entry) {
      if (this.resolving.has(token)) throw new Error(`Flint: cyclic DI for ${nameOf(token)}`);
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

    // root fallback: factory token, class auto-instantiation
    return rootFallback(token, optional);
  }

  private _instantiate(entry: ProviderEntry): unknown {
    const prev = currentInjector;
    currentInjector = this;        // entry.useFactory and useClass run with `this` as injector
    try {
      switch (entry.kind) {
        case 'value':    return entry.value;
        case 'factory':  return entry.factory();
        case 'class':    return new entry.cls();        // ctor's field initializers see `this` as currentInjector
        case 'existing': return this._resolve(entry.target, false);
      }
    } finally {
      currentInjector = prev;
    }
  }
}
```

### Глобальный стек: `currentInjector`

```ts
let currentInjector: Injector | null = null;
```

- Push/pop через `try { currentInjector = X; ... } finally { currentInjector = prev; }`.
- Прочитан в `inject()` для определения "where am I".

### `Component` базовый класс

В constructor'е:
```ts
constructor() {
  super();
  // _injector создаётся ОТ currentInjector parent'а — родитель пушит свой injector ДО createElement дочернего.
  const parentInjector = currentInjector ?? rootInjector;
  const providers = parseProviders(getComponentConfig(this.constructor)?.providers ?? []);
  this._injector = new Injector(parentInjector, providers);

  // injection-stack для field initializers: child's `inject()` calls walk via this._injector.
  const prev = currentInjector;
  currentInjector = this._injector;
  queueMicrotask(() => { if (currentInjector === this._injector) currentInjector = prev; });

  // ... existing reflection-probe / etc.
}
```

`Component.connectedCallback`:
```ts
connectedCallback() {
  // ... existing setup (reflection, output binding, required check) ...
  
  const prev = currentInjector;
  currentInjector = this._injector;
  try {
    this.mounted = mount(root, this.render(), this._injector);
  } finally { currentInjector = prev; }

  // ... lifecycle dispatch ...
}
```

`Component.effect(fn)`:
```ts
protected effect(fn: () => void): void {
  const owner = this._injector;
  this.disposers.push(effect(() => {
    const prev = currentInjector;
    currentInjector = owner;
    try { fn(); } finally { currentInjector = prev; }
  }));
}
```

### `mount()` / `parts.ts`

`mount(root, templateResult, injector?)`:
- Если передан injector, set as currentInjector for the duration.
- Внутри children Custom Elements инстанцируются через cloneNode → их constructors читают currentInjector.

`reactive(part, value, write)` (внутренний хелпер):
- При создании запоминает `owner = currentInjector` в part.
- Эффект-callback сетит/восстанавливает currentInjector на owner.

```ts
function reactive(part, value, write) {
  const owner = currentInjector;  // capture at creation
  if (isSignal(value)) {
    part.cleanup = effect(() => {
      const prev = currentInjector;
      currentInjector = owner;
      try { write(value.value); } finally { currentInjector = prev; }
    });
  } else if (typeof value === 'function') {
    part.cleanup = effect(() => {
      const prev = currentInjector;
      currentInjector = owner;
      try { write(value()); } finally { currentInjector = prev; }
    });
  } else {
    write(value);
  }
}
```

Это нужно потому что `${() => cond ? html\`<x-y/>\` : null}` создаёт новые элементы при последующих re-run эффекта — child constructors должны видеть тот же owner injector что и при первом монтировании.

### `Root injector`

```ts
const rootInjector = new Injector(null, new Map());
```

`provideRoot(token, factoryOrInstance)` записывает в `rootInjector.providers`. Auto-instantiation для классов происходит на `rootInjector` уровне.

`InjectionToken` с `providedIn: 'root'` + `factory`: при первом `inject()` без провайдеров — `rootInjector.cache.set(token, factory())`.

### Lifecycle инжекторов

- Создаётся в `Component` constructor.
- Освобождается в `disconnectedCallback`: `this._injector.dispose()` обнуляет cache и снимает ссылку на parent. (Защита от утечки если сервис удерживает refs.)

## Migration mapping

### Core

| Stage 4 | Stage 5 |
|---|---|
| `import { context } from '@flint/core'` | удалено |
| `const T = context<X>('name', default)` | `const T = new InjectionToken<X>('name', { providedIn: 'root', factory: () => default })` ИЛИ обычный сервис-класс |
| `class C extends FlintElement { x = this.useContext(T); }` | `class C extends FlintElement { #x = inject(T); }` |
| `onMount() { this.provide(T, value) }` | `@Component({ ..., providers: [{ provide: T, useValue: value }] })` |
| `onMount() { this.provide(T, signal(...)) }` | сервис-класс с сигналом, `providers: [Service]` |

### Router

`OutletDepthContext` уходит. Нужен механизм передачи depth по дереву. Используем сервис + factory с `skipSelf`:

```ts
// router/src/outlet-depth.ts
class OutletDepth { constructor(public readonly value: number) {} }

// router-outlet.ts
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
  // ... остальное без изменений, только this.#parentDepth.value → this.#depth.value
}
```

Корневой outlet: `parent` = undefined (нет провайдера выше), depth = -1 + 1 = 0. ✓
Вложенный: parent.value = 0, depth = 1. ✓

### TodoMVC

```ts
// examples/todomvc/src/services/theme.service.ts
export class ThemeService {
  theme = signal<'light' | 'dark'>('light');
  toggle() { this.theme.value = this.theme.value === 'light' ? 'dark' : 'light'; }
}

// app.ts — providers: [ThemeService] на root
@Component({
  selector: 'todo-app',
  styles: css`...`,
  providers: [ThemeService],   // single instance shared by descendants
})
class TodoApp extends FlintElement {
  #theme = inject(ThemeService);
  // ... .data-theme=${() => this.#theme.theme.value} ...
}

// theme-toggle.ts
class ThemeToggle extends FlintElement {
  #theme = inject(ThemeService);
  render() {
    return html`<button @click=${() => this.#theme.toggle()}>
      theme: ${() => this.#theme.theme.value}
    </button>`;
  }
}
```

`contexts.ts` файл TodoMVC удаляется. Если бы тема была root-default (как почти все TodoMVC) и не нужен был subtree-override, можно было бы вообще не указывать `providers` — `inject(ThemeService)` сделал бы root-singleton. `providers: [ThemeService]` тут — для явности и того что `<todo-app>` владеет инстансом.

## TypeScript интеграция

```ts
declare function inject<T>(token: ServiceToken<T>): T;
declare function inject<T>(token: ServiceToken<T>, options: { optional: true; skipSelf?: boolean }): T | undefined;
declare function inject<T>(token: ServiceToken<T>, options: { optional?: false; skipSelf?: boolean }): T;
```

`InjectionToken<T>` сохраняет фантомный `T` через `declare readonly __brand: T`. `inject(TOKEN)` возвращает `T` (или `T | undefined` с optional).

Для `Provider[]` массива в `ComponentConfig.providers`: типы достаточно рыхлые (`unknown` token), потому что typed validation между `provide` и `useValue/useClass/useFactory/useExisting` требует conditional types. Делаем relax-проверку, опираясь на runtime asserts. (Angular делает то же.)

## Bundle budget

- Injector class + provider parsing + hierarchical resolve: ~1.2 КБ.
- Удаление `context.ts` + `useContext`/`provide` + bidirectional event flow: -0.5 КБ.
- `currentInjector` стек integration в template/parts/effect: ~0.3 КБ.
- **Итого:** +1.0 КБ → core 5.82 → 6.82 КБ.
- **Бюджет:** 8 КБ (запас для будущих фич).

`@flint/router` без изменений размера ожидаемо (OutletDepth provider стоит ~50 байт).

## Тестовая стратегия

**Удаляются:** `packages/core/test/context.test.ts` (16 тестов).

**Переписываются:**
- `packages/core/test/inject.test.ts` — расширяется тестами для:
  - Hierarchical lookup через provided injector tree.
  - `optional`, `skipSelf`.
  - `useClass`, `useValue`, `useFactory`, `useExisting`.
  - Cycle detection.
  - Factory runs in own injector.
- `packages/core/test/component.test.ts` — заменяется context-related тестами на providers-related.

**Новые:**
- `packages/core/test/injector.test.ts` — unit-тесты `Injector` класса в изоляции.

**Без изменений (или минимальных):** signal/derived/effect/template/parts/reconciler/styles.

E2E:
- TodoMVC: тема переключается (фактически тестирует hierarchical inject через subtree).
- Blog: nested router-outlets корректно получают разный `OutletDepth`.

## Открытые вопросы (закрыть в плане или v2)

1. **Multi-providers (`multi: true`)** — Angular фича для регистрации списка handler'ов под одним токеном. Не входит в v1.
2. **`viewProviders`** — Angular fine-grained scope (providers только для шаблона, не для projection content). У нас не имеет смысла без явного projection-DI. Не входит.
3. **Forward references (`forwardRef(() => Service)`)** — нужен только для циклических ссылок между классами в одном файле. Решается порядком объявления. Не вводим явный API в v1.
4. **`@Inject(TOKEN)` decorator на параметре** — не нужен, у нас всё через `inject()` в field-init.
5. **DI на route уровне** (`createRouter({ providers, routes })`) — отложено.
6. **inject() options в `inject<T>(token, optional?: boolean)` shorthand?** — Решено: всегда объект `{ optional, skipSelf }` для будущей расширяемости.

## Критерии готовности

- Все 191 unit-тест зелёный (минус 16 context, плюс ~25 новых injector-related).
- E2E TodoMVC + Blog зелёные во всех 3 браузерах.
- `@flint/core` ≤ 8 КБ (target 6.5–7).
- TodoMVC и Blog работают на новом DI (без `context()`).
- `OutletDepthContext` корректно через provider-factory + skipSelf.
- Roadmap отмечен Stage 5 завершённым.

## Архитектурное замечание

Этот этап — **унификация двух DI-механизмов в один**. После него:
- `inject()` — единственный способ получить зависимость.
- Сервисы с сигналами — стандартный паттерн для shared-state.
- `provide()/useContext()` уходят. История: краткий жил с Stage 2 до Stage 5, заменён более общим механизмом.

Это в духе Angular 17+ (где `inject()` тоже постепенно вытеснил конструкторы и DOM-bound контексты). Mental model простая: «зависимость? — `inject(Token)`. провайдер? — `providers: [...]` в декораторе или `provideRoot` для глобала».
