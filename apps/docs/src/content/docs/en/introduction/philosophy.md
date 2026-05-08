---
title: Philosophy
description: The design principles behind Flint.
---

Flint is shaped by six principles. Whenever we have a design choice, we prefer the option that aligns with these.

## 1. Standards over abstractions

If the platform already does something well, we don't reinvent it.

- Components are **`HTMLElement` subclasses** — connection/disconnection lifecycle is the browser's
- Templates use **`<template>` parsing** — fast and well-defined
- Properties use **plain class fields** — no proxy layer
- Routing wraps **History API** — no custom URL state machine
- Forms wrap **`HTMLFormElement` events** — `input`, `change`, `submit` are already great

The benefit: if you know the web platform, you already know 70% of Flint.

## 2. One reactive primitive

Other frameworks expose 5–10 hooks/composables for state management:
`useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useDeferredValue`, …

Flint has **one**: `signal`. Everything else is built from it:
- `derived` is a `signal` whose value is computed
- `effect` is a function that re-runs on signal changes
- `resource` is two signals (`data`, `error`) wrapped in a fetcher

This means: when you understand `signal`, you understand the reactive system.

## 3. Build step is optional

A framework you can paste into a `<script type="module">` is a framework you can teach in a tweet.

Flint works **without any build tool** because `html\`...\`` is just JavaScript. Add Vite when you want HMR or TypeScript ergonomics — never because the framework demands it.

## 4. Fine-grained, not coarse

When `count` changes, only the text node showing `count` updates. Not the parent component. Not its children. Not its siblings.

This means:
- No `key` prop unless you're rendering a list of equals
- No `memo` / `useMemo` to skip re-renders — there are no re-renders
- Performance is predictable: each signal change does O(subscribers) work

## 5. Hierarchical DI is a feature

Most React apps end up either passing props through 8 layers, or stuffing everything into Zustand/Redux. Flint has **dependency injection** out of the box:

- Every component has its own `Injector`
- `inject(Service)` walks up the parent chain
- Providers can be scoped to a subtree
- Cleanup is automatic on unmount

This is enough for most "shared state" needs without a global store.

## 6. Honest types

Flint is written under strict TypeScript:
- `verbatimModuleSyntax` — `import type` always required for type imports
- `exactOptionalPropertyTypes` — `undefined ≠ missing`
- `noUncheckedIndexedAccess` — `arr[i]` is `T | undefined`
- `noImplicitOverride` — explicit `override` keyword

The result: types are pessimistic. If TypeScript says it works, it works.

## What we deliberately don't have

- ❌ JSX (could be opt-in package later)
- ❌ Virtual DOM
- ❌ Server components
- ❌ Concurrent mode / time slicing
- ❌ Global stores by default (use DI)
- ❌ HoC / render props (signals + DI cover those use cases)
