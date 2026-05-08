---
title: '@flint/router'
description: Клиентская маршрутизация — вложенные маршруты, ленивые чанки, guards, isPending, view transitions.
---

`@flint/router` — небольшой (~3 KB) клиентский роутер на History API. Поддерживает вложенные маршруты, ленивые чанки, guards, восстановление скролла и View Transitions. Свой `RouterService` он автоматически регистрирует в корневом injector'е — любой компонент может сделать `inject(RouterService)`.

```bash
pnpm add @flint/router
```

## Setup

```ts
import { bootstrap } from '@flint/core';
import { createRouter } from '@flint/router';
import { AppRoot } from './pages/app-root.js';

createRouter([
  { path: '/',              component: () => import('./pages/home.js') },
  { path: '/products',      component: () => import('./pages/catalog.js') },
  { path: '/products/:id',  component: () => import('./pages/product.js') },
  { path: '/admin',         component: () => import('./pages/admin.js'),
                            beforeEnter: requireAuth },
  // catch-all 404
  { path: '/:pathMatch(.*)*', component: () => import('./pages/not-found.js') },
]);

bootstrap(AppRoot);
```

`createRouter()` возвращает `RouterService` и **одновременно регистрирует его в корневом injector'е** — любой компонент может сделать `inject(RouterService)`.

Сигнатура: `createRouter(routes, options?)` — `routes` идёт **первым** позиционным аргументом, не вложенным в options.

`AppRoot` — ваш топ-уровневый компонент (обычно рендерит `<router-outlet>` и обвязку). Должен задекларировать `RouterOutlet` в своём `imports`:

```ts
import { Component, FlintElement, html } from '@flint/core';
import { RouterOutlet } from '@flint/router';

@Component({
  selector: 'app-root',
  shadow: 'none',
  imports: [RouterOutlet],
})
export class AppRoot extends FlintElement {
  render() {
    return html`
      <header>...</header>
      <main><router-outlet></router-outlet></main>
    `;
  }
}
```

То же правило для `<router-link>` — каждая страница, использующая его, должна задекларировать `RouterLink` в своём `imports`. Нет никакой неявной регистрации.

---

## Форма маршрута

```ts
interface RouteRecord {
  path: string;                       // '/users/:id' или '*' или '/:pathMatch(.*)*'
  name?: string;
  component: typeof Component | (() => Promise<{ default: typeof Component }>);
  beforeEnter?: NavigationGuard;      // per-route guard
  children?: RouteRecord[];
}
```

### Ленивая загрузка

`component: () => import('./pages/foo.js')` создаёт code-split чанк. Роутер ждёт dynamic import при первой навигации и кеширует resolved-класс.

### Вложенные маршруты

```ts
{
  path: '/settings',
  component: () => import('./pages/settings-shell.js'),
  children: [
    { path: '',         component: () => import('./pages/settings-overview.js') },
    { path: 'profile',  component: () => import('./pages/settings-profile.js') },
    { path: 'billing',  component: () => import('./pages/settings-billing.js') },
  ],
},
```

Shell рендерит `<router-outlet>` для детей. Каждый вложенный outlet автоматически берёт нужную глубину из `OutletDepth`.

### Синтаксис path

- `/users/:id` — `:id` становится `route.params.id`
- `/users/:id/posts/:postId` — несколько параметров
- `/files/:path(.*)*` — wildcard (всё после `/files/`)
- `*` — catch-all

---

## Компоненты

### `<router-outlet>`

Монтирует совпавший компонент для текущей глубины.

```ts
html`
  <header>...</header>
  <main>
    <router-outlet></router-outlet>
  </main>
`
```

Вложенные outlet'ы резолвят глубину через `OutletDepth`, который провайдится пер-outlet через DI. Ничего явно передавать не нужно — они находят это сами через иерархию injector'а.

### `<router-link>`

Рендерит `<a>` с правильным `href` и перехватывает обычные клики для SPA-навигации.

```ts
html`
  <router-link to="/products" active-class="is-active">Products</router-link>
  <router-link .to=${{ name: 'profile', params: { id: '42' } }}>Profile</router-link>
  <router-link to="/login" replace>Войти</router-link>
`
```

Inputs:

