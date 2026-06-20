---
title: Why Flint
description: What problems Flint solves and who it's for.
---

Flint is a frontend framework built on three bets:

1. **Signals beat the virtual DOM.** Fine-grained reactivity (`signal` → `derived` → `effect`) updates exactly the DOM that changed. No diffing, no scheduler heuristics, no `useMemo`, no dependency arrays.
2. **Function components by default.** A component is a plain function that runs once and returns JSX; mount it with `render(fn, host)` — no class, no decorator, no Custom Element required. Reach for the Custom Elements layer (`@flint/element`) only when you want to ship a reusable `<my-tag>`.
3. **JSX or tagged templates — equal first-class citizens.** JSX with typed props and IDE autocomplete — for teams from React / Solid / Preact. Tagged templates (`html\`\``) — for prototypes and zero-build pages. **Same reactive runtime under both.**

## What's in the box

Core (`@flint/core`) — ~6 KB min+gzip — contains:

- `signal`, `derived`, `effect`, `renderEffect`, `batch`, `untrack`, `createRoot`, `createSelector`
- `store` (deep reactive Proxy) and `resource()` (async with AbortController + race-safety)
- `render(fn, host)` — mount a function component, no Custom Element required
- Hierarchical DI (`inject`, `provideRoot`, `Injector`, `InjectionToken`, `forwardRef`)
- Lifecycle (`onMount`, `onCleanup`) + `effect()` with cleanup-return
- Control-flow: `<Show>`, `<For>`, `<Index>`, `<Switch>` / `<Match>` / `<Otherwise>`, `<Dynamic>`, `<ErrorBoundary>`
- `ref()` for DOM access (supports Signal-wrapped refs), `mergeProps` / `splitProps`, `children()`
- Tagged templates (`html\`\``, `css\`\``)
- JSX prop prefixes: `bind:value={signal}` (two-way), `style:--var={signal}` (reactive CSS)
- Full HTML + SVG typing (~50 SVG elements with namespace propagation)
- Reconciler with `moveBefore` (Custom Elements aren't torn down on reorder)
- Dev warnings: missing keys, mixed keys, unregistered tags, cycle detection

Companion packages:

- `@flint/element` — opt-in Custom Element layer: `@Component` (Stage-3 decorator), `FlintElement` base class, `bootstrap` / `defineElement`, typed inputs (`input`, `input.required`), typed outputs (`output`)
- `@flint/dom-runtime` — compiled-JSX target helpers; `@flint/jsx-compiler` — SWC-based JSX → DOM compiler
- `@flint/router`, `@flint/forms`, `@flint/store`, `@flint/animations` (FLIP, tween, View Transitions), `@flint/portal`, `@flint/head`, `@flint/utils`, `@flint/testing`
- `@flint/vite` — Vite plugin: SWC for decorators, codegen for Custom Element types, TypeScript overlay in the browser, full reload on `@Component` edits
- `@flint/jsx-codegen` — type generator + static-time validation of JSX tags against `imports: [...]`

## Who it's for

- Teams that want **predictable performance** without virtual-DOM overhead
- Teams coming from React / Solid / Preact who want **JSX + signals + types** without React's baggage
- Apps that must **coexist with non-framework code** — admin panels, plugins, embeddable widgets, micro-frontends (ship Custom Elements via `@flint/element`)
- Developers who value **small surface area** — core ~6 KB, every public function readable in an evening
- Anyone **migrating off heavy frameworks** wanting a soft landing on web standards

## Who it's **not for yet**

- Teams that need **server-side rendering today** — SSR is on the roadmap but not shipped
- Projects relying on **huge component ecosystems** like MUI / AntD — usable, but not Flint-native
- Teams that need a **declarative `<Suspense>`** today — async UI is built on `resource()` + thunk pattern for now

## What Flint is opinionated about

- **One reactive primitive** (`signal`) instead of three (`useState` + `useReducer` + `useRef`). Plus `store` for deep mutation-style state.
- **Function components are the default** — plain functions mounted with `render()`. Custom Elements (`@flint/element`) are a deliberate, opt-in layer for when you need a real browser tag.
- **Dependency injection via a hierarchical `Injector`** — no global stores by default.
- **Component registration is explicit** — for Custom Elements, `imports: [...]` in the decorator, no side-effect imports.

## Next

- **[Quick start](/en/introduction/quickstart/)** — your first component in five minutes
- **[Philosophy](/en/introduction/philosophy/)** — design principles on one page
- **[Comparison](/en/introduction/comparison/)** — vs React, Vue, Solid, Lit
