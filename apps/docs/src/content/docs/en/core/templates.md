---
title: Templates
description: The html tagged template literal — bindings, properties, refs, events.
---

`html` is a [tagged template literal](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Template_literals#tagged_templates). It returns a `TemplateResult` describing what to render. Flint mounts the template once, then keeps each `${expression}` (a "part") subscribed to its sources.

```ts
import { html, signal } from '@flint/core';

const name = signal('Ada');

html`<h1>Hello, ${name}!</h1>`
//          └─── part: subscribes to `name` automatically
```

## What you can interpolate

| Syntax | Effect |
|---|---|
| `${signal}` | Subscribes to a signal — text or attribute auto-updates |
| `${value}` | Static value — rendered once |
| `${() => …}` | Reactive thunk — re-runs when signals it reads change |
| `${[...]}` | Array of values/templates — rendered in order |
| `${null}` / `${undefined}` / `${false}` | Renders nothing |
| `${promise}` | **Not** supported — use `resource()` |

## Attribute bindings

```ts
html`<div class=${cls}></div>`           // attribute = string
html`<div class=${() => cls.value}></div>` // reactive
html`<div class="static ${cls} more"></div>` // multi-hole, joined with spaces
```

## Property bindings (`.prop`)

To set a JS property (not a string attribute), prefix with `.`:

```ts
html`<input .value=${name} />`
html`<my-card .product=${product}></my-card>`
```

This is essential for:
- Passing objects/arrays (attributes only carry strings)
- Setting `value`, `checked`, `selected` on form inputs
- Passing complex props to child custom elements

## Boolean attributes (`?attr`)

Toggle the *presence* of an attribute:

```ts
html`<button ?disabled=${isLoading}>Save</button>`
```

When `isLoading` is true, the element gains `disabled`; when false, it's removed entirely.

## Event handlers (`@event`)

```ts
html`<button @click=${onSave}>Save</button>`
html`<input @input=${(e) => name.value = e.target.value} />`
```

Handlers can be:
- An arrow function or method
- An object with `handleEvent(event)` (matches `addEventListener` semantics)
- An array `[handler, options]` for `{ once, passive, capture }`

```ts
html`<div @click=${[onClick, { once: true }]}>once</div>`
```

## Refs (`ref=…`)

A ref gives you the DOM node when it mounts, and `null` when it unmounts.

```ts
import { ref } from '@flint/core';

const inputRef = ref<HTMLInputElement>();

html`<input ref=${inputRef} />`

// Later:
inputRef.current?.focus();
```

You can also pass a callback:

```ts
html`<div ref=${(el) => el && console.log('mounted', el)}></div>`
```

The callback fires once with the element on mount, and once with `null` on unmount.

## Lists

```ts
const items = signal(['a', 'b', 'c']);

html`
  <ul>
    ${() => items.value.map(item => html`<li key=${item}>${item}</li>`)}
  </ul>
`
```

Use `key=…` when items can move (sort, filter) — Flint reuses the same DOM node for the same key, preserving focus and animation state. Without keys, items are matched by position.

## Conditionals

There's no `<If>` component — use plain JavaScript:

```ts
html`
  <div>
    ${() => isLoggedIn.value
      ? html`<user-menu></user-menu>`
      : html`<a href="/login">Sign in</a>`}
  </div>
`
```

Or short-circuit:

```ts
html`${() => error.value && html`<error-banner .err=${error}></error-banner>`}`
```

## Nesting templates

`html` returns a `TemplateResult`. You can compose them:

```ts
const header = html`<header><h1>${title}</h1></header>`;
const page = html`
  <main>
    ${header}
    <p>Body…</p>
  </main>
`;
```

Each `TemplateResult` carries its own parts — Flint links them up correctly.

## Performance notes

- The template **string** is parsed once per source location, not per call. The literal `html\`<div>${x}</div>\`` is parsed once even if it executes a million times.
- The `${}` parts are **stable** — Flint can update only the parts whose sources changed, leaving the surrounding DOM untouched.
- A reactive thunk `${() => …}` re-runs only when its sources change. The rest of the parent template doesn't.
- Lists are **keyed** — sorting a 1000-item list moves DOM nodes, doesn't recreate them.

## Common mistakes

- **Forgetting `() =>` for reactivity.** `${count.value}` reads once at template construction and is static. `${count}` (signal directly) auto-tracks. `${() => count.value}` runs as a reactive thunk.
- **Using attribute syntax for properties.** `<input value=${signal}>` sets the *attribute* (not great for inputs); `<input .value=${signal}>` sets the property.
- **Returning multiple roots.** `html\`<div></div><div></div>\`` is fine — Flint handles fragments. But the consumer should be aware.
- **Inline-creating signals in render.** `render() { const x = signal(0); … }` creates a new signal every render. Move signal creation to fields.
