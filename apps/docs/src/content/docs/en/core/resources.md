---
title: Resources
description: Async data with race-safety, AbortController, and auto-cleanup.
---

`resource()` is the right primitive for async data — fetches, queries, anything that returns a promise. It handles the boring parts: AbortController on superseded calls, race-free state updates, cleanup when the owning component unmounts.

```ts
import { resource } from '@flint/core';

const productsRes = resource<Product[]>(
  (signal) => fetch('/api/products', { signal }).then(r => r.json()),
  { initialValue: [] },
);

// Anywhere reactive (template, derived, effect):
productsRes.data.value;     // Product[]
productsRes.error.value;    // unknown | null
productsRes.loading.value;  // boolean
```

## Reactive fetcher

If the fetcher reads signals, the resource **automatically refetches** when those signals change. The previous in-flight request is aborted.

```ts
const search = signal('');

const results = resource<Product[]>(
  (signal) => {
    const q = search.value;
    return q
      ? fetch(`/api/search?q=${q}`, { signal }).then(r => r.json())
      : Promise.resolve([]);
  },
  { initialValue: [] },
);
```

Type `'foo'`, then quickly `'foobar'` — the first request is aborted, the second wins.

## API

```ts
interface Resource<T> {
  data: ReadonlySignal<T>;
  error: ReadonlySignal<unknown | null>;
  loading: ReadonlySignal<boolean>;
  refetch(): void;
  dispose(): void;
}

interface ResourceOptions<T> {
  initialValue?: T;
}

function resource<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  options?: ResourceOptions<T>,
): Resource<T>;
```

### `data`

Latest successful result. Until the first success, it equals `initialValue` (or `undefined` if not provided).

### `error`

Most recent error. Cleared on the next successful fetch.

### `loading`

`true` while a request is in flight. Goes back to `false` on success **or** error.

### `refetch()`

Forces a re-run of the fetcher with the current signal values. The in-flight request (if any) is aborted.

### `dispose()`

Manually destroy the resource. Aborts any in-flight request and stops watching signals. Usually unnecessary — the resource is auto-disposed when its owning component unmounts.

## Inside components

```ts
@Component({ selector: 'product-page', shadow: 'none' })
export class ProductPage extends FlintElement {
  id = input.required<string>();

  #productRes = resource<Product>((signal) =>
    fetch(`/api/products/${this.id.value}`, { signal }).then(r => r.json()),
  );

  render() {
    return html`
      ${() => this.#productRes.loading.value
        ? html`<spinner></spinner>`
        : this.#productRes.error.value
        ? html`<error-card .err=${this.#productRes.error}></error-card>`
        : html`<product-detail .product=${this.#productRes.data}></product-detail>`}
    `;
  }
}
```

When `this.id.value` changes, the resource refetches. When `<product-page>` unmounts, the in-flight request is aborted and the resource is disposed.

## When to use `resource` vs `effect`

| Use `resource` when | Use `effect` when |
|---|---|
| You're fetching data that has `loading` / `error` / `data` states | You're synchronizing with a non-data side effect (DOM, timer, third-party SDK) |
| You want auto-abort on supersede | You're managing a long-lived subscription (WebSocket, observer) |
| You want auto-dispose on unmount | You need cleanup logic per re-run |

`resource` is built on top of `effect` plus an `AbortController` per run.

## Common patterns

### Pagination

```ts
const page = signal(1);
const items = resource<Page<Item>>(
  (signal) => fetch(`/api/items?page=${page.value}`, { signal }).then(r => r.json()),
);

// page.value++ → automatic refetch
```

### Optimistic updates

```ts
const local = signal<Item[]>([]);
const items = resource<Item[]>(/* fetch */, { initialValue: [] });

// derived merges server + local optimistic
const view = derived(() => [...items.data.value, ...local.value]);
```

### Manual refresh

```ts
const items = resource<Item[]>(/* fetch */);

html`<button @click=${() => items.refetch()}>Refresh</button>`
```

## Common mistakes

- **Forgetting to forward `signal` to fetch.** Without `fetch(url, { signal })`, the in-flight request keeps going after a refetch — racy.
- **Using `resource` for one-shot side effects.** If there's no `data`/`error` shape, `effect` is simpler.
- **Reading `data.value` before checking `loading`.** Until first success, `data.value` equals `initialValue` (or `undefined`).
