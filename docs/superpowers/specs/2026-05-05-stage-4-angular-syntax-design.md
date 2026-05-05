---
title: Stage 4 — Angular-style component syntax
date: 2026-05-05
status: design (awaiting review)
parent: 2026-04-26-framework-roadmap-design.md
supersedes: aspects of stage 1, 2, 3 (component-facing API only)
---

# Stage 4: Angular-style component syntax — детальный спек

Полный пересмотр component-facing API: декоратор `@Component`, `input()` / `input.required()`, `output()`, `inject()`-based DI, lifecycle через `implements OnMount/OnUnmount`. Внутренний реактивный движок (signal/derived/effect, template, parts, reconciler) **не переписывается** — используется `.value` как и раньше.

## Цель и не-цель

**Цель.** Привести внешний API компонента к Angular-19 по ощущению: декоратор-конфиг, явные `input/output`, `inject(Service)` для DI, lifecycle через интерфейсы. При этом сохранить:
- сигналы как объект с `.value` (а не вызов-функция),
- мелкозернистую реактивность шаблона из Stage 1,
- bundle-бюджет на разумном уровне.

**Не входит:**
- изменение реактивного движка (`signal/derived/effect`, `template/parts/reconciler`),
- `computed()` как алиас (используется `derived()` без переименования),
- `ChangeDetectionStrategy`, zone.js, `NgIf`/`NgFor` структурные директивы — у нас сигналы, нативный JS в шаблоне,
- module system / `imports: [...]` — Custom Elements регистрируются глобально,
- standalone vs module — все компоненты «standalone» по природе,
- pipes — выражения JS в шаблоне покрывают,
- providers tree-walk на уровне компонентов в v1 (см. ниже Provider Model).

## Архитектурное решение по сигналам внутри класса (A2)

Подтверждено в brainstorm: чтение сигнала внутри класса остаётся через `.value`. Angular-стиль `firstName()` (callable) не принимаем, так как:
- ломает Stage 1+2 internals (template/parts/reconciler ловят сигнал по бренду на объекте),
- 153 unit-теста + 24 e2e уже привязаны к этой модели,
- косметический выигрыш не оправдывает рефакторинг ядра.

Внешний синтаксис компонента — Angular-style. Внутренние чтения сигналов — `.value`. Это явный компромисс, фиксируется в roadmap.

## Целевой API: пример

