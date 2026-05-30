---
title: Why Flint
description: What problems Flint solves and who it's for.
---

Flint is a frontend framework built on three bets:

1. **Web Components are the right primitive.** Custom Elements are stable, fast, and ship in every modern browser. A framework that outputs native elements is interoperable with everything — vanilla pages, Astro / Next / Rails, other frameworks, and your own apps three years from now.
2. **Signals beat the virtual DOM.** Fine-grained reactivity (`signal` → `derived` → `effect`) updates exactly the DOM that changed. No diffing, no scheduler heuristics, no `useMemo` digs.
3. **JSX or tagged templates — equal first-class citizens.** JSX with typed props and IDE autocomplete — for teams from React / Solid / Preact. Tagged templates (`html\`\``) — for prototypes and zero-build pages. **Same reactive runtime under both.**

## What's in the box

Core (`@flint/core`) — ~6 KB min+gzip — contains:

- `signal`, `derived`, `effect`, `untrack`, `store` (deep reactive Proxy)
- Hierarchical DI (`inject`, `provideRoot`, `InjectionToken`, `forwardRef`)
- Lifecycle (`onMount`, `onUnmount`) + `effect()` with cleanup-return
- `@Component` decorator (Stage-3), `FlintElement` base class
- Typed inputs (`input`, `input.required`), typed outputs (`output`)
- JSX runtime + tagged templates (`html\`\``, `css\`\``)
- Control-flow: `<Show>`, `<For>`, `<Switch>` / `<Match>` / `<Otherwise>`
- `<error-boundary>` for composable error containment
- `resource()` with AbortController and race-safety
- `ref()` for DOM access (supports Signal-wrapped refs)
- Reconciler with `moveBefore` (Custom Elements aren't torn down on reorder)
- Full HTML + SVG typing (~50 SVG elements with namespace propagation)
- JSX prop prefixes: `bind:value={signal}` (two-way), `style:--var={signal}` (reactive CSS)
- Dev warnings: missing keys, mixed keys, unregistered tags, cycle detection

Companion packages:

- `@flint/router`, `@flint/forms`, `@flint/store`, `@flint/animations` (FLIP, tween, View Transitions), `@flint/portal`, `@flint/head`, `@flint/utils`, `@flint/testing`
- `@flint/vite` — Vite plugin: SWC for decorators, codegen for Custom Element types, TypeScript overlay in the browser, full reload on `@Component` edits
- `@flint/jsx-codegen` — type generator + static-time validation of JSX tags against `imports: [...]`

## Who it's for

- Teams that want **predictable performance** without virtual-DOM overhead
- Teams coming from React / Solid / Preact who want **JSX + signals + types** without React's baggage
- Apps that must **coexist with non-framework code** — admin panels, plugins, embeddable widgets, micro-frontends
- Developers who value **small surface area** — core ~6 KB, every public function readable in an evening
- Anyone **migrating off heavy frameworks** wanting a soft landing on web standards

## Who it's **not for yet**

- Teams that need **server-side rendering today** — SSR is on the roadmap but not shipped
- Projects relying on **huge component ecosystems** like MUI / AntD — usable, but not Flint-native
- Folks wanting **React-style function components** as the default — Flint components are classes (Custom Elements). Function-style control-flow (`<Show>` / `<For>`) exists, but regular components are classes

## What Flint is opinionated about

- **One reactive primitive** (`signal`) instead of three (`useState` + `useReducer` + `useRef`). Plus `store` for deep mutation-style.
- **Components are classes, not functions**, because lifecycle, fields, and DI work better that way
- **Dependency injection via a hierarchical `Injector`** — no global stores by default
- **Component registration is explicit** — `imports: [...]` in the decorator, no side-effect imports

## Next

- **[Quick start](/en/introduction/quickstart/)** — your first component in five minutes
- **[Philosophy](/en/introduction/philosophy/)** — design principles on one page
- **[Comparison](/en/introduction/comparison/)** — vs React, Vue, Solid, Lit
