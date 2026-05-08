---
title: Dependency Injection
description: Hierarchical injectors, services, and scoped providers.
---

Every Flint component owns an `Injector`. When you call `inject(Service)`, the request walks up the parent chain until it finds a provider. The model is identical to Angular's hierarchical injection.

This is how Flint replaces global stores: services are scoped to subtrees, lifetime is automatic, and tests substitute providers without globals.

## A service

A service is just a class. By default, the **root injector** lazily creates a single instance the first time it's requested:

```ts
// catalog.service.ts
export class CatalogService {
  search = signal('');
  filtered = derived(/* … */);
  // …
}
```

## Inject it

```ts
import { Component, FlintElement, inject } from '@flint/core';
import { CatalogService } from './catalog.service.js';

@Component({ selector: 'catalog-page', shadow: 'none' })
export class CatalogPage extends FlintElement {
  #catalog = inject(CatalogService);

  render() { /* use this.#catalog */ }
}
```

`inject(CatalogService)` walks up: this component's injector → parent component's → … → root. The first provider wins.

## Providing a scoped instance

To give a subtree its own copy:

```ts
@Component({
  selector: 'cart-section',
  providers: [CartService],   // shorthand: class as a self-providing token
})
export class CartSection extends FlintElement {
  #cart = inject(CartService);   // resolves to this section's own instance
}
```

Children of `<cart-section>` resolving `CartService` will find this provider before reaching root.

## Provider forms

```ts
providers: [
  CartService,                            // class shorthand
  { provide: CartService, useClass: CartService },     // explicit class
  { provide: ApiBase, useValue: 'https://api.dev' },   // value
  { provide: Logger, useFactory: () => new Logger(env) },// factory
]
```

## InjectionToken

For tokens that aren't classes (e.g. config values), use `InjectionToken`:

```ts
import { InjectionToken } from '@flint/core';

export const API_URL = new InjectionToken<string>('API_URL');

// provide
@Component({
  selector: 'app-root',
  providers: [{ provide: API_URL, useValue: 'https://api.example.com' }],
})

// consume
class ApiClient {
  url = inject(API_URL);
}
```

## Optional injection

```ts
const logger = inject(Logger, { optional: true });
// → Logger | null
```

If no provider is found, `optional: true` returns `null` instead of throwing.

## Lifecycle and cleanup

When a component unmounts, its `Injector` is disposed. Any service instances **owned by that injector** are eligible for cleanup. Services with a `dispose()` method get it called automatically:

```ts
class Realtime {
  #ws = new WebSocket(url);
  dispose() { this.#ws.close(); }
}
```

You can also register manual cleanups via `Injector#registerCleanup(fn)` from within a service constructor.

## Test-time substitution

In `@flint/testing`, `provideMock(token, mockInstance)` swaps a provider for the duration of a test:

```ts
import { mount, provideMock } from '@flint/testing';

provideMock(CatalogService, fakeCatalog);
const handle = mount(CatalogPage);
```

No globals, no module mocking, no spying on imports.

## Why hierarchical DI?

- **Scoping is explicit.** A `<cart-section>` with its own `CartService` cannot leak state to siblings.
- **Lifetime is automatic.** Services die with their owning subtree.
- **Tests are clean.** Swap providers per-test without monkey-patching modules.
- **Code is decoupled.** Components ask for *what* they need, not *where* it comes from.
