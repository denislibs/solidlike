---
title: Stage 3 — Router (`@flint/router`)
date: 2026-04-27
status: design (awaiting review)
parent: 2026-04-26-framework-roadmap-design.md
---

# Stage 3: Router — детальный спек

Stage 3 фреймворка **Flint**. Клиентский роутер как отдельный пакет `@flint/router` поверх ядра. Полный набор инструментов: nested config routes, lazy loading, реактивные params/query, History API, view transitions, scroll restoration, guards (`beforeEach`/`beforeEnter`/`afterEach`), `<router-link>`, 404.

## Цель и не-цель

**Цель.** Дать пользователю production-готовый клиентский роутер с тем же духом простоты, что и core, но без жёсткого ограничения на «минимум концепций» (это opt-in пакет, юзер сам выбирает уровень функциональности).

**Не входит:**
- File-based routing — потребовал бы build step.
- Server-side routing / SSR-aware navigation — будет в Stage 4 (`@flint/ssr`).
- Hash mode (`#/path`) — только History API. Hash mode добавим, если возникнет реальный кейс.
- `beforeRouteLeave` / `beforeRouteEnter` per-component — для unsaved-changes UX используется `beforeunload` event.
- `beforeResolve` — `beforeEach` покрывает кейсы.
- Optional params (`:id?`), splat capture (`:rest*`), regex constraints в path syntax — добавим, если столкнёмся с реальной задачей.

## Архитектурные решения (зафиксировано в brainstorm)

| Решение | Выбор |
|---|---|
| Местоположение кода | Новый пакет `@flint/router`, `packages/router/`. Зависит от `@flint/core` (workspace). |
| Бюджет | Обновлён до **≤ 4 КБ** min+gzip (вместо ранее планируемых 3 КБ; полный набор не влезает в 3). |
| Route declaration | Nested config с `children` (Vue/React/Solid стандарт). |
| Outlet | Custom element `<router-outlet>` (Vue/Angular pattern). |
| Visibility | Два контекста: `RouterContext` (Router instance) + `RouteContext` (Signal\<Route>). |
| Navigation API | `push`/`replace`/`back`/`forward`/`go` на инстансе. `push/replace` принимают строку или `{ name, params, query }`. Возвращают `Promise<NavigationResult>`. |
| `<router-link>` | Атрибуты: `to`, `replace`, `active-class`, `exact`. Рендерит `<a href>` снизу с click-перехватом. |
| Guards | `beforeEach` / per-route `beforeEnter` / `afterEach`. Returns `void/true/false/string/{name,params,query}/Promise<...>`. Multiple `beforeEach`/`afterEach` через повторный вызов. |
| View transitions | **Auto-on** с feature-detect (`document.startViewTransition`). Отключаемо глобально (`{ viewTransitions: false }`) или per-call. |
| Scroll restoration | Vue Router-like `scrollBehavior(to, from, savedPosition)`. Дефолт: back/forward → savedPosition; hash → element; иначе top. |
| Path syntax | `:param` + `*` (catch-all) + static segments. |
| Component declaration | Static (`Component` class) или lazy (`() => import('./page.js')` возвращает Promise модуля). |
| 404 / catch-all | `{ path: '*', component: NotFound }` в конце массива. |

## API-поверхность

### `createRouter(routes, options?)`

```ts
import { createRouter, type Route, type RouteRecord } from '@flint/router';

interface RouteRecord {
  path: string;
  name?: string;
  component: typeof Component | (() => Promise<{ default: typeof Component }>);
  beforeEnter?: NavigationGuard;
  children?: RouteRecord[];
}

interface RouterOptions {
  scrollBehavior?: (to: Route, from: Route, savedPosition: ScrollPosition | null) => ScrollPosition | { el: string } | false;
  viewTransitions?: boolean;  // default: true
}

interface ScrollPosition { top: number; left: number; }

function createRouter(routes: RouteRecord[], options?: RouterOptions): Router;
```

### `Router` instance

```ts
interface Router {
  // State (reactive)
  route: Signal<Route>;

  // Navigation methods
  push(to: string | RouteLocation): Promise<NavigationResult>;
  replace(to: string | RouteLocation): Promise<NavigationResult>;
  back(): void;
  forward(): void;
  go(delta: number): void;

  // Guards (global)
  beforeEach(guard: NavigationGuard): () => void;  // returns disposer
  afterEach(hook: AfterNavigationHook): () => void;

  // Internal (for outlet)
  resolve(to: string | RouteLocation): Route | null;
}

interface RouteLocation {
  name?: string;
  path?: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  hash?: string;
}

type NavigationResult = 'success' | 'cancelled' | 'redirected';

type NavigationGuard = (to: Route, from: Route) =>
  | void | true                           // proceed
  | false                                 // cancel
  | string                                // redirect to path
  | RouteLocation                         // redirect via named route
  | Promise<NavigationGuardReturn>;

type AfterNavigationHook = (to: Route, from: Route) => void;
```

