---
title: Philosophy
description: The design principles behind Flint.
---

Flint is shaped by six principles. Whenever we have a design choice, we prefer the option that aligns with these.

## 1. Standards over abstractions

If the platform already does something well, we don't reinvent it.

- JSX compiles to standard `jsx()` factories (same shape as React) — no VDOM, no custom runtime
- Templates use **`<template>` parsing** — fast and well-defined
- The optional Custom Element layer subclasses **`HTMLElement`** — the connect/disconnect lifecycle is the browser's, properties are plain class fields
- Decorators are **TC39 Stage-3**, not Stage-2 legacy
- Routing wraps the **History API** — no custom URL state machine
- Forms wrap **`HTMLFormElement` events** — `input`, `change`, `submit` are already great
- Reorders in the reconciler use **`Node.moveBefore`** (Chromium 133+) so Custom Elements don't disconnect/reconnect

The benefit: if you know the web platform, you already know 70% of Flint.

## 2. One reactive primitive

Other frameworks expose 5–10 hooks/composables for state management:
`useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useDeferredValue`, …

Flint has **one**: `signal`. Everything else is built from it:
- `derived` is a `signal` whose value is computed (optional `equals` to skip-on-no-op)
- `effect` is a function that re-runs on signal changes (with a cleanup-return idiom)
- `resource` is two signals (`data`, `error`) wrapped in a fetcher with AbortController
- `store` is a collection of signals on a Proxy — mutation-style without losing reactivity

This means: when you understand `signal`, you understand the reactive system.

## 3. Function components by default

A component is a plain function that runs **once** and returns JSX. Mount it with `render(fn, host)` — no class, no decorator, no Custom Element. After the first run, reactivity flows entirely through the signals the function read.

When you need a real browser tag — a reusable widget, an embed, interop with non-Flint code — opt into the Custom Elements layer (`@flint/element`): the same JSX and signals, packaged as a `<my-tag>` with typed `input`/`output`. Use it deliberately, not by default.

## 4. Build step is optional

A framework you can paste into a `<script type="module">` is a framework you can teach in a tweet.

Flint works **without any build tool** through tagged templates (`html\`\`` is just JavaScript). Add Vite when you want HMR, JSX, or TypeScript ergonomics — never because the framework demands it.

JSX and tagged templates are **equal first-class front-ends** for the same reactive runtime. You can mix them in one component, one file, one project.

## 5. Fine-grained, not coarse

When `count` changes, only the text node showing `count` updates. Not the parent component. Not its children. Not its siblings.

This means:
- **`key` only matters for lists of equals** — the reconciler sorts the rest out
- **No `memo` / `useMemo`** to skip re-renders — there are no re-renders
- **Custom equality on `derived`** when the default `Object.is` is too coarse
- Performance is predictable: each signal change does O(subscribers) work

## 6. Hierarchical DI is a feature

Most React apps end up either passing props through 8 layers, or stuffing everything into Zustand / Redux. Flint has **dependency injection** out of the box:

- Each reactive scope has its own `Injector`
- `inject(Service)` walks up the parent chain
- Providers can be scoped to a subtree (`render(..., { providers })` or `@Component({ providers })`)
- Cleanup is automatic on scope disposal
- `store()` for shared state without DI — export a module-level store, import where needed

This is enough for most "shared state" needs without a global Redux-style store.

## What we deliberately don't have

- ❌ **Virtual DOM** — fine-grained signal updates are faster and more predictable
- ❌ **Global stores by default** — there's DI, plus an explicit `store()`-export pattern
- ❌ **Concurrent mode / time slicing** — simple microtask batching covers real use cases
- ❌ **Component re-renders** — a function component runs once; updates are surgical signal writes, so there's no `useMemo` / `useCallback` ceremony
- ❌ **HoC / render props in the classic sense** — signals + DI + control-flow components cover those use cases
- ⏳ **Server Components** — on the roadmap, not shipped
- ⏳ **Suspense** — `resource()` + thunk pattern today; declarative `<Suspense>` later
