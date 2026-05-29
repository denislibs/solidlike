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

## Multi-providers — collecting an array under one token

When several pieces want to contribute to the same registry — HTTP interceptors, route guards, analytics plugins, validation strategies — declare each as `multi: true`. The injector aggregates them into an array:

```ts
import { InjectionToken } from '@flint/core';

interface Interceptor { intercept(req: Request): Request; }
export const INTERCEPTORS = new InjectionToken<Interceptor[]>('INTERCEPTORS');

@Component({
  selector: 'app-root',
  providers: [
    { provide: INTERCEPTORS, useClass: AuthInterceptor,    multi: true },
    { provide: INTERCEPTORS, useClass: LoggingInterceptor, multi: true },
    { provide: INTERCEPTORS, useClass: RetryInterceptor,   multi: true },
  ],
})
class AppRoot extends FlintElement { /* ... */ }

class HttpClient {
  #interceptors = inject(INTERCEPTORS);   // → Interceptor[]
}
```

Rules:
- All providers for the token must agree on `multi`. Mixing `multi: true` with non-multi for the same token throws at parse time.
- All four forms work: `useClass`, `useValue`, `useFactory`, `useExisting`.
- Order in the resolved array follows declaration order in `providers: [...]`.
- The array is cached: subsequent `inject(TOKEN)` returns the same reference.
- **Multi does NOT merge across parent → child.** A child injector with its own multi providers gets only its own list, not concatenated with the parent's. Override by re-declaring at the child level.

If a multi-token might have no providers, ask for it optionally:

```ts
const plugins = inject(PLUGINS, { optional: true }) ?? [];
```

## Running code outside a component — `runInInjectionContext`

`inject()` requires an active injection context (component constructor, field initializer, factory). For tests, server-side rendering, or any code that needs to construct services outside of a Flint component, use `runInInjectionContext`:

```ts
import { runInInjectionContext, Injector, parseProviders, inject } from '@flint/core';

// Build an injector tree by hand:
const inj = new Injector(null, parseProviders([CartService, HttpService]));

// Now `inject()` works inside the callback:
const cart = runInInjectionContext(inj, () => inject(CartService));
cart.add('sku-1');
```

The previous current injector is restored when `fn` returns — even if it throws — so calls nest safely. This is also the mechanism the framework uses to enter per-request scope on the server: each SSR request gets its own injector tree, and the render runs inside `runInInjectionContext(requestInjector, ...)`.

## Circular dependencies

If two services inject each other in their constructors / field initializers, you'll get a fatal cycle:

```ts
class A { b = inject(B); }
class B { a = inject(A); }
// Constructing A → inject(B) → constructing B → inject(A) → A is mid-construction → throw
```

Flint reports the full path so you can find the loop quickly:

```
Flint: cyclic DI: A → B → A (use forwardRef() to break the cycle, or restructure)
```

The path is collected across injectors, so a cycle that hops `parent → child → parent` is still caught. `useExisting` aliases that point at each other are detected the same way. Auto-instantiated classes (no explicit `providers: [...]` entry) participate in cycle detection too — you won't get an infinite recursion instead of a useful error.

### Breaking a cycle with `forwardRef`

When the cycle is intentional (event bus that knows about its subscribers, parent/child services that talk both ways), wrap one side in `forwardRef`. The injector returns a lazy proxy that resolves the target only on first property access — by then both instances exist:

```ts
import { Component, FlintElement, inject, forwardRef } from '@flint/core';

class A {
  // Field initializer runs during A's construction. Without forwardRef, this
  // would trigger B's construction, which would inject A → cycle.
  b = inject(forwardRef(() => B));

  greet(): string { return 'A says: ' + this.b.name; }
}

class B {
  a = inject(A);
  name = 'B';
  describeA(): string { return 'B sees: ' + this.a.constructor.name; }
}
```

`a.b` is a proxy: methods are auto-bound to the real instance, property reads/writes pass through, `instanceof` works (`getPrototypeOf` is forwarded). For consumers it behaves like the underlying object — the laziness is invisible.

`forwardRef` also handles the **TDZ case** where the class you want to inject is declared further down the same module:

```ts
class Consumer {
  // `Service` isn't declared yet at this point in the module —
  // wrapping in forwardRef defers the reference until first access.
  service = inject(forwardRef(() => Service));
}

class Service { /* ... */ }
```

### When NOT to use `forwardRef`

If you find yourself reaching for `forwardRef` repeatedly, the architecture is probably wrong. Two services that mutually depend on each other can almost always be split:

- Extract the shared state into a third service that both depend on.
- Inject one direction and use **events** (`output()` from a component, or a dedicated event bus) for the other.
- Promote the cyclic interaction to a parent service that orchestrates both.

Reach for `forwardRef` when restructuring would make things worse, not as the default cycle-fix.

## Lifecycle and cleanup

When a component unmounts, its `Injector` is disposed. Service instances cached in that injector receive an `onDestroy()` call if they expose one:

```ts
class Realtime implements OnDestroy {
  #ws = new WebSocket(url);
  onDestroy() { this.#ws.close(); }
}
```

`onDestroy()` is invoked once, after the injector's registered cleanups (effects, resources) have already run, so by then everything reactive is shut down. If one service throws inside `onDestroy()`, the error is logged and the rest still get their hook.

For most cases, prefer wrapping setup in `effect()` — its returned cleanup runs automatically when the owning injector disposes:

```ts
import { effect } from '@flint/core';

class Polling {
  constructor() {
    effect(() => {
      const id = setInterval(() => { /* ... */ }, 5_000);
      return () => clearInterval(id);
    });
  }
}
```

Use `onDestroy()` for one-off shutdown logic that doesn't belong inside a reactive scope.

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
