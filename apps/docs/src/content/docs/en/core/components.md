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

### `imports`

Other Flint component classes used in this component's template. Listing them here:

1. **Forces a real ESM import** — no `import './foo.js'` side-effect-only lines
2. **Guarantees synchronous registration** before this component renders, so nested custom elements upgrade immediately
3. **Documents the dependency graph** — the dev-mode warning catches unknown tags by checking against this list

```ts
import { Component, FlintElement, html } from '@flint/core';
import { ProductCard } from './product-card.js';
import { Pagination } from './pagination.js';

@Component({
  selector: 'product-list',
  shadow: 'none',
  imports: [ProductCard, Pagination],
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

Recursive: imports of an imported component are also force-registered. Listing top-level components is enough — transitive dependencies are picked up automatically.

In dev mode (default), if you reference a custom-element-named tag in your template that isn't registered, Flint prints a one-time console warning: `<some-tag> is not registered. <product-list> uses it but didn't list it in imports`. Disable in production with `setDevMode(false)` from `@flint/core`.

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

The event name is derived from the field name in kebab-case (`addedToCart` → `added-to-cart`).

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
