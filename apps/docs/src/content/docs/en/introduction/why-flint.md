---
title: Why Flint
description: What problem Flint solves and who it is for.
---

Flint is a frontend framework that makes three bets:

1. **Web Components are the right primitive.** Custom elements are now stable, fast, and shipped in every modern browser. A framework that produces native elements composes with anything — vanilla pages, Astro/Next/Rails, other frameworks, and your own apps three years from now.
2. **Signals beat virtual DOM.** Fine-grained reactivity (signal → derived → effect) updates exactly the DOM that changed. No diffing, no scheduler heuristics, no `useMemo` archaeology.
3. **You shouldn't need a build step to learn the framework.** Flint's `html\`...\`` is a tagged template literal — it runs in the browser. You can be productive from a `<script type="module">` and add Vite later.

## Who Flint is for

- Teams who want **predictable performance** without paying for a VDOM round-trip
- Apps that must **interop with non-framework code** — admin panels, plugins, embedded widgets, micro-frontends
- Developers who appreciate **small surface area** — Flint's core is ~5 KB and you can read every public function in an afternoon
- People migrating *away* from heavy frameworks who want a soft landing in standards

## Who Flint is **not** for (yet)

- Teams that need server-rendered pages **today** — SSR is on the roadmap (Stage 11), not yet shipped
- Projects that depend on **giant component ecosystems** like MUI/AntD — you can use those libraries, but they aren't Flint-native
- Folks who really want JSX with auto-tracked signals — that's a possible side track, not the main path

## The opinionated bits

- One reactive primitive (`signal`) instead of three (`useState` + `useReducer` + `useRef`)
- Components are classes, not functions — because lifecycle, fields, and DI work better that way
- Dependency injection via a hierarchical `Injector` — no global stores by default
- Tagged template literals for HTML — IDE plugins exist; the syntax is dialect-free JS

## Read next

- **[Quickstart](/en/introduction/quickstart/)** — your first component in 5 minutes
- **[Philosophy](/en/introduction/philosophy/)** — the design principles in one page
- **[Comparison](/en/introduction/comparison/)** — versus React, Vue, Solid, Lit