### `Route` shape

```ts
interface Route {
  path: string;                          // pathname, e.g. '/posts/123'
  fullPath: string;                      // path + query + hash
  name?: string;                         // matched route name, if any
  params: Record<string, string>;        // { id: '123' }
  query: Record<string, string>;         // { from: 'home' }
  hash: string;                          // '#section' or ''
  matched: RouteRecord[];                // matched chain (root → leaf), used by outlet
}
```

### Component usage

```ts
import { Component, html, define } from '@flint/core';
import { createRouter, RouterContext, RouteContext } from '@flint/router';

const routes = [
  {
    path: '/',
    component: () => import('./layout.js'),
    children: [
      { path: '', name: 'home', component: () => import('./home.js') },
      { path: 'about', name: 'about', component: () => import('./about.js') },
      {
        path: 'posts',
        component: () => import('./posts-layout.js'),
        children: [
          { path: '', name: 'posts.index', component: () => import('./post-list.js') },
          { path: ':id', name: 'post', component: () => import('./post.js') }
        ]
      },
      {
        path: 'admin',
        component: () => import('./admin.js'),
        beforeEnter: (to) => {
          if (!auth.user.value) return '/login';
          if (!auth.user.value.isAdmin) return false;
          return true;
        }
      }
    ]
  },
  { path: '*', name: '404', component: () => import('./not-found.js') }
];

const router = createRouter(routes);

router.beforeEach((to, from) => {
  console.log(`Navigating ${from.path} → ${to.path}`);
});

router.afterEach((to) => {
  analytics.track('page_view', { path: to.path });
});

// Root component installs the router
class App extends Component {
  static override tagName = 'app-root';
  protected override onMount(): void {
    this.provide(RouterContext, router);
    this.provide(RouteContext, router.route);
  }
  protected override render() {
    return html`<router-outlet></router-outlet>`;
  }
}
define(App);

router.push('/');  // triggers initial navigation; mount the app element somewhere
```

### Layout component with outlet

```ts
class Layout extends Component {
  static override tagName = 'app-layout';
  protected override render() {
    return html`
      <header>
        <router-link to="/">Home</router-link>
        <router-link to="/about" active-class="current">About</router-link>
      </header>
      <main>
        <router-outlet></router-outlet>
      </main>
    `;
  }
}
define(Layout);
```

### Page component reading params

```ts
class PostPage extends Component {
  static override tagName = 'post-page';
  router = this.useContext(RouterContext);
  route  = this.useContext(RouteContext);

  protected override render() {
    return html`
      <h1>Post ${() => this.route.value.params.id}</h1>
      <small>?from=${() => this.route.value.query.from ?? '—'}</small>
      <button @click=${() => this.router.value.push({ name: 'home' })}>Back home</button>
    `;
  }
}
define(PostPage);
```

### `<router-link>`

```ts
// Attributes
interface RouterLinkProps {
  to: string | RouteLocation;
  replace?: boolean;            // use router.replace instead of push
  'active-class'?: string;      // CSS class when current route matches `to`
  exact?: boolean;              // require strict path equality (otherwise prefix match)
}

// Renders <a href> with click interception:
// - left-click no modifiers → e.preventDefault() + router.push/replace(to)
// - middle-click / cmd-click / shift-click → default browser behavior (open in tab/window)
// - non-`<router-link>` `<a>` elements are NOT intercepted (user must use the helper)
```

```ts
html`
  <router-link to="/about">About</router-link>
  <router-link to="/posts/123" replace>Post 123</router-link>
  <router-link to=${{ name: 'post', params: { id: '123' } }}>Post by name</router-link>
  <router-link to="/posts" exact active-class="active">Posts</router-link>
`
```

## Внутренняя архитектура

### Path matcher

Простая реализация без regex-engine: каждый сегмент сравнивается по правилу:

| Pattern | Behavior |
|---|---|
| `users` (literal) | Совпадает только с `users`. |
| `:id` | Совпадает с любым непустым сегментом; захватывает в `params.id`. |
| `*` (только верхний уровень) | Wildcard catch-all; проверяется в последнюю очередь. |

