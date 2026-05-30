---
title: '@flint/vite'
description: Vite plugin for Flint — JSX runtime auto-config, codegen on save, full reload on @Component edits.
---

`@flint/vite` is the recommended dev tooling for Flint projects. One plugin call sets up everything:

- **JSX runtime** auto-configured (`jsxImportSource: '@flint/core'` — no per-project tsconfig dance)
- **SWC** replaces Vite's built-in esbuild for `.ts`/`.tsx` — esbuild doesn't support TC39 Stage-3 decorators that Flint uses
- **`@flint/jsx-codegen`** runs automatically: on `vite build` (once) and on `vite dev` (watch mode)
- **TypeScript type-check** in the background via `vite-plugin-checker` — errors show in the browser overlay AND terminal as you type
- **Full-page reload** on edits to files containing `@Component` (Tier-1 HMR — see below)
- **Standard Vite HMR** for everything else (services, signals, utils, stores)
- Error overlay, source maps, fast cold start — all from Vite

```bash
pnpm add -D @flint/vite vite
```

## Setup

`vite.config.ts`:

```ts
import { defineConfig } from 'vite';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint()],
});
```

`package.json`:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  }
}
```

That's it. `pnpm dev` opens the dev server with HMR + codegen watch. `pnpm build` produces a production bundle in `dist/`.

## What the plugin does

### 1. JSX runtime auto-config

Adds `esbuild.jsx = 'automatic'` and `esbuild.jsxImportSource = '@flint/core'` to your Vite config. Vite's built-in esbuild transformer picks this up — no separate tsconfig wiring needed (your `tsconfig.json` only needs to match for editor TypeScript support).

If you write `tsx` files, that's enough. Tagged templates (`html\`...\``) work without any extra setup.

### 2. Codegen for typed Custom Elements

`@flint/jsx-codegen` scans your `src/` for `@Component({ selector: 'x-y' })` decorators and writes `src/flint-jsx.d.ts` registering each class in the JSX `CustomElements` registry. Result: `<my-card price={5} />` typechecks against `MyCard`'s `input`/`output` fields.

The plugin runs codegen in two situations:
- **`vite build`** — once, at config-resolution time, before bundling.
- **`vite dev`** — once at server start, then watches `src/` and regenerates (debounced 120ms) whenever a `.ts`/`.tsx` file changes.

### 3. Reload strategy

This is where Web Components meet HMR — see [Why full reload](#why-full-reload).

**Files with `@Component`:** plugin sends `{ type: 'full-reload' }` over Vite's WS — page reloads. State is lost.

**Files without `@Component`** (services, utility signals, stores): standard Vite HMR. Module is hot-swapped, signal subscriptions are preserved across the swap (because signals are runtime objects, not class identity), state survives.

This means: if you keep your business logic (signals, services, derived state) **outside** components, you get a real preserved-state HMR experience for that logic. The component edits trigger reload, but they're usually small visual tweaks.

## Options

```ts
flint({
  jsxCodegen: true,                                  // default
  // jsxCodegen: false,                              // disable codegen entirely
  // jsxCodegen: {
  //   src: 'src',                                   // scan dir
  //   out: 'src/flint-jsx.d.ts',                    // output file
  //   module: '@flint/core/jsx-runtime',            // module to augment
  // },

  reloadOnComponentChange: true,                     // default — Tier-1 HMR
  // reloadOnComponentChange: false,                 // hand back to Vite's default HMR
                                                     // (will throw on already-defined
                                                     // custom elements — for debugging)

  typecheck: true,                                   // default — tsc --noEmit in background
  // typecheck: false,                               // disable browser overlay (IDE still flags)
  // typecheck: {
  //   tsconfigPath: 'tsconfig.app.json',            // alternate tsconfig
  //   overlay: false,                               // terminal only, no browser overlay
  // },
});
```

### Type-check feedback loop

`vite-plugin-checker` runs `tsc --noEmit` in a worker. Cold start adds ~1-2s
to `vite dev`. After that, every save triggers an incremental re-check (typically <500ms)
and any error shows up as:

- A red overlay in the browser (clickable, opens the file in your editor)
- A red diagnostic in the Vite terminal output

This catches problems that the SWC transform pass intentionally skips —
missing required `input.required<T>()` props, wrong types, unknown
intrinsic tags. **You see the error before you switch to the browser tab.**

Disable with `typecheck: false` if you prefer to rely solely on your IDE's
TypeScript integration (the SWC transform itself never type-checks; it only
strips types).

## Why full reload?

The Custom Elements registry is a singleton: `customElements.define('my-card', X)` succeeds exactly once. Re-defining the same tag throws `NotSupportedError`. The browser intentionally locks the tag→class mapping for the document's lifetime.

That makes "true" HMR for `@Component` classes hard:
- We can't redefine the class without violating the spec.
- We can't mutate the prototype safely — Flint components use private fields (`#count = signal(0)`) that are per-instance, not per-class.
- We can't replace existing DOM nodes without losing parent state and event listeners.

Three workarounds exist (tag versioning, scoped registries, wrapper components) — all add framework complexity. **Tier 1 — full page reload — is honest and works today**. It's typically <500ms with Vite's pre-bundled deps.

Future releases may add a Tier-2 path using the [Scoped Custom Element Registries](https://github.com/WICG/webcomponents/blob/main/proposals/Scoped-Custom-Element-Registries.md) polyfill for partial HMR (new instances use new class, old instances keep the old). Not on the immediate roadmap.

## Example

`examples/jsx-counter/` in the framework repo is the minimal working setup:

```
examples/jsx-counter/
├── package.json       # vite + @flint/vite + @flint/core
├── vite.config.ts     # one plugin call
├── index.html         # standard Vite entry
└── src/
    ├── counter.tsx    # @Component MyCounter
    ├── app.tsx        # @Component JsxCounterApp composing counters
    ├── main.tsx       # bootstrap(JsxCounterApp)
    └── flint-jsx.d.ts # generated by the plugin — do not edit
```

`pnpm dev` from that directory opens http://localhost:5180. Edit `counter.tsx` and the browser reloads automatically.
