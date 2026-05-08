---
title: Publishing components
description: Package your Flint components for npm with proper exports and types.
---

Once your component is reusable, publish it. This guide covers the package layout, exports, types, and bundling considerations.

## Package layout

```
my-flint-component/
├── src/
│   ├── index.ts              # public API
│   └── my-component.ts       # the component
├── dist/                     # built output (gitignored, npmignored differently)
├── package.json
├── tsconfig.json
└── README.md
```

## `package.json`

```json
{
  "name": "@you/my-flint-component",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  },
  "files": ["dist", "src"],
  "sideEffects": false,
  "peerDependencies": {
    "@flint/core": "^0.1.0"
  }
}
```

Key points:

- **`type: "module"`** — ESM only
- **`peerDependencies`** for `@flint/core` so consumers control the version
- **`sideEffects: false`** — but only if your package truly has none. **Components with side-effecting `@Component` decorators have side effects** — set this to `["./src/**/*.ts", "./dist/**/*.js"]` instead.
- **`files`** lists what's published — keeps the npm tarball small

## Side effects and tree-shaking

The `@Component({ selector: 'my-thing' })` decorator **registers a custom element on import**. That's a side effect.

If you set `sideEffects: false` carelessly, bundlers may tree-shake your component away when consumers `import { MyThing } from '@you/my-flint-component'` but never directly reference it (because the side effect is what mounts it).

Two options:

**A) Mark the component module as side-effecting:**

```json
{
  "sideEffects": ["./dist/my-component.js", "./src/my-component.ts"]
}
```

**B) Provide a separate "auto-register" entry point** consumers must import:

```json
{
  "exports": {
    ".": "./dist/index.js",                    // pure exports, no side effects
    "./register": "./dist/register.js"         // registers the element
  },
  "sideEffects": ["./dist/register.js"]
}
```

```ts
// dist/register.js
import './my-component.js';                    // side-effect import
```

Consumers either `import '@you/my-flint-component/register'` or import the class directly.

## Types

Build with `tsc --emitDeclarationOnly` or your bundler of choice. Make sure:

- **Public types are exported from `index.ts`** so consumers can write `Props<MyComponent>`
- **Custom-element augmentation** is provided if you want IDE autocompletion in `html`-templates:

```ts
declare global {
  interface HTMLElementTagNameMap {
    'my-thing': MyThing;
  }
}
```

## CSS

If your component uses Shadow DOM with constructable styles, you're done — styles are encapsulated.

If `shadow: 'none'`, document the CSS expectations:

> "This component uses Tailwind classes — make sure your build includes them, or vendor the styles."

Or ship a CSS file at `./dist/style.css` and tell consumers to import it.

## README essentials

1. **Install** — `pnpm add @you/my-flint-component @flint/core`
2. **Import** — exact lines, including the `/register` path if applicable
3. **Use** — minimum-viable example
4. **Props** — table of `input`s and `output`s with types
5. **Slots** — what slots exist, what content they accept
6. **Events** — what events the component emits
7. **Theming/styling** — CSS custom properties, parts, classes

## Versioning

Follow semver. For Flint components specifically:

- **Major** — change in component's public DOM contract (event names, slot names, props)
- **Minor** — new optional props/events/slots, internal refactors
- **Patch** — bug fixes, perf, docs

Components are part of a consumer's HTML — breaking a slot name is as bad as breaking a function signature.