Алгоритм: разбить current pathname на сегменты, обойти routes (с children), для каждого попробовать матчинг. Глубокий-первый, deepest-match wins. Для catch-all — отдельная финальная попытка.

Реализация в `packages/router/src/match.ts` — без regex, ~50 строк, no allocations on hot path.

### Navigation flow

`router.push(to)` инкапсулирует:

```
1. Resolve `to` → Route candidate
   - Если string → parse path/query/hash
   - Если { name, ... } → найти RouteRecord по имени, собрать path
   - Запустить matcher → получить full Route с matched chain
   - Если ничего не сматчилось → catch-all (если есть) или error

2. Run global beforeEach hooks (в порядке регистрации)
   - На false → resolve('cancelled')
   - На string/object → recurse с redirect target

3. Run beforeEnter для каждого NEWLY-ENTERING RouteRecord (deepest first)
   - "Newly entering" = route в `to.matched` но не в `from.matched`
   - На false → cancelled
   - На string/object → redirect

4. Lazy-load components: для каждого RouteRecord в to.matched, если component — функция-фабрика, await её → cache module.default

5. View transition wrap (если поддержано):
   document.startViewTransition(() => commitNavigation(to))

6. commitNavigation:
   - history.pushState(state, '', to.fullPath)  (или replaceState для replace)
   - this.route.value = to                       (триггерит outlet re-render)

7. Scroll restoration:
   - Вызвать scrollBehavior(to, from, savedPosition)
   - Применить результат: window.scrollTo(top, left), или scroll к элементу, или ничего

8. Run afterEach hooks (в порядке регистрации)

9. resolve('success')
```

Для popstate (back/forward от браузера):
- Слушаем `window.addEventListener('popstate', ...)`
- Re-run navigation flow с pathname от события (без повторного pushState на шаге 6 — используем replaceState с полученным state).
- savedPosition берётся из history state.

### Outlet implementation

`<router-outlet>` — Custom Element. Внутри:
- Использует internal `OutletDepthContext` (Stage 2 context, локальный для роутера).
- Корневой outlet получает depth = 0; каждый вложенный — `parentDepth + 1`.
- Слушает `RouteContext` signal через `useContext`.
- На каждое изменение route: смотрит на `route.matched[this.depth]`. Если есть — рендерит соответствующий компонент. Если нет — пусто.
- Сам провайдит `OutletDepthContext` со значением `this.depth + 1` для potential nested outlets.

```ts
class RouterOutlet extends Component {
  static override tagName = 'router-outlet';

  private depth: number = 0;
  private route = this.useContext(RouteContext);
  private outletDepth = this.useContext(OutletDepthContext);

  protected override onMount() {
    this.depth = this.outletDepth.value ?? 0;
    this.provide(OutletDepthContext, this.depth + 1);
  }

  protected override render() {
    return html`
      ${() => {
        const record = this.route.value.matched[this.depth];
        if (!record) return null;
        const Comp = (record as any)._resolvedComponent ?? record.component;
        // _resolvedComponent set after lazy load resolution
        if (typeof Comp !== 'function' || !Comp.prototype) {
          return null; // still loading, or function (lazy not yet resolved)
        }
        return document.createElement(Comp.tagName);
      }}
    `;
  }
}
```

(Финальная реализация чистится — это набросок.)

### `<router-link>` implementation

Custom element. Render produces `<a href="...">` with text via `<slot>`. Internal click handler:

```ts
class RouterLink extends Component {
  static override tagName = 'router-link';
  to = signal<string | RouteLocation>('');
  replace = signal(false);
  exact = signal(false);
  // 'active-class' attribute → activeClass property after camelToKebab
  activeClass = signal('');

  router = this.useContext(RouterContext);
  route  = this.useContext(RouteContext);

  protected override render() {
    const href = () => this.router.value.resolve(this.to.value)?.fullPath ?? '#';
    const isActive = () => {
      const target = this.router.value.resolve(this.to.value);
      if (!target) return false;
      if (this.exact.value) return this.route.value.path === target.path;
      return this.route.value.path.startsWith(target.path);
    };
    return html`
      <a
        href=${href}
        class=${() => isActive() ? this.activeClass.value : ''}
        @click=${(e: MouseEvent) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          if (this.replace.value) this.router.value.replace(this.to.value);
          else this.router.value.push(this.to.value);
        }}
      >
        <slot></slot>
      </a>
    `;
  }
}
```

### Scroll restoration

