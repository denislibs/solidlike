---
title: '@flint/router'
description: Client-side routing — nested routes, lazy chunks, guards, isPending, view transitions.
---

`@flint/router` is a small (~3 KB) client-side router built on the History API. It supports nested routes, lazy chunks, guards, scroll restoration, and View Transitions. The `RouterService` it provides is auto-registered in the root injector, so any component can `inject(RouterService)`.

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

`createRouter()` returns a `RouterService` and **simultaneously provides it in the root injector**, so any component can `inject(RouterService)`.

The signature is `createRouter(routes, options?)` — note `routes` is the **first** positional argument, not nested under an options object.

`AppRoot` is your top-level component (typically renders `<router-outlet>` and chrome). It must declare `RouterOutlet` in its `imports`:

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

Same rule for `<router-link>` — every page that uses it must declare `RouterLink` in its `imports`. There is no implicit registration anywhere.

---

## Route shapes

```ts
interface RouteRecord {
  path: string;                       // '/users/:id' or '*' or '/:pathMatch(.*)*'
  name?: string;
  component: typeof Component | (() => Promise<{ default: typeof Component }>);
  beforeEnter?: NavigationGuard;      // per-route guard
  children?: RouteRecord[];
}
```

### Lazy loading

`component: () => import('./pages/foo.js')` produces a code-split chunk. The router awaits the dynamic import on the first navigation and caches the resolved class.

### Nested routes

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

The shell renders a `<router-outlet>` for its children. Each nested outlet automatically picks up the correct depth from `OutletDepth`.

### Path syntax

- `/users/:id` — `:id` becomes `route.params.id`
- `/users/:id/posts/:postId` — multiple params
- `/files/:path(.*)*` — wildcard match (everything after `/files/`)
- `*` — catch-all

---

## Components

### `<router-outlet>`

Mounts the matched component for the current depth.

```ts
html`
  <header>...</header>
  <main>
    <router-outlet></router-outlet>
  </main>
`
```

Nested outlets resolve depth from `OutletDepth`, which is provided per-outlet via DI. You don't pass anything explicit — they figure it out from the injector hierarchy.

### `<router-link>`

Renders an `<a>` with the correct `href` and intercepts plain clicks for SPA navigation.

```ts
html`
  <router-link to="/products" active-class="is-active">Products</router-link>
  <router-link .to=${{ name: 'profile', params: { id: '42' } }}>Profile</router-link>
  <router-link to="/login" replace>Sign in</router-link>
`
```

Inputs:

| Input | Type | Default | Description |
|---|---|---|---|
| `to` | `string \| RouteLocation` | `''` | Target — string path or location object |
| `replace` | `boolean` | `false` | Use `replace` instead of `push` |
| `exact` | `boolean` | `false` | Active-class match: exact path vs prefix |
| `activeClass` | `string` | `''` | Class to apply when route matches |

Modifier-clicks (`Cmd-click`, `Ctrl-click`, middle-click) are NOT intercepted — they open in a new tab as users expect.

---

## `RouterService`

Inject in any component:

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

### Reactive properties

| Property | Type | Description |
|---|---|---|
| `route` | `Signal<Route>` | Current resolved route |
| `isPending` | `Signal<boolean>` | True while a navigation (lazy load + guards) is in flight |

### `Route` shape

```ts
interface Route {
  path: string;                                  // '/products/42'
  fullPath: string;                              // '/products/42?ref=home#top'
  name?: string;                                 // matched record name, if any
  params: Readonly<Record<string, string>>;      // { id: '42' }
  query: Readonly<Record<string, string>>;       // { ref: 'home' }
  hash: string;                                  // '#top' (with leading #) or ''
  matched: RouteRecord[];                        // root → leaf
}
```

`query` is a plain `Record<string, string>`. For multi-value query params (`?tag=a&tag=b`), only the last is kept — read `window.location.search` directly if you need full fidelity.

### Methods

