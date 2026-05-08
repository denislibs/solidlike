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
- **`sideEffects: false`** — Flint components are **side-effect-free at module load**. The `@Component` decorator only stores config; it does not register the element. So `sideEffects: false` is correct — bundlers can tree-shake unused exports without breaking anything.
- **`files`** lists what's published — keeps the npm tarball small

## Tree-shaking and explicit imports

This is one of the framework's deliberate design choices: **importing a Flint component class does nothing on its own**. The element is registered with the browser only when the consumer:

- lists your class in their component's `imports: [...]`, OR
- calls `bootstrap(YourClass)` (if your class is the app root), OR
- calls `ensureRegistered(YourClass)` directly

This means:

- ✅ `sideEffects: false` is safe — your library plays nice with tree-shaking
- ✅ Consumers can import a hundred class names from your package, only the ones they actually use end up in the registry
- ✅ No race conditions on module load order

Your job as the publisher is just to **export the class as a named export**:

```ts
// my-component.ts
import { Component, FlintElement, html } from '@flint/core';

@Component({ selector: 'my-thing', shadow: 'none' })
export class MyThing extends FlintElement {
  render() { return html`<div>Hi</div>`; }
}

// index.ts
export { MyThing } from './my-component.js';
```

The consumer then writes:

```ts
import { Component, FlintElement, html } from '@flint/core';
import { MyThing } from '@you/my-flint-component';

@Component({
  selector: 'my-page',
  shadow: 'none',
  imports: [MyThing],   // ← that's how it gets registered
})
export class MyPage extends FlintElement {
  render() { return html`<my-thing></my-thing>`; }
}
```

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
