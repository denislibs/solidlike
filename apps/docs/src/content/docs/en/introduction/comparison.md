---
title: Comparison
description: How Flint relates to React, Vue, Solid, Svelte, and Lit.
---

A short, honest comparison. Use this to decide whether Flint is the right fit for your project.

## TL;DR

| | Flint | React | Vue 3 | Solid | Svelte | Lit |
|---|---|---|---|---|---|---|
| **Reactivity** | signals | hooks + VDOM | signals + VDOM | signals (compiled) | reactive vars (compiled) | signals (lit-html) |
| **Templates** | tagged literals | JSX | SFC | JSX (compiled) | SFC (compiled) | tagged literals |
| **Components** | Web Components | functions | SFC | functions | SFC | Web Components |
| **VDOM** | no | yes | yes (default) | no | no | no |
| **Compiler required** | no | no (recommended) | yes (recommended) | yes | yes | no |
| **Bundle (core)** | ~5 KB | ~45 KB | ~33 KB | ~7 KB | varies | ~6 KB |
| **SSR** | roadmap | yes | yes | yes | yes | yes (limited) |

## vs React

**You'll like Flint if:**
- You're tired of `useEffect` dependency arrays and re-render mental models
- You want to interop with non-React code (Web Components are universal)
- You want a tiny bundle without giving up DI and routing

**You'll prefer React if:**
- You need a giant component ecosystem (MUI, AntD, Chakra) today
- Your team is already deeply React-shaped
- You need React Native / Server Components

## vs Vue 3

**You'll like Flint if:**
- You want signals without the SFC compiler
- You want Web Components as the output unit
- You prefer DI over Pinia for shared state

**You'll prefer Vue if:**
- You love SFC and `v-if`/`v-for` style templates
- You depend on the Vue ecosystem (Nuxt, Pinia, VueUse)

## vs Solid

Closest cousin philosophically — both are signal-based, no-VDOM, fine-grained.

**Flint differs:**
- Flint has **no compiler** — Solid requires the babel JSX transform for fine-grained reactivity
- Flint produces **Web Components** — Solid produces plain DOM
- Flint uses **classes** — Solid uses functions

**Solid wins** on JSX ergonomics if you love JSX. **Flint wins** on standards compliance and zero-build.

## vs Svelte

**You'll like Flint if:**
- You don't want to commit to a compiler
- You want web standards (custom elements) as output
- You prefer DI over Svelte stores

**You'll prefer Svelte if:**
- You like the SFC + `$:` reactive declarations style
- You want SvelteKit's full-stack story

## vs Lit

Closest in **mechanics** — both use tagged template literals, custom elements, and direct DOM updates.

**Flint differs:**
- **Signals** vs Lit's `@property` + manual `requestUpdate()`
- **Built-in DI** — Lit requires `@lit/context` separately
- **Built-in router/forms/store** — Lit is templating only
- **Decorator-based config** — Lit also uses decorators but less consistently

If you're already happy with Lit and don't need the rest of the stack, stay with Lit. If you want signals + DI + the rest, Flint.

## Honest weaknesses

- **No SSR yet.** SEO-critical sites should wait or use Astro for the static shell + Flint islands.
- **Smaller community** than React/Vue. Stack Overflow answers will be sparse for a while.
- **No JSX** if you really want it. Possible future opt-in package, not in core.
- **Class-based components** are unfashionable. If your team has strong "function components only" preferences, that's friction.