```ts
router.push('/products')                         // Promise<NavigationResult>
router.push({ name: 'product', params: { id: '42' }, query: { ref: 'home' } })

router.replace('/login')                         // Promise<NavigationResult>
router.back()
router.forward()
router.go(-2)                                    // back two steps

router.resolve('/products/42')                   // → Route | null (no navigation)

const dispose = router.beforeEach((to, from) => {
  if (to.path === '/admin' && !auth.isLoggedIn) return '/login';
});
const dispose2 = router.afterEach((to, from) => {
  analytics.track('page_view', { path: to.path });
});
```

`beforeEach` / `afterEach` return disposers — call them to unregister.

---

## Navigation guards

Guards are functions called before a route activates. They can:
- Allow (return `void`, `true`, or nothing)
- Block (return `false`)
- Redirect (return a string or `RouteLocation`)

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

`inject()` works inside guards because the guard runs in the router's injector context.

### Global guard (`beforeEach`)

```ts
const router = createRouter(routes);

router.beforeEach((to, from) => {
  // log every navigation for debugging
  console.debug('[router]', from.path, '→', to.path);
});

// Auth-everything except whitelist:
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

While the promise pends, `router.isPending.value === true` — show a global progress indicator if desired.

### Guards on lazy routes

Guards run **before** the lazy import resolves — you can short-circuit and avoid loading a chunk the user can't use.

---

## Scroll behavior

Default: scroll resets to (0, 0) on push, restores on back/forward via History API state.

Customise:

```ts
import type { ScrollBehavior } from '@flint/router';

const scrollBehavior: ScrollBehavior = (to, from, savedPosition) => {
  if (savedPosition) return savedPosition;          // back/forward
  if (to.hash) return { el: to.hash };              // scroll to anchor
  if (to.path === from.path) return false;          // same page, no scroll
  return { top: 0, left: 0 };
};

createRouter(routes, { scrollBehavior });
```

Return values:
- `ScrollPosition` (`{ top, left }`) — scroll there
- `{ el: '#anchor' }` — scroll to element
- `false` — don't scroll
- `undefined` — fall back to default

---

## View transitions

Cross-page CSS view transitions ([API docs](https://developer.mozilla.org/en-US/docs/Web/API/View_Transitions_API)) are off by default. Enable globally:

```ts
createRouter(routes, { viewTransitions: true });
```

When enabled and the browser supports `document.startViewTransition`, every navigation wraps the route swap in a view transition. Define `::view-transition-*` styles in your global CSS.

In unsupported browsers, navigation works the same with no transition.

---

## OutletDepth

`OutletDepth` is the DI token nested outlets use to know what depth they're at. You normally don't interact with it, but it's exported in case you want to read or override the current depth in a wrapper component.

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

## Common patterns

### Programmatic navigation with confirmation

```ts
async function confirmAndGo() {
  if (form.dirty.value && !confirm('Discard unsaved changes?')) return;
  await router.push('/dashboard');
}
```

### Show a top-bar progress indicator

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

### Read a typed route param

```ts
class ProductPage extends FlintElement {
  #router = inject(RouterService);
  // The id param is always present because it's in the route path /products/:id
  id = derived(() => this.#router.route.value.params.id ?? '');

  render() { /* use this.id */ }
}
```

### Bookmarkable filters in query string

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

## Common mistakes

- **Calling `createRouter` more than once.** It registers `RouterService` at root — calling twice creates a second router that doesn't replace the first. One per app.
- **Using `<a href="...">` instead of `<router-link>`.** Plain anchors trigger full-page reloads.
- **Forgetting that `query` is a flat `Record<string, string>`.** For multi-value or repeated keys, parse `window.location.search` directly.
- **Reading `route.params.foo` outside a tracking context.** It's a derived signal; if you need the value once, use `router.route.peek().params.foo`.
- **Putting guards on `<router-outlet>` markup.** Guards live on the route record (`beforeEnter`) or globally (`beforeEach`), not in the template.