```ts
import { Component, input, output, inject, signal, derived, html, css } from '@flint/core';
import type { OnMount, OnUnmount } from '@flint/core';

@Component({
  selector: 'app-user-card',
  styles: css`
    .card { padding: 16px; border: 1px solid #ddd; border-radius: 8px; }
    .name { font-weight: 600; font-size: 18px; }
    .badge { background: #4caf50; color: white; padding: 2px 8px; }
  `,
})
export class UserCardComponent implements OnMount, OnUnmount {
  // inputs — read-only снаружи внутрь, через атрибуты или .prop=
  firstName = input.required<string>();
  lastName  = input<string>('');
  age       = input<number>(0);
  hobbies   = input<{ id: number; name: string }[]>([]);

  // outputs — типизированные события наружу
  selected = output<string>();

  // приватный стейт — не reflected
  #clickCount = signal(0);

  // DI — глобальный реестр сервисов
  #userService = inject(UserService);

  // derived
  fullName = derived(() => `${this.firstName.value} ${this.lastName.value}`);
  isAdult  = derived(() => this.age.value >= 18);

  onMount() {
    console.log('mounted, current user id:', this.#userService.currentId.value);
  }

  onUnmount() {
    console.log('unmounted, total clicks:', this.#clickCount.value);
  }

  #onSelect = () => {
    this.#clickCount.value++;
    this.selected.emit(this.fullName.value);
  };

  render() {
    return html`
      <div class="card">
        <div class="name">${this.fullName}</div>
        ${() => this.isAdult.value ? html`<span class="badge">Adult</span>` : null}
        <p>Age: ${this.age}</p>
        <button @click=${this.#onSelect}>Select</button>
      </div>
    `;
  }
}
```

Использование:

```html
<app-user-card
  first-name="Иван"
  last-name="Иванов"
  .age=${30}
  .hobbies=${hobbies}
  @selected=${(e) => console.log(e.detail)}
></app-user-card>
```

## API surface (полный)

### Новые символы в `types.ts`

```ts
// existing
export const SIGNAL = Symbol.for('flint.signal');
export const CTX_SIGNAL = Symbol.for('flint.ctxSignal');

// new in Stage 4
export const INPUT  = Symbol.for('flint.input');
export const OUTPUT = Symbol.for('flint.output');
```

`INPUT` и `OUTPUT` — внутренние бренды; пользователь не импортирует их напрямую, но они нужны для type narrowing в реализации `Component` и `reflection.ts`.

### `@Component(config)` — class decorator

```ts
interface ComponentConfig {
  selector: string;                     // обязательно, kebab-case с дефисом
  styles?: CSSStyleSheet | CSSStyleSheet[]; // результат css``; опционально
  shadow?: 'open' | 'closed' | 'none';  // default: 'open'; 'none' = light DOM
}

declare function Component(config: ComponentConfig): ClassDecorator;
```

**Семантика:**
- Stage-3 decorators (нативные TS 5.0+, без `experimentalDecorators`).
- На классе сохраняется `__flintConfig` через `WeakMap<Function, ComponentConfig>` (не публичное поле — чтобы не светилось в probe-рефлексии).
- В `addInitializer` декоратор регистрирует Custom Element: `customElements.define(config.selector, target)` если ещё не зарегистрирован.
- Если повторная регистрация на том же селекторе с тем же классом — no-op. Если другой класс — throw с диагностикой.
- `selector` валидируется: должен содержать дефис (требование Custom Elements v1) и matchить `[a-z][a-z0-9-]*`.

**Замены:**
- `static tagName` исчезает.
- `static styles` исчезает.
- `define(Cls)` исчезает из публичного API.

### `input<T>(default)` / `input.required<T>()`

```ts
interface InputSignal<T> {
  readonly [SIGNAL]: true;
  readonly [INPUT]: true;
  readonly value: T;        // read-only снаружи и внутри класса
  peek(): T;
  subscribe(cb: (v: T) => void): () => void;
}

declare function input<T>(defaultValue: T, options?: SignalOptions<T>): InputSignal<T>;
declare namespace input {
  function required<T>(options?: SignalOptions<T>): InputSignal<T>;
}
```

**Семантика:**
- Внутри возвращает специальный сигнал с двумя брендами: `SIGNAL` (чтобы template engine его подхватывал) и `INPUT` (чтобы reflection probe и `attributeChangedCallback` его узнавали).
- `value` — **getter без публичного setter**. Запись извне (включая user code внутри класса) бросает `TypeError: input is read-only`.
- Запись разрешена только из `attributeChangedCallback` и `commitProperty` через trusted-write механизм (внутренний метод `__setFromAttr(v)` не виден типам).
- `input.required<T>()` создаёт сигнал с `undefined` начальным значением и метаданным `__required: true`. После первого `connectedCallback` + microtask, если значение всё ещё `undefined`, бросается `Error: input "name" is required on <selector>`.
- Атрибут-имя берётся из имени поля: `firstName` → `first-name`. Тип атрибута выводится из дефолта (Number/String/Boolean/Object), как в Stage 1.
- `input` не валиден для приватных полей (`#x = input(...)`) — приватные не имеют наблюдаемого имени, нельзя сделать reflected. Validate в probe: если `INPUT`-сигнал найден на private-key — warn в dev, no-reflection.

### `output<T>()`

```ts
interface OutputEmitter<T> {
  readonly [OUTPUT]: true;
  emit(detail: T): void;
}

declare function output<T = void>(): OutputEmitter<T>;
```

**Семантика:**
- Возвращает объект-эмиттер с пустым `host` и `eventName` до момента, пока `Component.connectedCallback` не свяжет его с инстансом.
- Имя события — kebab-case от имени поля: `selected` → `selected`, `valueChange` → `value-change`.
- `emit(detail)` диспатчит `CustomEvent(eventName, { detail, bubbles: true, composed: true })` через host element.
- Вызов `emit()` до mount → throw в dev (`output().emit() called before connectedCallback`), no-op в prod (или silent fail с warnOnce).
- В шаблоне родителя слушается через `@selected=${handler}` (нативный addEventListener).
- Для типобезопасности генерируется TypeScript-декларация: `HTMLElementEventMap`-augmentation в отдельном opt-in модуле (вне scope v1, упомянуть в not-included).

### `inject<T>(token)` — DI

```ts
declare function inject<T>(token: ServiceToken<T>): T;

type ServiceToken<T> = (new (...args: never[]) => T) | InjectionToken<T>;

class InjectionToken<T> { constructor(public name: string) {} }

declare function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void;
```

**Provider model (v1 — root-only):**
- Один глобальный реестр `Map<ServiceToken, instance>` на уровне приложения.
- `provideRoot(Service, instance)` — регистрирует синглтон. Перезапись разрешена (для тестов).
- Если токен — класс и не зарегистрирован, `inject()` инстанцирует через `new Service()` (zero-args constructor) и кэширует. Это даёт «default-providedIn-root» поведение Angular.
- Если токен — `InjectionToken<T>` без зарегистрированного провайдера → throw.
- Component-tree DI через `@Component({ providers: [...] })` **не входит в v1** — отложено на отдельный спек по необходимости. Для tree-scoped state пользователь использует существующий `provide()/useContext()`.

**Семантика вызова:**
- `inject()` работает **только внутри field initializer** компонент-класса либо service-класса (тоже инстанцируемого через injection stack).
- Реализация через injection stack: `Component` constructor пушит `this` в стек, `queueMicrotask` снимает.
- Вызов вне допустимого контекста → `Error: inject() can only be called in field initializers`.

**Совместимость с context:**
- `inject()` — для глобальных сервисов (UserService, RouterService, Logger…).
- `provide()/useContext()` — для tree-scoped реактивных значений (theme, locale, current user).
- Оба механизма сосуществуют. Документация чётко разводит use-cases.

### `OnMount`, `OnUnmount` — interfaces

```ts
interface OnMount    { onMount(): void; }
interface OnUnmount  { onUnmount(): void; }
```

**Семантика:**
- Чисто типовые маркеры; в рантайме `Component` базовый класс делает `if (typeof (this as any).onMount === 'function') (this as any).onMount()`.
- Старая форма (метод `onMount()` без `implements`) продолжает работать — `implements` опционален и нужен только для типов.
- В рантайме разница: раньше `onMount()` был защищённым методом базового класса с пустой реализацией; теперь его на базовом классе нет. Если пользователь не объявил — диспатч просто пропускается.
- Аналогично `onUnmount`.

### Базовый класс `Component`

```ts
abstract class Component extends HTMLElement {
  // public lifecycle hooks dispatch:
  connectedCallback(): void;
  disconnectedCallback(): void;
  attributeChangedCallback(name: string, old: string | null, value: string | null): void;
  static get observedAttributes(): string[];

  // public render contract:
  abstract render(): TemplateResult;

  // existing helpers:
  protected effect(fn: () => void): void;

  // existing context API (unchanged):
  protected useContext<T>(token: ContextToken<T>): Signal<T>;
  protected provide<T>(token: ContextToken<T>, value: T | Signal<T>): void;
}
```

**Что меняется по сравнению со Stage 1+2:**
- Удаляется `static tagName`, `static styles`.
- Удаляется `protected onMount(): void {}` / `protected onUnmount(): void {}` базовая реализация — теперь это interface-driven dispatch.
- Стили читаются из `__flintConfig` (через WeakMap), а не из `static styles`.
- В `connectedCallback` после reflection-setup и mount: `if (typeof (this as any).onMount === 'function') (this as any).onMount()`.
- В `disconnectedCallback` симметрично: `onUnmount()`.
- Probe-рефлексия в `reflection.ts` теперь ищет `INPUT` brand вместо «public field with signal». Public-сигналы без `INPUT` НЕ reflected (это намеренно: явная декларация через `input()`).
- В `attributeChangedCallback` запись в `InputSignal` идёт через trusted-write метод.
- `connectedCallback` после render проходит по полям инстанса, для каждого `OUTPUT` brand'a связывает `host` и `eventName` (на основе имени ключа).
- `static get observedAttributes()` строится через probe-class аналогично Stage 1, но source-of-truth — `INPUT`-сигналы.

### Совместимость

**Жёсткое breaking change.** Старый API (`static tagName`, `static styles`, public-сигналы как inputs, `dispatchEvent` для outputs, `define()`) — **удаляется**. Версия `@flint/core` повышается до `0.4.0`. Параллельная поддержка не делается:
- проект ещё не имеет внешних пользователей,
- двойная поддержка увеличит bundle и усложнит probe-логику,
- TodoMVC и Blog (единственные потребители) переписываются за один план.

## Router rewrite

Router внешне переписывается под новый синтаксис, внутренний движок (`match.ts`, `navigation.ts`, `create-router.ts`, `history.ts`, `scroll.ts`, `view-transitions.ts`) **не меняется** — это чистая логика без UI.

### `RouterOutlet`

```ts
@Component({ selector: 'router-outlet', shadow: 'none' })
export class RouterOutlet extends Component implements OnMount {
  #route = inject(RouterService).currentRoute;        // глобальный сервис
  #parentDepth = this.useContext(OutletDepthContext);

  #currentChild: Element | null = null;

  onMount() {
    const d = this.#parentDepth.value;
    this.provide(OutletDepthContext, d + 1);

    this.effect(() => {
      const route = this.#route.value;
      const record = route?.matched[d];
      untrack(() => {
        if (this.#currentChild) { this.#currentChild.remove(); this.#currentChild = null; }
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

Изменения:
- `RouteContext` исчезает; вместо него `RouterService` через `inject()`. Текущий route — реактивное поле `currentRoute` сервиса.
- `OutletDepthContext` остаётся (это tree-scoped, не глобальное).
- `(Comp as typeof Component & { tagName: string }).tagName` → `getComponentSelector(Comp)` (читает из WeakMap, заполняемой `@Component`).
- Поле `route` → приватное `#route`, чтобы не светилось в reflection probe.
- `shadow: 'none'` — light DOM, как было через override `attachShadow`-skip раньше (нужно сохранить, иначе slot-прокси работает по-другому).

### `RouterLink`

```ts
@Component({ selector: 'router-link', shadow: 'none' })
export class RouterLink extends Component {
  to          = input<string | RouteLocation>('');
  replace     = input(false);
  exact       = input(false);
  activeClass = input('');

  #router = inject(RouterService);

  render() {
    const computeHref = () => {
      const r = this.#router;
      const resolved = r.resolve(this.to.value);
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

Изменения:
- Все `signal(...)` для входящих props → `input(...)`.
- `useContext(RouterContext)` → `inject(RouterService)`.
- `useContext(RouteContext)` исчезает — `currentRoute` достаётся через `#router.currentRoute.value`.

### `RouterService`

Адаптер над существующим `Router` из `create-router.ts`. Класс с сигналами вместо плоских свойств — не меняется внутренне, но выставляется через `inject()`.

```ts
export class RouterService {
  readonly currentRoute: Signal<RouteRecord | null>;
  push(to: string | RouteLocation): Promise<NavigationResult>;
  replace(to: string | RouteLocation): Promise<NavigationResult>;
  resolve(to: string | RouteLocation): RouteRecord | null;
  back(): void;
  forward(): void;
}
```

- `createRouter(config)` теперь возвращает `RouterService`-инстанс и автоматически делает `provideRoot(RouterService, instance)`.
- Bootstrap приложения:
  ```ts
  import { createRouter } from '@flint/router';
  import { routes } from './routes';
  createRouter({ routes });           // регистрирует RouterService глобально
  // монтируем root:
  document.body.append(document.createElement('app-root'));
  ```

### Контексты

- `OutletDepthContext` — остаётся (tree-scoped).
- `RouterContext`, `RouteContext` — удаляются (заменены на `inject(RouterService)`).

## Probe-рефлексия — обновлённый алгоритм

```
discoverReflected(Cls):
  if cached on Cls → return cached
  if Cls is being probed → return []
  add Cls to probing set

  create ProbeClass extends Cls
  define ProbeClass under temp tag, document.createElement
  probe = element

  result = []
  for key in Object.keys(probe):
    value = probe[key]
    if not isSignal(value): continue
    if value[CTX_SIGNAL]: continue        # context-сигналы — internal
    if not value[INPUT]: continue         # NEW: только явные input()
    initial = value.peek()
    type = inferType(initial, value._typeHint)
    result.push({ prop: key, attr: camelToKebab(key), type })

  cache on Cls
  return result
```

**Ключевое изменение:** Stage 1 probe ловил ВСЕ public-сигналы. Stage 4 probe ловит ТОЛЬКО `input()`-маркированные. Это явная декларация и убирает «магию» («почему public-поле автоматически стало атрибутом?»).

## Output binding в `connectedCallback`

```
after reflection setup, before render:
  for key in Object.keys(this):
    value = this[key]
    if not value || not value[OUTPUT]: continue
    value.__bind(this, camelToKebab(key))
```

`OutputEmitter.__bind(host, eventName)` устанавливает internal `host` и `eventName`, после чего `emit()` валиден.

## inject() — implementation sketch

```ts
const injectionStack: object[] = [];
const rootRegistry = new Map<ServiceToken<unknown>, unknown>();

export function provideRoot<T>(token: ServiceToken<T>, factoryOrInstance: T | (() => T)): void {
  const instance = typeof factoryOrInstance === 'function'
    ? (factoryOrInstance as () => T)()
    : factoryOrInstance;
  rootRegistry.set(token as ServiceToken<unknown>, instance);
}

export function inject<T>(token: ServiceToken<T>): T {
  if (injectionStack.length === 0) {
    throw new Error('Flint: inject() can only be called in field initializers of @Component classes');
  }
  if (rootRegistry.has(token as ServiceToken<unknown>)) {
    return rootRegistry.get(token as ServiceToken<unknown>) as T;
  }
  // class auto-instantiation (zero-args)
  if (typeof token === 'function' && token.prototype) {
    injectionStack.push({});
    try {
      const instance = new (token as new () => T)();
      rootRegistry.set(token as ServiceToken<unknown>, instance);
      return instance;
    } finally {
      injectionStack.pop();
    }
  }
  throw new Error(`Flint: no provider for ${(token as { name?: string }).name ?? '<unknown>'}`);
}

// in Component constructor:
constructor() {
  super();
  injectionStack.push(this);
  queueMicrotask(() => {
    const idx = injectionStack.indexOf(this);
    if (idx !== -1) injectionStack.splice(idx, 1);
  });
  // ... existing code
}
```

**Limitation:** `inject()` НЕ работает в `onMount()`, методах класса, или после первого microtask. Если пользователь хочет ленивый сервис в методе — он сохраняет результат `inject()` в поле.

## Декоратор: implementation sketch

```ts
const componentConfigs = new WeakMap<Function, ComponentConfig>();

export function getComponentConfig(Cls: Function): ComponentConfig | undefined {
  return componentConfigs.get(Cls);
}

export function getComponentSelector(Cls: Function): string | undefined {
  return componentConfigs.get(Cls)?.selector;
}

export function Component(config: ComponentConfig): ClassDecorator {
  validateSelector(config.selector);
  return function (target: object, _context: ClassDecoratorContext): void {
    componentConfigs.set(target as Function, config);
    queueMicrotask(() => {
      const existing = customElements.get(config.selector);
      if (existing === target) return;
      if (existing) {
        throw new Error(`Flint: selector "${config.selector}" already registered to a different class`);
      }
      customElements.define(config.selector, target as CustomElementConstructor);
    });
  } as ClassDecorator;
}
```

**Почему `queueMicrotask` для define:** в test-окружении (happy-dom) probe-class flow требует, чтобы регистрация ребёнка не предшествовала регистрации родителя. Microtask даёт всем декораторам в файле зарегистрироваться раньше, чем кто-то начнёт `createElement`. В browser это незаметно (DOM пустой до первого render). В SSR (Stage 5) — пересмотрим.

**Альтернатива (рассмотреть в плане):** регистрация синхронно в decorator. Может работать без microtask, если в коде сначала идёт top-level `import` всех компонентов, потом bootstrap. Решим в плане после прототипа.

## TypeScript: Stage-3 decorators

- Требование: TypeScript ≥ 5.0 (нативные decorators без `experimentalDecorators`).
- В `tsconfig.json`: убираем `"experimentalDecorators": true` если был; добавляем `"target": "ES2022"` или выше (для `addInitializer` и class fields).
- Без `emitDecoratorMetadata` — мы не используем reflect-metadata.
- Проверить версии TypeScript у `vite`/`vitest`/`tsup` — все на ≥5.0.

## Bundle budget

Stage 4 добавляет:
- `@Component` decorator: ~200 байт (минимум — config validate, customElements.define вызов, WeakMap).
- `input()` + `input.required()`: ~400 байт (proxy/getter wrap над SignalImpl + INPUT brand + required-validation).
- `output()`: ~200 байт.
- `inject()` + `provideRoot()`: ~300 байт.
- Lifecycle dispatch (interface check): ~50 байт.
- Удаляется `static tagName/styles` reading + `define()`: -150 байт.

**Итого:** +1.0 КБ. Бюджет `@flint/core` повышается с 5.5 КБ до **6.5 КБ min+gzip**.

`@flint/router` после rewrite: ожидаемо тот же или -100 байт (убрали `RouterContext/RouteContext`, заменили на `inject`). Бюджет остаётся **≤ 4 КБ min+gzip**.

## Migration mapping (для плана и документации)

| Stage 1+2+3 | Stage 4 |
|---|---|
| `static tagName = 'x-y'` | `@Component({ selector: 'x-y' })` |
| `static styles = css\`...\`` | `@Component({ styles: css\`...\` })` |
| `define(MyComponent)` | удалено (декоратор сам регистрирует) |
| `count = signal(0)` (public, reflected) | `count = input(0)` |
| `count = signal(0)` (public, НЕ reflected) | `#count = signal(0)` (private) |
| `dispatchEvent(new CustomEvent('selected', ...))` | `selected = output<T>(); ... this.selected.emit(detail)` |
| `useContext(SomeContext)` для глобальных сервисов | `inject(SomeService)` |
| `useContext(SomeContext)` для tree-scoped values | без изменений |
| `protected onMount() { ... }` | `class X implements OnMount { onMount() { ... } }` |
| `protected onUnmount() { ... }` | `class X implements OnUnmount { onUnmount() { ... } }` |
| `provide(Token, value)` | без изменений (для tree-scoped) |

## Тестовая стратегия

Все 153 unit-теста + 24 e2e будут переписаны под новый синтаксис. Подход:
- **Unit-тесты сохраняют намерение, меняют синтаксис.** Тест `signal.spec.ts` — без изменений (signal core не меняется). Тест `component.spec.ts` — тестовые компоненты переписываются на `@Component`/`input`/`output`/`inject`.
- **e2e-тесты не меняются по структуре** — они проверяют поведение приложения через DOM, а не код. Меняются только сами приложения (TodoMVC + Blog).
- Новые unit-тесты:
  - `decorator.spec.ts` — `@Component` поведение, валидация selector, double-registration.
  - `input.spec.ts` — `input(default)`, `input.required()`, read-only, attribute reflection через probe, required-валидация.
  - `output.spec.ts` — `output()`, late-binding, dispatch до mount, kebab-case naming.
  - `inject.spec.ts` — root registry, auto-instantiation, throw out-of-context, throw missing provider.

## Открытые вопросы (закрыть в плане или v2)

1. **`@Component` register: sync vs microtask.** Предложен microtask. Проверить в прототипе — если sync работает, упростим.
2. **`output()` без типа (`output<void>()`):** `emit()` без аргументов или `emit(undefined)`? Решено: сигнатура `emit(detail?: T)` с runtime-warn в dev если `T extends void` и передан non-undefined. В плане уточним типы.
3. **Component-tree DI:** не входит. В roadmap-комментарии упомянуть как «возможное расширение».
4. **`@Input({ alias })` / `@Output({ alias })`:** Angular позволяет переименовать атрибут/событие. Не входит в v1 — kebab-case от поля. Если потребуется, добавим вторым аргументом: `input(default, { alias: 'foo-bar' })`.
5. **HMR / dev-only checks:** `__DEV__` flag для required-валидации, dev-warn по выходам без mount, etc. Используется существующий `dev.ts` `warnOnce` подход.

## Критерии готовности

- TodoMVC и Blog переписаны на новый синтаксис, все e2e-тесты зелёные.
- 153+ unit-теста зелёные (включая новые `decorator/input/output/inject`).
- Bundle: `@flint/core` ≤ 6.5 КБ min+gzip, `@flint/router` ≤ 4 КБ.
- Нет `experimentalDecorators` в `tsconfig.json`.
- Migration table из этого спека отражена в `README.md` основного пакета.
- Roadmap (`2026-04-26-framework-roadmap-design.md`) обновлён: differentiator «без декораторов» отменён с явным комментарием о компромиссе.

## Архитектурное замечание (фиксируется явно)

Этот этап **отменяет один из трёх изначальных differentiator-ов** Flint: «без декораторов». Это сознательный выбор владельца проекта в пользу Angular-style DX. Roadmap обновляется, чтобы будущий читатель не считал это противоречием.

Оставшиеся differentiator-ы:
- Сигналы как реактивная модель первого класса (без отдельного пакета).
- Автоматический reflection без ручной конфигурации (теперь — на основе `input()` декларации).

Уникальность относительно Lit сместилась с «без декораторов» на «реактивная модель + DI ближе к Angular в lite-форме».