| Input | Тип | По умолчанию | Описание |
|---|---|---|---|
| `to` | `string \| RouteLocation` | `''` | Цель — строка пути или location-объект |
| `replace` | `boolean` | `false` | `replace` вместо `push` |
| `exact` | `boolean` | `false` | Active-class: точное совпадение vs префикс |
| `activeClass` | `string` | `''` | Класс при совпадении маршрута |

Modifier-клики (`Cmd-click`, `Ctrl-click`, middle-click) НЕ перехватываются — открываются в новой вкладке.

---

## `RouterService`

Inject в любом компоненте:

```ts
import { RouterService } from '@flint/router';
import { Component, FlintElement, html, inject } from '@flint/core';

@Component({ selector: 'site-header', shadow: 'none' })
export class SiteHeader extends FlintElement {
  #router = inject(RouterService);

  render() {
    return html`
      <button @click=${() => this.#router.push('/products')}>Browse</button>
      ${() => this.#router.isPending.value
        ? html`<spinner></spinner>`
        : null}
      <span>${() => this.#router.route.value.path}</span>
    `;
  }
}
```

### Реактивные свойства

| Свойство | Тип | Описание |
|---|---|---|
| `route` | `Signal<Route>` | Текущий resolved-маршрут |
| `isPending` | `Signal<boolean>` | True пока в полёте навигация (ленивый load + guards) |

### Форма `Route`

```ts
interface Route {
  path: string;                                  // '/products/42'
  fullPath: string;                              // '/products/42?ref=home#top'
  name?: string;                                 // имя record'а, если есть
  params: Readonly<Record<string, string>>;      // { id: '42' }
  query: Readonly<Record<string, string>>;       // { ref: 'home' }
  hash: string;                                  // '#top' (с #) или ''
  matched: RouteRecord[];                        // от корня к листу
}
```

`query` — плоский `Record<string, string>`. Для multi-value query (`?tag=a&tag=b`) сохраняется только последнее — читайте `window.location.search` напрямую если нужна полная точность.

### Методы

```ts
router.push('/products')                         // Promise<NavigationResult>
router.push({ name: 'product', params: { id: '42' }, query: { ref: 'home' } })

router.replace('/login')                         // Promise<NavigationResult>
router.back()
router.forward()
router.go(-2)                                    // на два шага назад

router.resolve('/products/42')                   // → Route | null (без навигации)

const dispose = router.beforeEach((to, from) => {
  if (to.path === '/admin' && !auth.isLoggedIn) return '/login';
});
const dispose2 = router.afterEach((to, from) => {
  analytics.track('page_view', { path: to.path });
});
```

`beforeEach` / `afterEach` возвращают disposer'ы — вызовите для отписки.

---

## Navigation guards

Guard'ы — функции, вызываемые перед активацией маршрута. Могут:
- Разрешить (вернуть `void`, `true` или ничего)
- Заблокировать (вернуть `false`)
- Перенаправить (вернуть строку или `RouteLocation`)

```ts
type NavigationGuardReturn = void | true | false | string | RouteLocation;
type NavigationGuard = (to: Route, from: Route) =>
  | NavigationGuardReturn
  | Promise<NavigationGuardReturn>;
```

### Per-route guard (`beforeEnter`)

```ts
import { inject } from '@flint/core';
import { AuthService } from './auth.service.js';

const requireAuth: NavigationGuard = (to) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn.value) return true;
  return `/login?next=${encodeURIComponent(to.fullPath)}`;
};

createRouter([
  { path: '/admin', component: () => import('./admin.js'), beforeEnter: requireAuth },
]);
```

`inject()` работает в guard'е, потому что guard выполняется в injector-контексте роутера.

### Глобальный guard (`beforeEach`)

```ts
const router = createRouter(routes);

router.beforeEach((to, from) => {
  // лог каждой навигации для дебага
  console.debug('[router]', from.path, '→', to.path);
});

// Auth везде кроме whitelist:
const PUBLIC = new Set(['/', '/login', '/register']);
router.beforeEach((to) => {
  if (PUBLIC.has(to.path)) return;
  if (!authService.isLoggedIn.value) return '/login';
});
```

### Async guards

```ts
const requireFreshSession: NavigationGuard = async (to) => {
  const ok = await sessionService.refresh();
  if (!ok) return '/login';
};
```

Пока промис висит — `router.isPending.value === true`. Если нужен глобальный индикатор — используйте этот сигнал.

### Guards на ленивых маршрутах

Guard'ы запускаются **до** резолва lazy-импорта — можно сократить путь и не загружать чанк, который пользователь не сможет использовать.

---

## Поведение скролла

По умолчанию: скролл сбрасывается в (0, 0) на push, восстанавливается на back/forward через History API state.

Кастомизация:

```ts
import type { ScrollBehavior } from '@flint/router';

const scrollBehavior: ScrollBehavior = (to, from, savedPosition) => {
  if (savedPosition) return savedPosition;          // back/forward
  if (to.hash) return { el: to.hash };              // скролл к anchor
  if (to.path === from.path) return false;          // та же страница — не скроллить
  return { top: 0, left: 0 };
};

createRouter(routes, { scrollBehavior });
```

Возвращаемые значения:
- `ScrollPosition` (`{ top, left }`) — скроллить туда
- `{ el: '#anchor' }` — к элементу
- `false` — не скроллить
- `undefined` — дефолтное поведение

---

## View transitions

Cross-page CSS view transitions ([API docs](https://developer.mozilla.org/ru/docs/Web/API/View_Transitions_API)) выключены по умолчанию. Включить глобально:

```ts
createRouter(routes, { viewTransitions: true });
```

Когда включено и браузер поддерживает `document.startViewTransition` — каждая навигация оборачивается в view transition. Стили `::view-transition-*` определяйте в глобальном CSS.

В неподдерживающих браузерах навигация работает так же, без transition.

---

## OutletDepth

`OutletDepth` — DI-токен, через который вложенные outlet'ы знают свою глубину. Обычно с ним не взаимодействуют, но он экспортирован — на случай если хотите читать или override'ить текущую глубину в обёртке.

```ts
import { inject } from '@flint/core';
import { OutletDepth } from '@flint/router';

class MyOutletWrapper extends FlintElement {
  #depth = inject(OutletDepth);
  render() {
    return html`<div data-depth=${this.#depth.value}><slot></slot></div>`;
  }
}
```

---

## Частые паттерны

### Программная навигация с подтверждением

```ts
async function confirmAndGo() {
  if (form.dirty.value && !confirm('Отказаться от несохранённых изменений?')) return;
  await router.push('/dashboard');
}
```

### Top-bar индикатор прогресса

```ts
@Component({ selector: 'route-progress', shadow: 'none' })
export class RouteProgress extends FlintElement {
  #router = inject(RouterService);

  render() {
    return html`
      ${() => this.#router.isPending.value
        ? html`<div class="progress-bar"></div>`
        : null}
    `;
  }
}
```

### Типизированный параметр

```ts
class ProductPage extends FlintElement {
  #router = inject(RouterService);
  // id всегда присутствует — он в шаблоне маршрута /products/:id
  id = derived(() => this.#router.route.value.params.id ?? '');

  render() { /* use this.id */ }
}
```

### Закладочные фильтры в query

```ts
const sort = derived(() => this.#router.route.value.query.sort ?? 'newest');

setSort(value: 'newest' | 'price-asc') {
  this.#router.replace({
    path: this.#router.route.peek().path,
    query: { ...this.#router.route.peek().query, sort: value },
  });
}
```

---

## Частые ошибки

- **Вызов `createRouter` несколько раз.** Он регистрирует `RouterService` в root — повторный вызов создаёт второй роутер, не заменяя первый. Один на приложение.
- **Использование `<a href="...">` вместо `<router-link>`.** Обычные anchor'ы триггерят full-page reload.
- **Забыть, что `query` — плоский `Record<string, string>`.** Для multi-value или повторяющихся ключей — парсите `window.location.search` напрямую.
- **Чтение `route.params.foo` вне tracking-контекста.** Это derived-сигнал; если нужно одноразово — `router.route.peek().params.foo`.
- **Guard'ы в разметке `<router-outlet>`.** Guard'ы живут на route record'е (`beforeEnter`) или глобально (`beforeEach`), не в шаблоне.
