---
title: JSX (optional)
description: Use TSX syntax instead of tagged templates — same reactive engine, opt-in via tsconfig.
---

Flint supports two interchangeable template syntaxes:

```ts
// Tagged template — default, works without any build setup
render() { return html`<button @click=${this.inc}>${this.count}</button>`; }

// JSX — opt-in via tsconfig
render() { return <button onClick={this.inc}>{this.count}</button>; }
```

Both go through the **same** reactive runtime: signals in expressions, parts that bind to DOM nodes, the same `imports: [...]` declarations, the same lifecycle. JSX is a stylistic choice, not a different framework.

## When to choose JSX

| | Tagged template | JSX |
|---|---|---|
| Build step needed | No — works in plain `.ts` | Yes — TS compiler (no extra plugin) |
| Type-checking of element props | None (`html\`<x .price=${5}>\`` is opaque to TS) | Full — `<x price={5} />` checks types |
| Mental load on new contributors | "It's a template literal, you can read it" | "It's JSX, like React/Solid" |
| Same syntax for components and elements | Yes | Yes |

If your team uses React/Solid/Preact, JSX gives the strongest TypeScript signal-to-noise — wrong prop names and types are caught at compile time once you run the codegen (below).

## Setup

**1. tsconfig.json:**

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@flint/core"
  }
}
```

TypeScript will rewrite `<div onClick={fn}>x</div>` into `jsx('div', { onClick: fn, children: 'x' })` and import the runtime from `@flint/core/jsx-runtime`.

**2. Bundler:** esbuild/Vite already understand `jsx: "react-jsx"` from tsconfig. For raw esbuild CLI:

```bash
esbuild src/main.tsx --bundle --jsx=automatic --jsx-import-source=@flint/core --outfile=dist/main.js
```

**3. (Recommended) Run the codegen to enable typed Custom Elements:**

```bash
pnpm add -D @flint/jsx-codegen
pnpm flint-jsx-codegen --src ./src --out ./src/flint-jsx.d.ts
```

The codegen scans your source tree for `@Component({ selector })` decorators and emits a `.d.ts` that registers them in the JSX intrinsic registry. After running it once, `<my-card price={5} />` typechecks against the `price` field of `MyCard`. Add `--watch` during development for auto-refresh.

## Syntax reference

```tsx
import { Component, FlintElement, signal, input, output } from '@flint/core';

@Component({ selector: 'my-counter', shadow: 'none' })
export class MyCounter extends FlintElement {
  start   = input<number>(0);
  changed = output<number>();
  #count  = signal(0);

  #inc = () => { this.#count.value++; this.changed.emit(this.#count.peek()); };

  render() {
    return (
      <div class="row">
        <button onClick={this.#inc}>+</button>
        <span>{this.#count}</span>
        {() => this.#count.value > 10 && <em>(high)</em>}
      </div>
    );
  }
}
```

### Differences from tagged templates

| Concept | Template | JSX |
|---|---|---|
| Static text | `<span>hi</span>` | `<span>hi</span>` |
| Reactive text (signal) | `${signal}` | `{signal}` |
| Reactive thunk | `${() => expr}` | `{() => expr}` |
| Attribute | `attr="${x}"` or `attr=${x}` | `attr={x}` |
| Boolean attribute | `?disabled=${x}` | `disabled={x}` (boolean value) |
| JS property | `.value=${x}` | `value={x}` (auto-routed for known names) |
| Force attribute | (default) | `attr:foo={x}` |
| Force property | `.foo=${x}` | `prop:foo={x}` |
| Native event | `@click=${fn}` | `onClick={fn}` (lowercased to `'click'`) |
| Custom event (`output()`) | `@itemAdded=${fn}` | `onItemAdded={fn}` (lowercased to `'itemAdded'`) |
| Ref | `${ref(myRef)}` / `ref=${fn}` | `ref={myRef}` / `ref={fn}` |
| List | `${items.map(it => html\`...\`)}` | `{items.map(it => <li>...</li>)}` |

### Event naming rule

`on<Name>` → DOM event named `<name>` with the first letter lowercased.

- `onClick` → `'click'`
- `onMouseDown` → `'mouseDown'` (note: native is `'mousedown'` lowercase — write `onmousedown` directly if you need the native multi-word event)
- `onItemAdded` → `'itemAdded'` — matches the `output()` field name verbatim (since v0.x there's no kebab conversion, see [`output()`](/en/core/components/#outputs))

### Smart prop routing

JSX doesn't have separate `attr:` / `.prop:` prefixes like tagged templates. Flint routes each prop based on a small lookup table:

1. `ref` — always treated as a ref handler.
2. `onXxx` — event listener.
3. `attr:foo` / `prop:foo` — explicit escape hatches that override everything else.
4. Custom Element (tag contains `-`) — defaults to **property** (web components typically expect rich values via properties).
5. Standard HTML element:
   - `value`, `checked`, `selected`, `innerHTML` etc. → **property** (the source of truth for live state)
   - `disabled`, `hidden`, `readonly` etc. → **boolean attribute** (`el.toggleAttribute`)
   - everything else → **attribute** (`setAttribute`)

When the heuristic doesn't fit, use `attr:foo={x}` or `prop:foo={x}` explicitly.

## Mixing JSX and tagged templates

Both forms are interchangeable in the same project, even in the same component:

```tsx
@Component({ selector: 'mixed-example', shadow: 'none' })
class Mixed extends FlintElement {
  render() {
    return (
      <section>
        {/* JSX node containing a tagged template */}
        {html`<header>${this.title}</header>`}
        <my-card />
      </section>
    );
  }
}
```

Inside templates, JSX expressions in `${}` slots render correctly via the same materializer:

```ts
html`<div>${jsx('strong', { children: 'JSX inside template' })}</div>`
```

## Limitations (current MVP)

- **No keyed list reconciliation for JSX arrays** — `items.map(it => <li>{it.name}</li>)` works but reorders re-mount DOM nodes. Use a tagged template with `key=${it.id}` if list reorders matter for animations or focus preservation.
- **Dev validation against `imports: [...]`** runs only for tagged templates — JSX-rendered children aren't statically analyzed against the import list. Misspelled tag names still throw at runtime (the Custom Element won't upgrade).
- **TypeScript excess-property checks are weakened** by the `data-*` / `attr:*` / `prop:*` index signatures on `HTMLAttributes`. Wrong prop names on intrinsic elements may slip past at compile time. A later release will tighten this.
- **No SVG/MathML types out of the box.** Register them manually in your own `.d.ts` if you need them:
  ```ts
  declare module '@flint/core/jsx-runtime' {
    interface CustomElements {
      'svg': SVGSVGElement;
      'path': SVGPathElement;
    }
  }
  ```

## Example app

A minimal working JSX example lives at `examples/jsx-counter/` in the framework repo:
- `src/counter.tsx` — a JSX component with `input()`, `output()`, signal, and event handlers
- `src/app.tsx` — composes two counters
- `package.json` shows the build command + codegen invocation
