---
title: Components
description: Class-based components built on top of Web Components.
---

A Flint component is an `HTMLElement` subclass decorated with `@Component`. It owns its template, state, and dependency injector.

```ts
import { Component, FlintElement, html, signal } from '@flint/core';

@Component({ selector: 'hello-card', shadow: 'none' })
export class HelloCard extends FlintElement {
  name = signal('world');
  render() {
    return html`<h1>Hello, ${this.name}!</h1>`;
  }
}
```

After the module evaluates, `<hello-card>` is registered as a custom element and can be used anywhere in HTML.

## `@Component(config)`

```ts
interface ComponentConfig {
  selector: string;                       // required, must contain a dash
  shadow?: 'open' | 'closed' | 'none';    // default 'open'
  styles?: CSSStyleSheet | CSSStyleSheet[];
  providers?: Provider[];                 // injector providers (see DI)
  imports?: Array<typeof FlintElement>;   // child components used in template
}
```

### `imports` — required for every child component

Every custom-element tag your template uses (the ones with a `-` in the name) **must** correspond to a class listed in `imports`. There is no implicit auto-registration anywhere — listing in `imports` is **how** the framework registers the tag with the browser.

```ts
import { Component, FlintElement, html } from '@flint/core';
import { ProductCard } from './product-card.js';
import { Pagination } from './pagination.js';

@Component({
  selector: 'product-list',
  shadow: 'none',
  imports: [ProductCard, Pagination],   // ← every <tag> below must be here
})
export class ProductList extends FlintElement {
  render() {
    return html`
      <product-card></product-card>
      <pagination></pagination>
    `;
  }
}
```

Three things `imports` does:

1. **Registers the tag with the browser.** When this component mounts, every class in `imports` is force-registered via `customElements.define()` — recursively for their `imports` too. By the time the template renders, all child custom elements are valid.
2. **Documents the dependency graph.** Reading the `imports` array tells you exactly which child components this one uses. No globals to inspect.
3. **Catches typos in dev.** If you write `<product-cardd>` but only `ProductCard` is in `imports`, dev mode prints:
   ```
   [Flint] <product-cardd> is used in <product-list>'s template but not declared
   in its imports: [...]. Add the class to imports.
   ```

Disable the warning in production with `setDevMode(false)` from `@flint/core`.

### Tags from packages — same rule

Components from `@flint/router`, `@flint/forms`, `@flint/animations`, etc. are no different. Use `<router-link>` in your template? List `RouterLink` in `imports`:

```ts
import { Component, FlintElement, html } from '@flint/core';
import { RouterLink } from '@flint/router';

@Component({
  selector: 'site-header',
  shadow: 'none',
  imports: [RouterLink],
})
export class SiteHeader extends FlintElement {
  render() {
    return html`
      <header>
        <router-link to="/">Home</router-link>
        <router-link to="/products">Products</router-link>
      </header>
    `;
  }
}
```

Importing a package does **not** register its components globally. The class must be in some `imports` declaration in your code (or registered via `bootstrap()` / `ensureRegistered()`).

### Transitive registration

If `<product-list>` imports `[ProductCard]`, and `ProductCard` itself imports `[FavoriteButton, PriceTag]`, you only need to list `ProductCard` in `<product-list>`'s `imports`. The framework recursively registers the whole graph.

Listing only what your **own template** uses is enough. Don't list grandchildren — that would leak implementation details of `ProductCard` into `ProductList`.

### Selector rules

- Must be lowercase kebab-case (`my-thing`)
- Must contain at least one dash (Custom Elements requirement)
- Must be globally unique — registering the same selector twice with a different class throws

### Shadow DOM

| Value | Behaviour |
|---|---|
| `'open'` (default) | Component creates a shadow root; styles are encapsulated |
| `'closed'` | Same, but shadowRoot is not exposed externally |
| `'none'` | No shadow DOM — use this when you want global styles (Tailwind) to apply |

### Constructable styles

```ts
const sheet = new CSSStyleSheet();
sheet.replaceSync(`button { background: orange; }`);

@Component({ selector: 'styled-btn', styles: sheet })
class StyledBtn extends FlintElement { … }
```

Or use the `css` helper:

```ts
import { css } from '@flint/core';

@Component({
  selector: 'styled-btn',
  styles: css`button { background: orange; }`,
})
```

## Mounting your app — `bootstrap()`

A Flint app has exactly one root anchor: a single `bootstrap(RootClass)` call at startup. It registers the root and its transitive `imports`, creates the element, and appends it to a host.