- На каждом push/replace: запоминаем `{top: window.scrollY, left: window.scrollX}` в `history.state`.
- На popstate: из event.state читаем savedPosition.
- Передаём в `scrollBehavior(to, from, savedPosition)` — либо user-provided, либо default.
- Default behavior:
  ```ts
  (to, from, savedPosition) => {
    if (savedPosition) return savedPosition;
    if (to.hash) return { el: to.hash };
    return { top: 0, left: 0 };
  }
  ```
- Применение: после `commitNavigation`, ждём microtask для рендера → применяем scroll.

### View transitions

- На commitNavigation: если `document.startViewTransition` существует И `options.viewTransitions !== false` И `push/replace { transition: false }` не задано → оборачиваем `commitNavigation` в transition.
- Иначе — просто вызываем `commitNavigation`.
- Юзер может стилизовать через CSS `::view-transition-old` / `::view-transition-new` без любого framework involvement.

### Lazy loading

- При первой матчинг для роута с `component: () => import(...)`:
  1. Вызываем фабрику.
  2. await Promise.
  3. Берём `.default` (ESM convention for default exports).
  4. Сохраняем в `record._resolvedComponent` (mutable cache).
  5. Outlet рендерит resolved component.
- Параллельная навигация: если несколько новых routes — `Promise.all([...load promises])`.
- Failure: navigation rejects, route signal не обновляется. afterEach НЕ вызывается. Юзеру предоставляется error через push().catch() или router.onError(...) (не входит в v1; defer).

## Структура файлов

```
packages/router/
  package.json
  tsconfig.json
  vitest.config.ts
  size-limit.config.cjs
  src/
    index.ts                ← public exports
    types.ts                ← Route, RouteRecord, RouteLocation, NavigationGuard, NavigationResult
    contexts.ts             ← RouterContext, RouteContext, OutletDepthContext
    create-router.ts        ← createRouter() factory, Router class
    match.ts                ← path matching algorithm
    navigation.ts           ← navigation flow (resolve, run guards, lazy load, commit)
    history.ts              ← History API wrapper, popstate listener, savedPosition
    scroll.ts               ← scrollBehavior default, applyScroll
    view-transitions.ts     ← startViewTransition wrapper with feature-detect
    router-outlet.ts        ← <router-outlet> custom element
    router-link.ts          ← <router-link> custom element
  test/
    match.test.ts
    create-router.test.ts
    navigation.test.ts
    guards.test.ts
    router-link.test.ts
    router-outlet.test.ts
    scroll.test.ts
  e2e/
    blog.spec.ts            ← e2e for the example blog app
```

## Бюджет размера

**Цель:** `@flint/router` ≤ 4 КБ min+gzip (роадмап обновляется с 3 КБ).

| Часть | Размер |
|---|---|
| Path matcher + Route shape | ~0.4 КБ |
| createRouter + Router class | ~0.3 КБ |
| Navigation flow (push/replace + guards orchestration) | ~0.6 КБ |
| History wrapper + popstate | ~0.3 КБ |
| Lazy loading wiring | ~0.15 КБ |
| Scroll restoration | ~0.3 КБ |
| View transitions wrapper | ~0.15 КБ |
| Guards (beforeEach/beforeEnter/afterEach plumbing) | ~0.4 КБ |
| `<router-outlet>` | ~0.3 КБ |
| `<router-link>` | ~0.4 КБ |
| Contexts (3 tokens, no logic) | ~0.05 КБ |
| Types (erased) | 0 |
| 404 catch-all (special-case in matcher) | ~0.05 КБ |
| **Итого** | **~3.4 КБ** (запас 15%) |

Бюджет проверяется в CI через `size-limit`. Превышение на 10% — failed build.

## Тестовая стратегия

### Unit-тесты (target ~50, в `packages/router/test/`)

| Файл | Что тестируем |
|---|---|
| `match.test.ts` | Static segments; `:param` capture; `*` catch-all; nested matching; deepest-wins; query parsing; hash parsing. |
| `create-router.test.ts` | Router instance creation; initial route resolution; routes with `name`. |
| `navigation.test.ts` | push/replace updates route signal; back/forward; popstate handling; lazy load awaits; named-route navigation; query/hash propagation. |
| `guards.test.ts` | beforeEach proceed/cancel/redirect; beforeEnter sync/async; afterEach side-effects; multiple beforeEach in order; redirect re-runs guards; cancel preserves URL. |
| `router-link.test.ts` | href computation; click interception; modifier-key bypass; replace attribute; active-class with/without exact. |
| `router-outlet.test.ts` | Renders matched component at depth; nested outlets work; lazy-load placeholder; route change triggers re-render. |
| `scroll.test.ts` | Default behavior (back → savedPosition, hash → element, else top); custom scrollBehavior callback; `false` return disables scroll. |

