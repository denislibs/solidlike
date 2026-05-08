---
title: DI extensions
description: Multi-token providers, scoped services, and router middleware via DI.
---

DI in Flint is a small, focused mechanism. This page covers the patterns for extending it: multi-tokens, scoped services per subtree, and using DI to compose router middleware.

## Multi-tokens

Sometimes you want **multiple providers** for the same key — analytics tracker plugins, validators, middleware. Use `multi: true`:

```ts
import { InjectionToken } from '@flint/core';

export const ANALYTICS_PROVIDERS = new InjectionToken<AnalyticsTracker[]>(
  'ANALYTICS_PROVIDERS', { multi: true }
);

@Component({
  selector: 'app-root',
  providers: [
    { provide: ANALYTICS_PROVIDERS, useValue: new GoogleAnalytics(), multi: true },
    { provide: ANALYTICS_PROVIDERS, useValue: new Mixpanel(),         multi: true },
  ],
})
```

Inject as an array:

```ts
const trackers = inject(ANALYTICS_PROVIDERS);    // AnalyticsTracker[]
trackers.forEach(t => t.track('page_view'));
```

## Scoped services

A service registered in a component's `providers` is fresh-created for that subtree. Use this for "wizard state," "form context," "shopping cart for this checkout":

```ts
class WizardState {
  step = signal(0);
  data = signal<Record<string, unknown>>({});
  next() { this.step.value++; }
}

@Component({
  selector: 'signup-wizard',
  shadow: 'none',
  providers: [WizardState],     // each <signup-wizard> gets its own
})
export class SignupWizard extends FlintElement {
  state = inject(WizardState);
  // …
}

// Children: inject(WizardState) gets the same per-wizard instance
@Component({ selector: 'wizard-step-1', shadow: 'none' })
export class WizardStep1 extends FlintElement {
  #state = inject(WizardState);
  // …
}
```

When `<signup-wizard>` unmounts, its `WizardState` is disposed automatically (along with any signals/effects it owns).

## Router middleware via DI

The router doesn't have a "middleware" concept — guards are the closest thing, and they receive an `inject` callback. Compose middleware as DI:

```ts
const TRACKERS = new InjectionToken<NavigationTracker[]>('TRACKERS', { multi: true });

interface NavigationTracker {
  onNavigate(to: RouteLocation, from: RouteLocation): void;
}

const trackingGuard: NavigationGuard = (to, from, ctx) => {
  const trackers = ctx.inject(TRACKERS);
  for (const t of trackers) t.onNavigate(to, from);
};

createRouter({
  routes: [
    { path: '*', component: () => import('./layout.js'), guard: trackingGuard },
  ],
});
```

Now anyone can register a tracker by providing `TRACKERS` somewhere in the tree.

## Replacing services in tests

`provideMock(token, instance)` from `@flint/testing` replaces a provider for the duration of the test. The replacement is scoped — it doesn't leak between tests.

```ts
beforeEach(() => {
  provideMock(AuthService, fakeAuth);
});
```

This is the supported way to substitute services. Don't `vi.mock()` the module — that breaks DI's lookup chain.

## Lifecycle: `dispose()` and `registerCleanup`

Services owned by an injector get a chance to clean up:

```ts
class Realtime {
  #ws: WebSocket;
  constructor(injector: Injector) {
    this.#ws = new WebSocket(url);
    injector.registerCleanup(() => this.#ws.close());
  }
}
```

Or implement `dispose()`:

```ts
class CacheLayer {
  dispose() { /* called when owning injector is disposed */ }
}
```

Both run when the owning component unmounts.
