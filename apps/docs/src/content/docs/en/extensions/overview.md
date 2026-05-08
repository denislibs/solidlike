---
title: Extensions overview
description: Where Flint exposes extension points and how to use them.
---

Flint is small on purpose — most useful patterns live as extensions, not core features. This section shows the supported extension points and how to build on them.

## What you can extend

| Extension point | Purpose | Doc |
|---|---|---|
| **Custom directives** | New `@event`-style attribute handlers (e.g. `@long-press=`, `:tooltip=`) | [Custom directives](/en/extensions/custom-directives/) |
| **Custom signal kinds** | Build new reactive primitives on top of `signal` (debounced, throttled, computed-async) | [Custom signals](/en/extensions/custom-signals/) |
| **DI providers and scopes** | Plug services into the injector, scope to subtrees, intercept resolution | [DI extensions](/en/extensions/dependency-injection/) |
| **Reusable components** | Publish your custom elements as npm packages | [Publishing](/en/extensions/publishing/) |
| **Router middleware** | Cross-cutting navigation logic (analytics, auth, prefetch) | [DI extensions](/en/extensions/dependency-injection/) |

## Stability promise

Public extension APIs follow Flint's semver:
- **Major** — breaking changes to extension shapes
- **Minor** — new extension hooks, no breakage
- **Patch** — bug fixes only

Anything **not** documented in this section is considered internal and may change between minor versions.

## Anti-patterns

A few things that look like extension points but aren't:

- **Don't subclass `FlintElement`** to "add a method to all components." Use a service injected via DI instead.
- **Don't monkey-patch `html`.** If you need something the template can't express, write a directive.
- **Don't replace the reconciler.** It's the part of Flint where bugs live; replacing it is not a supported operation.
- **Don't put global state in module scope.** Use a service registered in the root injector — testable, swappable, lifetime-managed.

## Read next

Pick the extension point that matches what you're trying to build. Or, if you're not sure where to start: write a [custom directive](/en/extensions/custom-directives/) first — it's the most contained extension and a great way to feel out the framework's seams.