### E2E (`packages/router/e2e/blog.spec.ts`)

Минимальный mini-blog example:
- `/` (home, list of posts)
- `/post/:id` (single post page)
- `/about`
- 404 для unknown URLs
- Навигация через `<router-link>`, browser back/forward, deep link refresh.

Cross-browser в Playwright (Chromium + Firefox + WebKit), интеграция в существующий e2e workflow.

## Пример приложения — мини-блог

Создаём `examples/blog/` (новый пример, рядом с `examples/todomvc/`):

```
examples/blog/
  index.html
  package.json (workspace deps на @flint/core + @flint/router)
  src/
    app.ts            ← root with <router-outlet>
    main.ts           ← entry, createRouter + provide
    routes.ts         ← config
    layout.ts         ← header + nav + outlet + footer
    home.ts           ← list of mock posts
    post.ts           ← single post — ${this.route.value.params.id}
    about.ts          ← static page
    not-found.ts      ← 404
```

Демонстрирует:
- Nested routes (layout → home/post/about/404).
- Lazy import per route.
- Reactive params в `<post-page>`.
- `<router-link>` с active-class для navbar.
- Programmatic `router.push` из кнопки на странице post.
- View transitions: визуально заметный fade на навигации (без CSS-стилизации — браузерный default).
- Scroll: длинная home-страница; переход на /post/1 → top; back → восстановление.
- Один guard: `/admin` редиректит на `/login` если не залогинен (mock `auth.user`).

## Открытые вопросы (решаем в плане реализации)

- **Initial render race condition.** При первом рендере страницы router должен resolve current URL и отрендерить outlet синхронно (или с микротаск-плейсхолдером). Если первый match включает lazy component — outlet показывает пустой, пока promise resolve'ится. Финальный паттерн (loading-state, suspense-like) уточняем в плане.
- **Promise rejection из guards.** Если guard throw'ает, `push()` rejects? Или resolves to 'cancelled'? Скорее reject с error, чтобы юзер мог поймать. Уточним.
- **`<router-link>` для disabled-state.** Если `to` указывает на текущую страницу — линк всё равно делает push? Дублирующая навигация — no-op или silent skip? Решаем в плане.
- **Type safety для named routes.** `router.push({ name: 'post', params: { id: '1' } })` — `name` и `params` — string-literal types, как обеспечить compile-time проверку? Скорее через generic, но не обязательное в v1.
- **Error boundary для lazy load failures.** Если `() => import('./page.js')` rejects (network, 404 chunk), что показывать? В v1 — promise reject, в v2 (Stage 5+) — error UI primitive.

## Критерии готовности этапа

1. Все API из секции «API-поверхность» реализованы и покрыты unit-тестами.
2. Mini-blog (`examples/blog/`) работает:
   - Без билда (через ESM CDN или local node_modules).
   - Все навигации работают (push/replace/back/forward).
   - Deep linking — открыв `/post/123` напрямую в браузере, попадает на правильную страницу.
   - View transitions работают в Chromium (Firefox/WebKit fallback на default — навигация без анимации).
   - Scroll restoration: home → post → back → восстановилась scroll position.
3. Все Stage 1+2 тесты остаются зелёными. Stage 3 добавил ~50 unit + 5–7 e2e.
4. Бюджет `@flint/router` ≤ 4 КБ min+gzip; фактический ожидаемый ~3.4 КБ.
5. Cross-browser e2e (Chromium + Firefox + WebKit) проходит на blog example.
6. Roadmap-документ обновлён: Stage 3 закрыт, бюджет скорректирован с +3 на ≤ 4 КБ для router'а.

## Статус выполнения

✅ `@flint/router` реализован: nested routes, lazy loading, reactive params/query, History API, view transitions, scroll restoration, guards (beforeEach/beforeEnter/afterEach), `<router-link>`, 404.

✅ Mini-blog (`examples/blog/`) работает: home + post/:id + about + 404, lazy chunks per route, view transitions в Chromium, scroll restoration, deep linking refresh, browser back/forward.

✅ Все Stage 1+2 тесты остаются зелёными. Stage 3 добавил **29 unit + 5 e2e × 3 браузера = 15 e2e** в router-пакете; общий счёт по проекту: 153 unit + 15 e2e.

✅ Бюджет `@flint/router`: **2.71 КБ min+gzip** (бюджет 4 КБ; запас 32%).

✅ Cross-browser e2e (Chromium + Firefox + WebKit) проходит на blog example.