```ts
import { bootstrap } from '@flint/core';
import { createRouter } from '@flint/router';
import { routes } from './routes.js';
import { AppRoot } from './app-root.js';

createRouter(routes);
bootstrap(AppRoot);                    // → appends to document.body
// bootstrap(AppRoot, '#app');         // → CSS selector
// bootstrap(AppRoot, someElement);    // → Element instance
```

`bootstrap` is the **only** explicit entry point. Once called, the rest of your tree comes alive through `imports` declarations — no further globals, no further side effects.

### Library / lazy-route situations

Two niche cases where `imports` doesn't cover you:

1. **Lazy route components** — they're loaded via `() => import('./page.js')`, so their class isn't in any parent's `imports` at startup. Register them explicitly when the router resolves them, or call `ensureRegistered(PageClass)` in `main.ts` for known routes.
2. **Library code creating elements imperatively** — e.g., `document.createElement('my-toast')` from a service. Call `ensureRegistered(MyToast)` once during the service's setup.

```ts
import { ensureRegistered } from '@flint/core';
import { ToastList } from './toast-list.js';

ensureRegistered(ToastList);   // explicit; same effect as listing in some imports[]
```

That's the whole API: `bootstrap` for the root, `imports` for declared children, `ensureRegistered` for everything else.

## Lifecycle

Two optional hooks:

```ts
class Foo extends FlintElement implements OnMount, OnUnmount {
  onMount()   { /* runs after first render, in the DOM */ }
  onUnmount() { /* runs when removed from the DOM */ }
}
```

| Phase | What happens |
|---|---|
| `constructor()` | Injector created. Avoid DOM access here. |
| `connectedCallback` (browser) | Render happens. Effects start. `onMount()` fires. |
| `disconnectedCallback` (browser) | Disposers fire. Mounted parts are disposed. `onUnmount()` fires. Injector is disposed. |

You can implement either, both, or neither. They're plain methods, not signals.

## Inputs (props)

Use `input()` to declare a reactive prop. The decorator wires the field as both a **DOM attribute** and a **JS property** of the host element.

```ts
import { Component, FlintElement, html, input } from '@flint/core';

@Component({ selector: 'price-tag', shadow: 'none' })
export class PriceTag extends FlintElement {
  amount = input(0);              // <price-tag amount="42">
  currency = input('USD');         // <price-tag currency="EUR">
  render() {
    return html`<span>${() => `${this.amount.value} ${this.currency.value}`}</span>`;
  }
}
```

`input()` returns an `InputSignal<T>`. It's a read-only signal whose value is set by parent elements (via attribute or property).

### Required inputs

```ts
product = input.required<Product>();
```

If the consumer doesn't provide the input before mount, an error is thrown.

### Type coercion from attributes

Attributes are strings. Flint infers the parser from the initial value's type:
- `0` → number coercion
- `false` → boolean (presence-based)
- `''` → string passthrough

For complex objects, set the property directly:

```ts
const card = document.querySelector('product-card');
card.product = { id: 1, name: 'Widget' };
```

In templates, use the `.prop` syntax:

```ts
html`<product-card .product=${someProduct}></product-card>`
```

## Outputs (events)

Components emit custom events via `output()`:

```ts
import { Component, FlintElement, html, output } from '@flint/core';

@Component({ selector: 'add-to-cart', shadow: 'none' })
export class AddToCart extends FlintElement {
  added = output<{ id: number }>();      // emits 'added' CustomEvent
  render() {
    return html`<button @click=${() => this.added.emit({ id: 42 })}>Add</button>`;
  }
}
```

Listen via standard DOM events:

```ts
html`<add-to-cart @added=${(e) => console.log(e.detail.id)}></add-to-cart>`
```

The event name **equals the field name verbatim** — no case conversion. `addedToCart = output()` dispatches a `'addedToCart'` event, listened to as `@addedToCart=${...}` in templates and `onAddedToCart={...}` in JSX. One rule, no special cases for multi-word native events.

## `effect()`

Run a side effect tied to the component's lifecycle:

```ts
class Clock extends FlintElement {
  now = signal(new Date());
  onMount() {
    effect(() => {
      const id = setInterval(() => { this.now.value = new Date(); }, 1000);
      return () => clearInterval(id);
    });
  }
  render() {
    return html`<time>${() => this.now.value.toLocaleTimeString()}</time>`;
  }
}
```

The disposer fires automatically on unmount.

## Error boundaries

If `render()` throws, Flint shows a default error UI. To customize, implement `onRenderError`:

```ts
class Card extends FlintElement implements OnRenderError {
  onRenderError(err: unknown) {
    return html`<div class="error">Failed: ${(err as Error).message}</div>`;
  }
  render() { /* … */ }
}
```

See [Error boundaries](/en/core/error-boundaries/) for full coverage.
