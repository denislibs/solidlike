---
title: Comparison
description: How Flint relates to React, Vue, Solid, Svelte, and Lit.
---

A short, honest comparison. Use this to decide whether Flint is the right fit for your project.

## TL;DR

| | Flint | React | Vue 3 | Solid | Svelte | Lit |
|---|---|---|---|---|---|---|
| **Reactivity** | signals + `store` | hooks + VDOM | signals + VDOM | signals (compiled) | reactive vars (compiled) | signals (lit-html) |
| **Templates** | **JSX and** tagged literals | JSX | SFC | JSX (compiled) | SFC (compiled) | tagged literals |
| **Components** | Web Components | functions | SFC | functions | SFC | Web Components |
| **VDOM** | no | yes | yes (default) | no | no | no |
| **Compiler required** | no (needed only for JSX / decorators) | no (recommended) | yes (recommended) | yes | yes | no |
| **Bundle (core)** | ~6 KB | ~45 KB | ~33 KB | ~7 KB | varies | ~6 KB |
| **Built-in DI** | yes | no | no | no | no | no |
| **Control-flow JSX** | `<Show>` `<For>` `<Switch>` | — (thunks) | `v-if` `v-for` (template) | `<Show>` `<For>` `<Switch>` | `{#if}` `{#each}` | — (thunks) |
| **Two-way binding** | `bind:value={signal}` | controlled inputs | `v-model` | manual | `bind:value` | manual |
| **Reactive CSS vars** | `style:--var={signal}` | inline style | `:style` | inline style | inline style | manual |
| **Error boundaries** | `<error-boundary>` | `<ErrorBoundary>` (class) | `errorCaptured` | `<ErrorBoundary>` | error in `<svelte:options>` | manual |
| **SSR** | roadmap | yes | yes | yes | yes | yes (limited) |

## vs React

**You'll like Flint if:**
- You're tired of `useEffect` dependency arrays and re-render mental models
- You want **JSX + fine-grained signals + good types** without the VDOM tax
- You need to interop with non-React code (Web Components are universal)
- You want a tiny bundle without giving up DI, JSX, routing, or forms

**You'll prefer React if:**
- You need a giant component ecosystem (MUI, AntD, Chakra) today
- Your team is already deeply React-shaped
- You need React Native / Server Components / RSC streaming

## vs Vue 3

**You'll like Flint if:**
- You want signals without the SFC compiler
- You want Web Components as the output unit — Vue emulates them via `defineCustomElement`, Flint produces **natural** Custom Elements
- You prefer DI over Pinia for shared state
- JSX over SFC

**You'll prefer Vue if:**
- You love SFC and `v-if` / `v-for` style templates
- You depend on the Vue ecosystem (Nuxt, Pinia, VueUse)

## vs Solid

Closest philosophical cousin — both signal-based, no VDOM, fine-grained, both with `<Show>` / `<For>` / `<Switch>` in JSX.

**Flint differs:**
- Flint accepts **JSX and tagged templates as equal first-class** — Solid is JSX-only
- Flint produces **Web Components** — Solid produces plain DOM
- Flint components are **classes with DI** — Solid uses functions with context
- Flint **doesn't need a babel plugin** for JSX → fine-grained reactivity — it uses the standard `react-jsx` transform (same one React uses). Reactive binding happens at runtime via signal getters.

**Solid wins** if you love functional style and fine compile-time optimization.
**Flint wins** on standards (Web Components everywhere), DI, and the dual syntax.

## vs Svelte

**You'll like Flint if:**
- You don't want to commit to a magical `$:` reactivity compiler
- You want web standards (custom elements) as output
- You prefer DI over Svelte stores

**You'll prefer Svelte if:**
- You like the SFC + `$:` reactive declarations style
- You want SvelteKit's full-stack story
- Svelte 5 runes already work for you

## vs Lit

Closest in **mechanics** — both use tagged template literals, custom elements, and direct DOM updates.

**Flint differs:**
- **Signals and `store`** vs Lit's `@property` + manual `requestUpdate()`
- **JSX as a full alternative** to templates — Lit is tagged-templates only
- **Built-in DI** — Lit requires `@lit/context` separately
- **Built-in router / forms / store / animations** — Lit is templating only
- **Control-flow components** (`<Show>` / `<For>` / `<Switch>`), `<error-boundary>`, `bind:`, `style:` — none of these in Lit
- **TypeScript-first** — codegen generates Custom Element types for JSX

If you're already happy with Lit and don't need the stack, stay. If you want signals + JSX + DI + stack, Flint.

## Honest weaknesses

- **No SSR yet.** SEO-critical sites should wait or use Astro for the static shell + Flint islands.
- **Smaller community** than React / Vue. Stack Overflow answers will be sparse.
- **No declarative `<Suspense>`** — async UI is built on `resource()` + thunk pattern, which is less sugary.
- **Class-based components** are unfashionable. If your team has strong "function components only" preferences, that's friction (though `<Show>` / `<For>` are functions).
- **`moveBefore` optimisation requires Chromium 133+ or Safari TP** — on older browsers keyed reorder of Custom Elements does teardown+remount. Safe (FLIP animations are protected via a `#hasEntered` guard), but more expensive.
